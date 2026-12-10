"""Busca HTTP de endereço informado pelo cliente, com proteção contra SSRF.

Usada pela importação do Kit de Marca a partir de um site. Regras:

- só ``http``/``https``, sem usuário/senha na URL e só nas portas 80 e 443;
- o host é resolvido aqui e **todos** os endereços precisam ser públicos
  (``ipaddress.is_global``): loopback, rede privada, link-local (inclui o
  metadata de nuvem 169.254.169.254), CGNAT, multicast e reservados são
  recusados, também na forma IPv4 mapeada em IPv6;
- a conexão vai para o IP validado (o nome segue no ``Host`` e no SNI), o que
  impede trocar o DNS entre a checagem e a conexão (DNS rebinding);
- redirecionamentos são seguidos à mão, no máximo ``max_redirects``, e cada
  destino passa pelas mesmas checagens;
- proxies do ambiente são ignorados, a resposta é lida em streaming até
  ``max_bytes`` e há tempo-limite por requisição.
"""

from __future__ import annotations

import asyncio
import ipaddress
import socket
from dataclasses import dataclass
from typing import Awaitable, Callable, Optional
from urllib.parse import urljoin, urlsplit, urlunsplit

import httpx

ALLOWED_SCHEMES = {"http", "https"}
ALLOWED_PORTS = {80, 443}
MAX_URL_LENGTH = 2048
REDIRECT_STATUSES = {301, 302, 303, 307, 308}
USER_AGENT = "PresentorBrandImport/1.0 (+brand kit import)"

Resolver = Callable[[str, int], Awaitable[list[str]]]


class UnsafeUrlError(ValueError):
    """Endereço recusado pelas regras acima (antes de qualquer conexão)."""


class FetchError(Exception):
    """A busca falhou: rede, status, tipo de conteúdo ou tamanho."""


@dataclass(frozen=True)
class FetchResult:
    url: str
    content_type: str
    body: bytes


def normalize_url(raw: str) -> str:
    """URL absoluta validada; acrescenta ``https://`` quando falta o esquema."""
    value = (raw or "").strip()
    if not value or len(value) > MAX_URL_LENGTH:
        raise UnsafeUrlError("informe um endereço de site válido")
    if "://" not in value:
        value = f"https://{value}"
    parts = urlsplit(value)
    if parts.scheme.lower() not in ALLOWED_SCHEMES:
        raise UnsafeUrlError("use um endereço http ou https")
    if parts.username or parts.password:
        raise UnsafeUrlError("o endereço não pode ter usuário ou senha")
    try:
        port = parts.port
    except ValueError as exc:
        raise UnsafeUrlError("porta inválida") from exc
    if port is not None and port not in ALLOWED_PORTS:
        raise UnsafeUrlError("só as portas 80 e 443 são permitidas")
    host = (parts.hostname or "").rstrip(".")
    if not host:
        raise UnsafeUrlError("informe um endereço de site válido")
    try:
        host = host.encode("idna").decode("ascii").lower()
    except UnicodeError as exc:
        raise UnsafeUrlError("nome de domínio inválido") from exc
    if host == "localhost" or host.endswith((".localhost", ".local", ".internal")):
        raise UnsafeUrlError("endereço interno não é permitido")
    netloc = f"[{host}]" if ":" in host else host
    if port is not None:
        netloc = f"{netloc}:{port}"
    return urlunsplit((parts.scheme.lower(), netloc, parts.path or "/", parts.query, ""))


def is_public_ip(value: str) -> bool:
    try:
        ip = ipaddress.ip_address(value.split("%", 1)[0])
    except ValueError:
        return False
    if isinstance(ip, ipaddress.IPv6Address):
        mapped = ip.ipv4_mapped or ip.sixtofour
        if mapped is not None:
            ip = mapped
    return ip.is_global and not ip.is_multicast


async def system_resolver(host: str, port: int) -> list[str]:
    loop = asyncio.get_running_loop()
    infos = await loop.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    return [info[4][0] for info in infos]


