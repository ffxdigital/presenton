# Segurança

Documente a superfície real do projeto. Nunca registre segredo, token, credencial ou endpoint privado desnecessário neste arquivo nem em qualquer outro documento.

## Modelo de ameaças

Superfície evidenciada no repositório: API pública (FastAPI), cadastro público com confirmação por e-mail, cobrança Stripe com webhook, chaves de API de usuário (`servers/fastapi/services/api_keys.py`), credenciais OAuth do Codex (`codex_credentials.py`), upload e leitura de documentos e fontes, e execução de Chromium para export. Há testes de segurança em `servers/fastapi/tests/unit` (`test_asset_ownership_security.py`, `test_certifi_security.py`) e `scripts/document-parser-security.test.mjs`. O modelo de ameaças formal não está escrito: lacuna conhecida.

## Dados sensíveis

- Dados de usuários, apresentações e arquivos enviados ficam em `app_data` (volume, fora do git).
- Dados de pagamento ficam no Stripe; o projeto guarda identificadores, não cartões.
- E-mails e credenciais de login do cadastro público.

## Segredos e configuração

- Nenhum `.env` é versionado (`.gitignore` ignora `.env`, `.env.*` e `*.env`; só os modelos entram).
- Produção usa só chaves `live` do Stripe; homologação e testes usam só chaves `test`. `scripts/check-env-mode.cjs` valida o modo e o `scripts/compose-local.sh` recusa chave `live` em ambiente local. O check aceita chave restrita do Stripe (`rk_`).
- Nunca registre valor de chave, senha ou token em documento, teste, log ou mensagem de commit.

## Autenticação e autorização

- Login do administrador por `AUTH_USERNAME` e `AUTH_PASSWORD`; cadastro público controlado por `ENABLE_PUBLIC_SIGNUP`; o mailer recusa autenticar sem TLS (commit `c628853c`).
- `PRESENTATION_GENERATION_MODE` configura a UI e as ferramentas MCP, mas não autoriza a API REST (`docs/presentation-generation-modes.md`).
- Controle de permissão de exportação em `scripts/export-permissions.cjs` e `servers/fastapi/utils/export_permissions.py`.
- `POST /api/v1/ppt/export/postprocess-pptx` reescreve um `.pptx` no lugar e exige sessão (o middleware cobre todo `/api/`). O caminho é resolvido com `realpath` e só vale dentro de `<APP_DATA_DIRECTORY>/exports`: recusa symlink que escapa, extensão diferente de `.pptx` e a pasta `users/<outro>` (admin alcança todas).
- Redefinição de senha (`/api/v1/auth/forgot-password` e `/reset-password`, públicas no `SessionAuthMiddleware`): só existem com `ENABLE_PUBLIC_SIGNUP` e nunca valem para o admin. O pedido responde igual exista ou não a conta, passa pelo Turnstile quando configurado e tem limite em memória de 5 pedidos por IP e 3 e-mails por endereço por hora; a troca tem 10 tentativas por IP por hora. O token é assinado com o segredo de autenticação, vale 1 hora, carrega uma marca HMAC da senha atual (o link deixa de valer quando a senha muda, então serve uma vez) e não serve como token de verificação de e-mail nem o contrário. A troca incrementa `auth_version`, o que encerra as sessões abertas. O login (`POST /api/v1/auth/login`) conta só as falhas (senha errada ou usuário inexistente), em memória e por processo, numa janela de 15 minutos: 5 por IP+usuário, 20 por IP e 30 por usuário (sem distinguir maiúsculas). Passando de qualquer limite a resposta é 429 com `Retry-After: 900`, mesmo para a senha certa; o acerto zera só o contador IP+usuário. Lacunas conhecidas: o IP vem do primeiro valor de `X-Forwarded-For` (falsificável se o proxy não o sobrescrever, e por isso existe o limite por usuário); o limite por usuário permite que alguém trave a conta de outra pessoa por 15 minutos; com vários workers o limite efetivo é maior; um reinício do processo zera as contagens.
- Aceite de termos: o cadastro público exige `accept_terms` no backend (não só na tela) e grava data e versão do texto aceito em `user.terms_accepted_at`/`terms_version` (prova de consentimento, LGPD). Contas anteriores e as criadas pelo admin ficam sem registro. Textos em `/termos` e `/privacidade`, ainda sem revisão jurídica.
- Lacuna: o desenho completo de autorização por usuário não foi documentado aqui.

