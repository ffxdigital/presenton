import asyncio

import httpx
import pytest

from utils.safe_fetch import (
    FetchError,
    UnsafeUrlError,
    is_public_ip,
    normalize_url,
    safe_fetch,
)

PUBLIC = "93.184.216.34"


def _resolver(table):
    async def resolve(host, port):
        if host not in table:
            raise OSError("nxdomain")
        return table[host]

    return resolve


def _run(coro):
    return asyncio.run(coro)


@pytest.mark.parametrize(
    "url",
    [
        "ftp://acme.com.br",
        "file:///etc/passwd",
        "https://user:pw@acme.com.br",
        "https://acme.com.br:8080/",
        "http://localhost/",
        "http://intranet.local/",
        "",
        "https://" + "a" * 3000 + ".com",
    ],
)
def test_normalize_url_rejects_unsafe_forms(url):
    with pytest.raises(UnsafeUrlError):
        normalize_url(url)


def test_normalize_url_adds_https_and_keeps_path():
    assert normalize_url("Acme.com.br/sobre?x=1#topo") == "https://acme.com.br/sobre?x=1"
    assert normalize_url("http://acme.com.br:80") == "http://acme.com.br:80/"


@pytest.mark.parametrize(
    "ip",
    ["127.0.0.1", "10.0.0.5", "172.16.3.4", "192.168.0.1", "169.254.169.254", "100.64.0.1",
     "0.0.0.0", "::1", "fc00::1", "fe80::1", "::ffff:127.0.0.1", "224.0.0.1", "2002:7f00:1::"],
)
def test_internal_addresses_are_not_public(ip):
    assert is_public_ip(ip) is False


def test_public_addresses_are_public():
    assert is_public_ip(PUBLIC) and is_public_ip("2606:4700:4700::1111")


@pytest.mark.parametrize("address", ["127.0.0.1", "169.254.169.254", "10.1.2.3"])
def test_ip_literal_and_hostname_resolving_to_internal_are_refused_before_connecting(address):
    calls = []
    transport = httpx.MockTransport(lambda request: calls.append(request) or httpx.Response(200))
    with pytest.raises(UnsafeUrlError):
        _run(safe_fetch(f"http://{address}/", max_bytes=100, transport=transport))
    # Basta um dos endereços do DNS ser interno.
    with pytest.raises(UnsafeUrlError):
        _run(safe_fetch(
            "https://acme.com.br/",
            max_bytes=100,
            resolver=_resolver({"acme.com.br": [PUBLIC, address]}),
            transport=transport,
        ))
    assert calls == []


def test_connects_to_the_validated_ip_with_host_header_and_sni():
    seen = {}

    def handler(request):
        seen["url"] = str(request.url)
        seen["host"] = request.headers["host"]
        seen["sni"] = request.extensions.get("sni_hostname")
        return httpx.Response(200, headers={"content-type": "text/html; charset=utf-8"}, content=b"<html>")

    result = _run(safe_fetch(
        "acme.com.br",
        max_bytes=100,
        accept=("text/html",),
        resolver=_resolver({"acme.com.br": [PUBLIC]}),
        transport=httpx.MockTransport(handler),
    ))
    assert seen == {"url": f"https://{PUBLIC}/", "host": "acme.com.br", "sni": "acme.com.br"}
    assert (result.url, result.content_type, result.body) == ("https://acme.com.br/", "text/html", b"<html>")


def test_redirect_to_internal_address_is_refused_and_public_redirects_are_followed():
    def handler(request):
        if request.headers["host"] == "acme.com.br":
            return httpx.Response(301, headers={"location": "https://www.acme.com.br/home"})
        if request.headers["host"] == "www.acme.com.br":
            return httpx.Response(302, headers={"location": "http://metadata.evil/"})
        return httpx.Response(200)

    resolver = _resolver({
        "acme.com.br": [PUBLIC],
        "www.acme.com.br": [PUBLIC],
        "metadata.evil": ["169.254.169.254"],
    })
    with pytest.raises(UnsafeUrlError):
        _run(safe_fetch("https://acme.com.br/", max_bytes=100, resolver=resolver,
                        transport=httpx.MockTransport(handler)))


def test_too_many_redirects_wrong_type_status_and_size_fail():
    resolver = _resolver({"acme.com.br": [PUBLIC]})

    def loop(request):
        return httpx.Response(302, headers={"location": "/de-novo"})

    with pytest.raises(FetchError, match="redirecionamentos"):
        _run(safe_fetch("https://acme.com.br/", max_bytes=100, resolver=resolver,
                        transport=httpx.MockTransport(loop)))

    def json_page(request):
        return httpx.Response(200, headers={"content-type": "application/json"}, content=b"{}")

    with pytest.raises(FetchError, match="tipo de conteúdo"):
        _run(safe_fetch("https://acme.com.br/", max_bytes=100, accept=("text/html",),
                        resolver=resolver, transport=httpx.MockTransport(json_page)))

    with pytest.raises(FetchError, match="status 404"):
        _run(safe_fetch("https://acme.com.br/", max_bytes=100, resolver=resolver,
                        transport=httpx.MockTransport(lambda r: httpx.Response(404))))

    big = httpx.MockTransport(lambda r: httpx.Response(200, content=b"x" * 101))
    with pytest.raises(FetchError, match="grande demais"):
        _run(safe_fetch("https://acme.com.br/", max_bytes=100, resolver=resolver, transport=big))

    with pytest.raises(FetchError, match="encontrar"):
        _run(safe_fetch("https://naoexiste.com.br/", max_bytes=100, resolver=resolver, transport=big))