async def resolve_public_ip(host: str, port: int, resolver: Resolver) -> str:
    """Primeiro IP do host; recusa se **qualquer** endereço não for público."""
    try:
        literal = ipaddress.ip_address(host)
    except ValueError:
        literal = None
    if literal is not None:
        addresses = [str(literal)]
    else:
        try:
            addresses = await resolver(host, port)
        except (OSError, UnicodeError) as exc:
            raise FetchError("não foi possível encontrar o site") from exc
    if not addresses:
        raise FetchError("não foi possível encontrar o site")
    if not all(is_public_ip(address) for address in addresses):
        raise UnsafeUrlError("endereço interno não é permitido")
    return addresses[0]


async def _fetch_once(
    url: str,
    *,
    max_bytes: int,
    timeout: float,
    resolver: Resolver,
    transport: Optional[httpx.AsyncBaseTransport],
) -> tuple[httpx.Response, bytes]:
    parts = urlsplit(url)
    port = parts.port or (443 if parts.scheme == "https" else 80)
    host = parts.hostname or ""
    ip = await resolve_public_ip(host, port, resolver)
    ip_netloc = f"[{ip}]" if ":" in ip else ip
    if parts.port:
        ip_netloc = f"{ip_netloc}:{parts.port}"
    pinned = urlunsplit((parts.scheme, ip_netloc, parts.path or "/", parts.query, ""))
    host_header = host if not parts.port else f"{host}:{parts.port}"
    extensions = {"sni_hostname": host} if parts.scheme == "https" else {}

    async with httpx.AsyncClient(
        transport=transport,
        follow_redirects=False,
        trust_env=False,
        timeout=httpx.Timeout(timeout),
    ) as client:
        request = client.build_request(
            "GET",
            pinned,
            headers={
                "Host": host_header,
                "User-Agent": USER_AGENT,
                "Accept": "text/html,text/css,image/*;q=0.9,*/*;q=0.5",
            },
            extensions=extensions,
        )
        try:
            response = await client.send(request, stream=True)
        except httpx.HTTPError as exc:
            raise FetchError("não foi possível acessar o site") from exc
        try:
            chunks: list[bytes] = []
            size = 0
            if response.status_code not in REDIRECT_STATUSES:
                declared = response.headers.get("content-length")
                if declared and declared.isdigit() and int(declared) > max_bytes:
                    raise FetchError("o conteúdo do site é grande demais")
                async for chunk in response.aiter_bytes():
                    size += len(chunk)
                    if size > max_bytes:
                        raise FetchError("o conteúdo do site é grande demais")
                    chunks.append(chunk)
        except httpx.HTTPError as exc:
            raise FetchError("não foi possível acessar o site") from exc
        finally:
            await response.aclose()
    return response, b"".join(chunks)


async def safe_fetch(
    raw_url: str,
    *,
    max_bytes: int,
    accept: tuple[str, ...] = (),
    timeout: float = 8.0,
    max_redirects: int = 3,
    resolver: Optional[Resolver] = None,
    transport: Optional[httpx.AsyncBaseTransport] = None,
) -> FetchResult:
    """GET seguro; ``accept`` limita o ``Content-Type`` (prefixos, ex. ``text/html``)."""
    url = normalize_url(raw_url)
    resolver = resolver or system_resolver
    for _hop in range(max_redirects + 1):
        response, body = await _fetch_once(
            url, max_bytes=max_bytes, timeout=timeout, resolver=resolver, transport=transport
        )
        if response.status_code in REDIRECT_STATUSES:
            location = response.headers.get("location")
            if not location:
                raise FetchError("redirecionamento sem destino")
            url = normalize_url(urljoin(url, location))
            continue
        if response.status_code != 200:
            raise FetchError(f"o site respondeu com o status {response.status_code}")
        content_type = response.headers.get("content-type", "").split(";", 1)[0].strip().lower()
        if accept and not any(content_type.startswith(prefix) for prefix in accept):
            raise FetchError("o endereço não devolveu o tipo de conteúdo esperado")
        return FetchResult(url=url, content_type=content_type, body=body)
    raise FetchError("redirecionamentos demais")
