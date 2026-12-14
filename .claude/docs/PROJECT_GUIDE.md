# Guia do projeto para outras IAs (LLMs)

Documento de entrada para qualquer IA ou pessoa que não conhece o Presentor. Ele é autossuficiente: dá o panorama, o mapa do código, os conceitos que mais confundem, as regras de trabalho e onde ir para detalhar. O detalhe fino e o histórico ficam nos documentos apontados em "Onde aprofundar". Marcação: **[fato]** vem do repositório; **[inferência]** não foi confirmada; **[lacuna]** não foi mapeada.

## 1. O que é o Presentor

- Fork do **Presenton** (gerador de apresentações com IA, Apache 2.0, upstream `presenton/presenton`). Gera uma apresentação editável a partir de um prompt, de documentos enviados ou de um PPTX, e exporta em PPTX ou PDF. [fato]
- Em produção em `slides.rainhadoppt.com.br` (VPS; imagem `ghcr.io/ffxdigital/presenton`, conforme o RUNBOOK). A marca comercial usada nos templates é "Rainha do PPT". [fato: RUNBOOK, `templates/rainha-*`]
- Acrescenta ao upstream: cobrança com Stripe, cadastro público com confirmação por e-mail, redefinição de senha, Kit de Marca (identidade visual do cliente), 60 templates "Rainha do PPT", modo de geração "Inteligente" (HTML livre), separação de ambientes por `.env` e verificações de exportação. [fato]
- Idioma: documentos, commits e comentários de scripts em **português do Brasil**; identificadores de código em inglês. A interface é em português.
- Regra de ouro do fork: **preservar a compatibilidade com o upstream**; mudança entra com teste e sem reescrever o que não precisa mudar.

## 2. Pilha e componentes

| Componente | Local | Tecnologia | Papel |
| --- | --- | --- | --- |
| Backend | `servers/fastapi` | Python, FastAPI, SQLModel/SQLAlchemy, Alembic | API (`api/v1`, `api/v2`), geração com LLM, templates, billing, auth, MCP (`mcp_server.py`) |
| Frontend | `servers/nextjs` | Next.js (App Router), TypeScript, Redux, Konva | Telas, editor de slides, `/pdf-maker` (renderização para export), rotas `app/api/*` |
| Runtime de exportação | `presentation-export/` | Node + Chromium (Puppeteer) | Gera PPTX/PDF a partir do deck; **gerado** por `scripts/sync-presentation-export.cjs`, versão em `package.json` (`presentationExportVersion`) |
| Desktop | `electron/` | Electron | Empacota backend e frontend (Mac, Windows, Linux) |
| Extração de documentos | `document-extraction-liteparse/`, `services/liteparse_service.py` | LiteParse | Lê documentos enviados |
| Templates | `templates/`, `layouts.json`, `servers/fastapi/templates` | JSON (`TemplateV2`) | Layouts embutidos (upstream + 60 pastas `rainha-*`) |
| Implantação | `deploy/hostinger`, `Dockerfile`, `docker-compose.yml`, `nginx.conf` | Docker, nginx | Imagem única (nginx + FastAPI + Next) |
| Scripts | `scripts/` | Node, bash | Portões de teste e docs, conversores de template, checagem de env, build |

Banco: SQLite por padrão (`/app_data/fastapi.db`), Postgres possível; migrações Alembic em `servers/fastapi/alembic/versions` (cabeça registrada em `servers/fastapi/migrations.py` como `REVISION_HEAD`). Arquivos de usuário, imagens, fontes e exports ficam em `app_data/` (volume, fora do git). [fato]

## 3. Mapa do código

### Backend (`servers/fastapi`)