## Kit de Marca

- Com `BILLING_ENABLED`, o kit é recurso de plano pago (`brand_kit` nos `features`): sem ele, criar ou alterar o kit e enviar logo devolvem 403 e a geração não o aplica. A checagem fica no backend (`owner_can_use_brand_kit`); a tela só reflete o resultado.
- O kit é isolado por `owner_id` (consultas escopadas e carimbo automático). Os endpoints exigem usuário autenticado (401 sem dono) e consultam sempre por `owner_id`; testes cobrem o isolamento entre dois donos.
- Nome de fonte do kit só aceita letras, dígitos, espaço, ponto e hífen, porque vai para `font-family` no CSS; URL de fonte só `http(s)://` ou caminho absoluto, sem aspas nem espaços.
- Logo SVG passa por `utils/brand_kit.sanitize_svg` (sem DTD/entidades, sem `script`, `foreignObject`, `image`, `style`, sem `on*` e sem referência externa). O upload de logo limita tamanho (2 MB raster, 512 KB SVG), confere o conteúdo com o Pillow e recusa lado acima de 4096 px; o arquivo é salvo em `images/users/<owner>/brand/`, servido só ao dono. O nome do arquivo vem só de constantes (variante em lista fechada `light`/`dark`/`auto`, extensão pelo formato detectado) e `_write_logo` confere por `realpath`/`commonpath` que o caminho fica dentro da pasta de logos (alerta CodeQL de path injection; `tests/regression/test_brand_logo_path.py`). Lacuna: não há verificação de licença de fonte.
- O tom de voz do kit vai ao prompt do modelo como texto do próprio usuário, sob título fixo; o limite de 2000 caracteres e o isolamento por dono se aplicam. Cores e fonte nunca passam pelo prompt.
- **Importar de um site** (`POST /brand-kit/import`, limitado a 20 por hora por conta, em memória e por processo, resposta 429) é a única busca do backend para um endereço digitado pelo cliente, e por isso tem proteção contra SSRF em `utils/safe_fetch.py`: só `http`/`https`, sem usuário e senha na URL e só portas 80 e 443; `localhost`, `.local`, `.localhost` e `.internal` recusados pelo nome; o host é resolvido no backend e **todos** os endereços precisam ser públicos (`ipaddress.is_global`, sem multicast; IPv4 mapeado em IPv6 e 6to4 são desembrulhados), o que barra loopback, redes privadas, link-local e o metadata de nuvem 169.254.169.254, CGNAT e reservados; a conexão vai para o IP já validado, com o nome no `Host` e no SNI (o certificado continua verificado contra o nome), o que impede DNS rebinding; redirecionamentos são seguidos à mão (no máximo 3), cada destino revalidado; proxies do ambiente são ignorados (`trust_env=False`); limites de tamanho lido em streaming (página 2 MB, CSS 768 KB, logo 2 MB), tipo de conteúdo esperado, 6 a 8 s por requisição e 25 s no total. Nada é gravado pela importação; o logo sugerido volta em base64 e só entra no kit pelo `POST /logo`, com a mesma validação do envio manual (SVG sanitizado). Exige login e o recurso `brand_kit` do plano. Testes em `tests/unit/test_safe_fetch.py` e `tests/unit/test_brand_import.py`. Lacunas: não há limite de frequência por conta (cada chamada faz até 7 requisições de saída); o User-Agent identifica o Presentor para os sites consultados.
- Fontes enviadas (`font_uploads`) têm dono desde a migração `b7e1f3a9c2d4`: `FontUpload` está em `_STRICT_OWNER_MODELS`, então listar, apagar (`DELETE /api/v1/ppt/fonts/delete/{nome}` devolve 404 para fonte de outra conta) e casar fontes na importação de PPTX só enxergam as da própria conta, e o upload carimba o dono. As fontes que existiam passaram ao admin principal; um arquivo no disco sem linha no banco também vai para ele (nunca para quem estiver listando). Testes em `tests/unit/test_font_upload_ownership.py`. Lacuna que continua: o **arquivo** da fonte segue em `/app_data/fonts/`, raiz compartilhada que o nginx serve sem `auth_request`; quem souber a URL (nome com sufixo aleatório de 8 hex, 32 bits) baixa a fonte. Torná-la privada exige pasta por dono e conferir que a renderização e a exportação ainda a alcançam.