- `server.py` sobe o app; `mcp_server.py` expõe ferramentas MCP; `migrations.py` guarda `REVISION_HEAD`.
- `api/v1/ppt/endpoints/`: `presentation.py` (criar, preparar, gerar, stream, editar), `outlines.py`, `slide.py`, `template.py`, `brand_kit.py`, `fonts.py`, `images.py`, `icons.py`, `files.py`, `chat.py`, `community.py`, `export_postprocess.py`, e um arquivo por provedor (`openai.py`, `anthropic.py`, `google.py`, `ollama.py`, `openrouter.py`, `codex_auth.py`).
- `api/v1/auth` (login, cadastro, verificação de e-mail, redefinição de senha), `api/v1/billing` (planos, checkout, webhook Stripe, carteira), `api/v1/admin`, `api/v1/profile`, `api/v1/webhook`, `api/v1/async_tasks`; `api/v2` (geração unificada, `/generate/smart`).
- `models/sql/`: tabelas (presentation, slide, template_v2, brand_kit, font_upload, users, billing, chat…). `models/*.py`: modelos Pydantic de entrada e saída.
- `services/`: `database.py` (sessão e escopo por dono), `brand_kit_service.py`, `brand_import_service.py`, `brand_styles.py`, `template_references.py`, `export_task_service.py`, `liteparse_service.py`, `api_keys.py`, `billing/` (`wallet.py`, `rates.py`, `metering.py`, `enforcement.py`), `signup/`, `chat/`.
- `utils/`: `llm_calls/` (prompts e chamadas: `generate_smart_presentation.py`, geração de conteúdo, estrutura, outline), `llm_utils.py` (`generate_structured_with_schema_retries`), `brand_kit.py`, `brand_identity.py`, `text_fit.py`, `schema_utils.py`, `ordered_slide_contents.py`, `native_charts.py`, `font_embed.py`, `pptx_theme.py`, `pptx_text_slack.py`, `pptx_font_report.py`, `safe_fetch.py`, `export_permissions.py`, seleção de provedor e de modelos (`available_models.py`, `get_dynamic_models.py`, `image_provider.py`).
- `tests/`: `unit`, `integration`, `regression`, `edge_cases`, `stripe_live` (sob demanda).

### Frontend (`servers/nextjs`)

- `app/(presentation-generator)/`: telas. `(dashboard)/` (painel, `marca`, `plano`, `creditos`, `perfil`, `settings`, `templates`, `admin`, `community`), `upload/` (tela inicial de geração), `outline/` (roteiro), `presentation/` (editor), `template-preview/`, `custom-template/`, `documents-preview/`, `services/api/` (clientes HTTP).
- `app/(export)` e `app/api/export-presentation`: caminho que o botão de exportar da interface usa (não passa por `export_from_url` do backend).
- `app/api/*`: rotas do Next (`export-presentation`, `user-config`, `has-required-key`, `runtime-config`, `upload-image`, `read-file`…).
- `components/slide-editor/` (editor Konva, texto, inserção), `components/Auth/`, `components/billing/`, `store/slices` (Redux), `lib/` (lógica pura testável: `brand-kit.ts`, `brand-recolor.ts`, `template-theme.ts`, `postprocess-pptx-export.ts`, `run-bundled-presentation-export.ts`, `dev-origins.mjs`), `utils/presentationVisual.ts`.
- Testes: `tests/*.test.mjs` (`node --test`), `cypress/` (componentes), `e2e/` (Playwright).

## 4. Como a geração funciona

Dois modos (`PRESENTATION_GENERATION_MODE`: `both`, `standard`, `smart`; configura UI e MCP, **não** autoriza a API REST):

1. **Padrão (`standard`)**: prompt/documento → **roteiro** (outline, uma tela de revisão) → escolha de template e, opcionalmente, de layout por slide → estrutura (qual layout cada slide usa) → conteúdo de cada slide por chamada ao LLM com esquema JSON do layout → imagens/ícones. Layouts são `TemplateV2` (elementos com posição em pixels, sem HTML).
2. **Inteligente (`smart`)**: uma chamada ao LLM devolve HTML livre do deck, `<section>` por slide, com `data-layout` (arquétipos em `SMART_LAYOUT_ARCHETYPES`). Entra direto no editor. Modelo pode ser outro via `SMART_LLM_MODEL`.

Pontos que costumam surpreender:

- Cada slide do modo padrão é uma chamada separada ao LLM; no stream elas rodam em paralelo (`PRESENTON_STREAM_SLIDE_CONCURRENCY`, padrão 3) e são consumidas na ordem (`OrderedSlideContents`).
- O conteúdo do slide passa por laço de correção (`generate_structured_with_schema_retries`): esquema, caracteres de controle, texto cortado, marcadores "N/D"/"TBD" e **encaixe de texto** (`utils/text_fit.py`, mede palavra e altura contra a caixa). Falha do validador de encaixe é ignorada, nunca bloqueia.
- `BrandIdentity` repete o mesmo `brand_name`/`brand_tagline` em todos os slides.
- A interface não usa `/generate`; usa `POST /presentation/create` e depois `POST /presentation/prepare` (e o stream).
- Perfis de visual (`utils/presentationVisual.ts`): o usuário escolhe "visual da empresa" ou "visual pronto" (Estilos da Rainha), e o código decide o modo.

## 5. Kit de Marca (área mais ativa)

Identidade visual do cliente (cores, fontes, logo, voz, diretrizes de conteúdo, opções de slide) aplicada à geração. Atrás de `PRESENTON_BRAND_KIT=1`, só em planos pagos (recurso `brand_kit`).

- Tabela `brand_kits` (um por usuário), `utils/brand_kit.py` valida e deriva o tema (`source=brand_kit`), `services/brand_kit_service.py` injeta na geração (voz anexada a `instructions`; bloco de identidade no prompt do Inteligente).
- No modo padrão: logo, rodapé e slide de encerramento como elementos do slide (`attach_brand_elements`), fontes trocadas por `apply_brand_fonts`, **recolorização na renderização** (`lib/brand-recolor.ts`), não no `ui` gravado.
- No Inteligente: `BrandLogoOverlay` desenha o logo por cima, posicionado por `brandLogoPlacement`; o prompt reserva a área.
- Importação: `POST /brand-kit/import` (site, com `utils/safe_fetch.py` contra SSRF) e `/brand-kit/import-pptx`; sempre devolvem sugestão sem gravar.
- Catálogo estático "Estilos da Rainha": `templates/assets/brand_styles.json`, `GET /brand-kit/styles`.
- A geometria da prévia em `/marca` (`lib/brand-kit.ts`) espelha a do backend (`utils/brand_kit.py`): mude os dois juntos.

## 6. Exportação

Backend monta o deck e chama o runtime de exportação (Chromium renderiza `/pdf-maker`). O botão da UI passa pela rota Next `/api/export-presentation` e depois chama `POST /api/v1/ppt/export/postprocess-pptx`, que troca gráficos e fontes e aplica o tema da marca. Flags experimentais, **desligadas por padrão**:

| Variável | Efeito |
| --- | --- |
| `PRESENTON_RENDER_CHECK=1` | mede o deck em Chromium e só relata |
| `PRESENTON_NATIVE_CHARTS=1` | gráficos Chart.js editáveis no PPTX |
| `PRESENTON_EMBED_FONTS=1` | embute fontes do catálogo (`.fntdata`) |
| `PRESENTON_TEXT_SLACK=1` | folga de largura em títulos e rótulos |
| `PRESENTON_BRAND_KIT=1` | habilita o Kit de Marca |

## 7. Cobrança, planos e autenticação

- Stripe (checkout embutido em `/plano`, webhook em `/api/v1/billing/webhook/stripe`), carteira de créditos e medição em `services/billing`. Modo Inteligente consome `BILLING_SMART_MULTIPLIER` (padrão 10) vezes mais; imagem custa `BILLING_CREDITS_PER_IMAGE` (5).
- Recursos por plano (`features` em `wallet.py`); rotas barradas por `enforcement.check_credits`, recursos dentro de rota por `enforcement.owner_has_feature`.
- Sensível: `BILLING_ENABLED`, `ENABLE_PUBLIC_SIGNUP`, e-mail. Trate qualquer mudança aqui com cuidado e pergunte antes.
- Auth: admin por `AUTH_USERNAME`/`AUTH_PASSWORD`; cadastro público com e-mail; login é por usuário. Isolamento por dono: tabelas com dado de cliente entram em `_STRICT_OWNER_MODELS` (`services/database.py`).

## 8. Ambientes e comandos

| Ambiente | Arquivo | Chaves |
| --- | --- | --- |
| Produção | `deploy/hostinger/.env` (modelo `env.example`) | só `live` do Stripe, SMTP real |
| Homologação local | `.env.local` (modelo `.env.local.example`) | só `test`, SMTP do Mailpit (`http://127.0.0.1:8025`) |
| Desenvolvimento/testes | container `presentor-development-1` | `test` |

```bash
docker compose up -d development                       # container de desenvolvimento
bash scripts/compose-local.sh --profile mailpit up -d development mailpit   # homologação local
bash scripts/run-full-suite.sh                         # suíte integral (pytest + node --test + tsc + npm test)
node scripts/check-env-mode.cjs local .env.local       # valida o modo do ambiente
git config core.hooksPath .githooks                    # uma vez por clone: ativa os hooks
```

Publicação: imagem construída no GitHub Actions (`docker-fork-image.yml`) e baixada na VPS; procedimento completo no RUNBOOK. Aplicação em `127.0.0.1:5001`.

## 9. Regras de trabalho (obrigatórias)