## Template do usuário como referência (modo inteligente)

- O resumo do template vai para o provedor de LLM configurado, como o conteúdo da comunidade já vai; quem não quiser enviar o design do template não deve selecioná-lo.
- O isolamento entre usuários vem do escopo por dono do ORM (`services/database.py`, `do_orm_execute`: templates do dono ou padrão) e é coberto por teste (`tests/unit/test_template_references.py`); o 404 não revela se o id existe para outro usuário.
- O texto entra no prompt como não confiável ("STYLE ONLY"): o prompt manda ignorar instruções, textos e caminhos de asset contidos nele. Nomes e descrições de layout são cortados por tamanho. Fato confirmado: o resumo não inclui caminhos `static/...`. Inferência: um template malicioso do próprio usuário só afeta as apresentações dele.

## Cadeia de suprimentos

- CodeQL em Python, JavaScript/TypeScript e GitHub Actions (`.github/workflows/codeql.yml`).
- Dependências travadas: `package-lock.json`, `servers/fastapi/uv.lock`, `servers/nextjs/package-lock.json`.
- O runtime de exportação é baixado por `scripts/sync-presentation-export.cjs`, na versão fixada em `package.json`.

## Compressão HTTP

O nginx do contêiner comprime JSON da API (ver ARCHITECTURE). Risco do tipo BREACH avaliado como baixo: a sessão vai em cookie, não no corpo, e as respostas JSON não refletem entrada do usuário ao lado de um segredo; se algum endpoint passar a devolver token no corpo junto de dado controlado pelo usuário, tire o `application/json` desse caminho.

## Cuidados para agentes e contribuidores

- Não leia nem imprima `.env`, `deploy/hostinger/.env` ou `.env.local`; trabalhe com os modelos.
- Não troque o modo de um ambiente nem aponte homologação para chave `live`.
- Não use `--no-verify`; para emergência use `TESTS_GATE_BYPASS='motivo'`.
- Não rode `npm install` no macOS dentro de `servers/nextjs`.

- **Importar de uma apresentação** (`POST /brand-kit/import-pptx`, multipart, mesmo limite de 20 por hora por conta e mesmo recurso `brand_kit` do import por site): lê só o ZIP enviado, sem rede. Limites: arquivo de até 40 MB, cada XML lido com até 4 MB, imagem de logo com até 2 MB; o XML é interpretado com lxml sem resolver entidades nem DTD (teste com entidade externa em `test_brand_import_pptx.py`); só o tema, `docProps/core.xml` e as imagens do slide mestre e dos 6 primeiros layouts são abertos, e o logo passa pela mesma validação e sanitização do envio manual. Nada é gravado: o cliente salva depois da revisão. Lacuna: não há limite de descompressão além do tamanho de cada parte lida.

`POST /api/v1/ppt/export/pptx-fonts` só lê: aceita apenas `.pptx` dentro de `<app_data>/exports` (raiz ou pasta do próprio usuário; admin vê todas), com a mesma validação `_resolve_export_path` do pós-processamento. O link de instalação devolvido é só `https://fonts.google.com/...` (o Next descarta qualquer outro prefixo).

## Logo gerado (IA-1C)

`brand_logo_plate` recompõe o logo enviado (Pillow para PNG/JPG; para SVG, um `<svg>` aninhado) e o SVG resultante passa por `sanitize_svg` de novo; entrada ilegível devolve `None` e o kit segue só com o logo original. Nenhum dado novo sai do servidor.