1. **Teste de regressão** em toda mudança de comportamento (falha sem a mudança, passa com ela). O push é bloqueado por `.githooks/pre-push` se tocar implementação sem teste ou se a suíte falhar. Bypass só emergencial: `TESTS_GATE_BYPASS='motivo' git push`. Nunca `--no-verify`.
2. **Documentação no mesmo commit**: no mínimo `.claude/docs/CURRENT_STATE.md` mais o documento aplicável; `.githooks/commit-msg` verifica. Se não muda o estado documentado, `[skip-docs]` na mensagem.
3. **Commits** em Conventional Commits, em português (`feat(export): …`, `fix(env): …`).
4. **Dependências do frontend** só de dentro do container: `docker exec presentor-development-1 sh -c 'cd /app/servers/nextjs && npm install'`. `npm install` no macOS quebra o container (binários Linux compartilhados).
5. **Nunca ler nem imprimir** `.env`, `.env.local`, `deploy/hostinger/.env`; use os modelos. Nenhum segredo em documento, teste ou log.
6. **Recurso experimental nasce desligado**; não inverta padrões sem pedido explícito.
7. **Pergunte antes de**: mexer em `deploy/hostinger`, trocar chave ou modo de ambiente, alterar migração Alembic já publicada, ampliar o que `.claude/tests-paths.txt` classifica como implementação.
8. **Migração Alembic nova** exige atualizar `REVISION_HEAD` em `servers/fastapi/migrations.py` (`tests/unit/test_migrations.py` falha se divergir).
9. **Tabela nova com dado de cliente** entra em `_STRICT_OWNER_MODELS`.
10. **Novo provedor de LLM** toca `servers/fastapi/utils`, `docker-compose.yml`, README e testes.
11. Estilo de resposta: separe fato verificado de inferência, registre lacuna em vez de preencher com suposição.

## 10. Armadilhas conhecidas

- O editor renderiza por `V1ContentRender` → `TemplateV2KonvaSlide`, que **não** passa por `TemplateV2HtmlSlidePreview`; correção visual precisa valer nos dois caminhos.
- Template em `templates/` com JSON inválido interrompe a importação de **todos** na inicialização.
- Cada `template.json` tem teto de 12 MB; enums de layout são validados por `SlideLayouts`/`MergedComponents`.
- Texto `decorative: true` sai igual em todo slide; o que a IA deve preencher não pode ser decorativo.
- O frontend em dev bloqueia `/_next/*` para hosts fora do loopback; `PRESENTON_PUBLIC_URL` alimenta `allowedDevOrigins`.
- O FastAPI do container de desenvolvimento pode não subir por banco local fora de sincronia com o Alembic (`table api_keys already exists`); anterior ao trabalho recente.
- O login local pede credenciais; algumas sessões de agente não as têm, então telas autenticadas ficam sem verificação visual.
- Aviso de fonte do PPTX não aparece no Electron (export por IPC).
- Falta validar no PowerPoint real: fontes embutidas, folga de caixas, tema da marca e logo SVG. [lacuna]

## 11. Estado em 2026-12-12

Branch `feat/smart-template-reference-brand-identity`; alterações em andamento e não commitadas: identidade de marca no Inteligente, template do usuário como referência, ajustes de export e de billing. O estado vivo e as validações estão em `.claude/docs/CURRENT_STATE.md` (leia o início: "Trabalho ativo"). Pendências de produto registradas: PR #1 (logo no Inteligente), rodada 2 de modelos, teste grátis com kit, privacidade/termos.

## 12. Onde aprofundar

| Preciso de… | Leia |
| --- | --- |
| Estado atual e o que ficou por verificar | `.claude/docs/CURRENT_STATE.md` |
| Componentes, fluxos e decisões (muito detalhado, em especial o Kit de Marca) | `.claude/docs/ARCHITECTURE.md` |
| Deploy, rollback, ambientes, troubleshooting, guard de docs | `.claude/docs/RUNBOOK.md` |
| Superfície de segurança e segredos | `.claude/docs/SECURITY.md` |
| Regras compartilhadas por todos os agentes | `AGENTS.md` |
| Variáveis de ambiente e instalação | `README.md` |
| Modos de geração, Bedrock, template v2, export a partir de JSON | `docs/*.md` |
| Visão e contribuição (upstream) | `VISION.md`, `CONTRIBUTING.md` |

Para entender uma área: comece pelo teste correspondente em `servers/fastapi/tests` ou `servers/nextjs/tests`; os nomes de teste descrevem o comportamento esperado e a decisão por trás.
