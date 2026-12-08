# Arquitetura

Registre apenas fato confirmado por evidência do repositório. Marque explicitamente o que for inferência.

## Visão geral

O Presentor é um fork do Presenton, gerador open source de apresentações com IA (README, `VISION.md`). Roda como aplicação web em Docker ou como app desktop (Electron). A entrada de usuário é um prompt, um documento ou um PPTX próprio; a saída é uma apresentação editável, exportável como PPTX ou PDF.

O fork acrescenta, sobre o upstream, cobrança com Stripe, cadastro público com confirmação por e-mail, separação de ambientes por `.env` e verificações de export (evidência: `servers/fastapi/api/v1/billing`, `servers/fastapi/api/v1/auth`, `scripts/check-env-mode.cjs`, `scripts/render-check.mjs`).

## Componentes

| Componente | Local | Papel |
| --- | --- | --- |
| Backend | `servers/fastapi` | API FastAPI (`api/v1`, `api/v2`), serviços, modelos, migrações Alembic, servidor MCP (`mcp_server.py`). |
| Frontend | `servers/nextjs` | Next.js: editor de slides, geração, templates, cobrança e cadastro (`app/`, `components/`, `store/`). |
| Desktop | `electron` | Empacota backend e frontend como app Mac, Windows e Linux. |
| Runtime de exportação | `presentation-export` | Gerado por `scripts/sync-presentation-export.cjs`, não versionado; versão em `package.json` (`presentationExportVersion`). |
| Extração de documentos | `document-extraction-liteparse` e `servers/fastapi/services/liteparse_service.py` | Leitura de documentos enviados. |
| Templates | `templates/`, `layouts.json`, `servers/fastapi/templates` | Layouts embutidos; conversores em `scripts/convert-*.mjs`. |
| Implantação | `deploy/hostinger` | `docker-compose.yml`, `env.example` e `slides.nginx.conf` de produção. |

Perfis do `docker-compose.yml`: `production`, `production-gpu`, `development`, `development-gpu` e `mailpit` (perfil `mailpit`).

## Fluxos de dados

- **Geração**: dois modos escolhidos por `PRESENTATION_GENERATION_MODE` (`both`, `standard`, `smart`); `standard` usa layouts fixos com etapa de outline, `smart` gera direto no editor. Ver `docs/presentation-generation-modes.md`.
- **Export**: o backend monta o deck e chama o runtime de exportação. Três flags experimentais, desligadas por padrão: `PRESENTON_RENDER_CHECK=1` (mede o deck num Chromium e só relata) e `PRESENTON_NATIVE_CHARTS=1` (gráficos Chart.js editáveis no PPTX, em `servers/fastapi/utils/native_charts.py`) e `PRESENTON_EMBED_FONTS=1` (embute no PPTX as fontes do catálogo local como `.fntdata`, em `servers/fastapi/utils/font_embed.py`). O botão de exportar da interface passa pela rota do Next.js `/api/export-presentation` (`servers/nextjs/lib/run-bundled-presentation-export.ts`), não por `export_from_url`; por isso, depois do runner, `servers/nextjs/lib/postprocess-pptx-export.ts` chama `POST /api/v1/ppt/export/postprocess-pptx` (`servers/fastapi/api/v1/ppt/endpoints/export_postprocess.py`), que reusa `ExportTaskService.postprocess_pptx` (troca de gráficos e fontes). Falha nesse passo é só registrada.
- **Kit de Marca (Fases 1 a 5 de 5)**: tabela `brand_kits` (`servers/fastapi/models/sql/brand_kit.py`, migração `a1b2c3d4e5f6`), um kit por usuário (`owner_id` único, isolamento pelo `_STRICT_OWNER_MODELS` de `services/database.py`). `servers/fastapi/utils/brand_kit.py` valida a entrada (hex, nome e URL de fonte seguros para CSS), converte o kit em `PresentationThemeData` (`build_brand_theme`: só `primary` é obrigatório; contraste de texto WCAG AA 4,5:1 corrigido com aviso; paleta de gráficos completada) e sanitiza logo (PNG/JPEG por assinatura; SVG por lista de tags e atributos permitidos, sem DTD). O tema usa a fonte de corpo; `heading_font` fica guardada, sem uso até haver tema com fonte de título. Endpoints em `servers/fastapi/api/v1/ppt/endpoints/brand_kit.py`, sob `/api/v1/ppt/brand-kit`: `GET` (devolve `null` sem kit), `PUT` (cria ou atualiza o kit do dono e devolve o tema derivado com avisos de contraste), `DELETE` (remove kit e arquivos de logo), `POST /logo?variant=light|dark` (exige kit existente; valida formato, tamanho e até 4096 px; SVG é sanitizado) e `DELETE /logo?variant=`. Logos ficam em `images/users/<owner>/brand/` e a resposta traz a URL `/app_data/images/...`; o caminho de arquivo é o que vai ao banco. **Injeção na geração** (`servers/fastapi/services/brand_kit_service.py`), só com `PRESENTON_BRAND_KIT=1` (desligada por padrão), kit habilitado do dono e `use_brand_kit` verdadeiro (padrão, nos pedidos de `generate` e `from-json`): o tema do kit substitui o do template em `PresentationModel.theme` (`source: brand_kit`), a fonte do kit se soma a `fonts` e o `voice` é anexado ao fim de `instructions` sob o título "Diretrizes de marca…". Como o handler persiste `instructions`, o bloco de voz fica gravado na apresentação e vale nas regenerações; a tela de instruções poderá mostrá-lo. O modo `smart` e a regeneração não consultam o kit nesse endpoint. **Fluxo da interface** (Fase 4): a interface não usa `/generate`; ela chama `POST /presentation/create` (aqui o kit entra: voz anexada a `instructions`, `theme` gravado com `source: brand_kit`, campo `use_brand_kit`, padrão `true`) e depois `POST /presentation/prepare` (soma a fonte do kit, lida de `theme`, a `fonts`; `prepare` não grava tema). No editor, `usePresentationData` usa `pickPresentationTheme` (`servers/nextjs/lib/template-theme.ts`): o tema do template vence o gravado, **exceto** quando o gravado tem `source: brand_kit`. `GET /brand-kit/status` informa se a flag está ligada. Tela em `/marca` (`app/(presentation-generator)/(dashboard)/marca/page.tsx`, item "Marca" na barra lateral; lógica pura em `lib/brand-kit.ts`, cliente em `services/api/brand-kit.ts`): formulário, prévia ao vivo e envio de logo e fonte. Convenção dos logos: `variant=light` é o logo **para fundo claro** e `variant=dark`, o **para fundo escuro**. A opção de desligar o kit por geração é o interruptor `enabled` da tela (não há seletor na tela de geração). **Logo nos slides** (Fase 5): ao criar a apresentação, `brand_theme_payload` grava em `presentation.theme` o campo `logo` (`{light, dark}`, URLs `/app_data/...`; ausente quando o kit não tem logo). `BrandLogoOverlay` (`app/(presentation-generator)/components/BrandLogoOverlay.tsx`) desenha o logo no canto inferior direito do canvas 1280x720, escolhido por `pickBrandLogoSrc` (`lib/brand-kit.ts`) pela luminância do fundo do **tema** (não do slide), só com `theme.source === "brand_kit"`. Está em `SlideScale` (editor, modo apresentação, miniaturas e slides V1 do `/pdf-maker`) e, no `/pdf-maker`, também nos ramos de template v2 e smart; a exportação PPTX/PDF sai da página `/pdf-maker`, então o logo vai junto. O logo é uma referência ao arquivo do kit, não uma cópia: trocar ou remover o logo no kit altera ou apaga o logo das apresentações já criadas (se o arquivo some, a imagem é omitida). O reducer `setPresentationData` normaliza sempre `presentation.theme` com `normalizeTemplateTheme`, que descartava `source` e `logo`; por isso `normalizeTemplateTheme` agora devolve o logo em `brandLogo` (`extractBrandLogo` lê o payload gravado ou o tema já normalizado), e `pickBrandLogoSrc` aceita os dois formatos. Sem isso o logo não aparecia nem no editor nem no `/pdf-maker` (achado no teste em produção de 2026-12-08, imagem `pt-br-20261208`). Lacunas: posição fixa (pode sobrepor conteúdo no canto), escolha pelo fundo do tema e não por slide, e logo SVG no PPTX não foi verificado.
- **Cores do kit nos layouts de template (recolorização)**: os layouts de template guardam cores fixas em hex dentro do `ui` de cada slide e o tema da apresentação (variáveis CSS `--primary-color`, `--graph-N`) não as alcança; por isso o kit gravava o tema e os gráficos e formas seguiam azuis ou roxos do template. Correção em duas partes. **Servidor**: `attach_template_palette` (`services/brand_kit_service.py`) grava em `presentation.theme.template_colors` a paleta do template escolhido (cores válidas em minúsculas), no `/prepare` (fluxo da interface, onde o template só é conhecido nesse passo, via `_prepare_template_theme`) e em `apply_brand_theme_and_fonts` (`generate` e criação a partir de JSON); só atua em tema `source: brand_kit`. **Cliente**: `servers/nextjs/lib/brand-recolor.ts` (função pura) monta a regra a partir das duas paletas e reescreve o `ui` ao renderizar: cor igual à `primary` ou a uma `graph_N` do template vira a do kit, e cor cromática da mesma família de matiz da `primary` (±28°) segue o matiz do kit mantendo a distância de luminosidade; preto, branco, cinzas, outras famílias e URLs não mudam. `BrandRecolorProvider` (contexto) envolve o editor, o modo apresentação e, no `/pdf-maker`, cada slide; `TemplateV2HtmlSlidePreview` lê o contexto, então miniaturas, chat, editor e a exportação PPTX/PDF (que renderiza o `/pdf-maker`) usam as mesmas cores sem alterar o `ui` gravado. Decisão: recolorir na renderização, e não gravar o `ui` já trocado, para o deck continuar íntegro se o kit mudar ou for desligado e para não duplicar a lógica em Python. Limites: imagens (PNG/JPG, como a onda do Momentum) não são recoloridas; fundo, card e texto não são trocados (só a família da cor principal e as cores de gráfico); texto sobre cor principal clara pode perder contraste; decks criados antes desta mudança não têm `template_colors` e seguem com as cores do template; os cartões do Painel não passam pelo provider.
- **Cobrança**: checkout embutido em `/plano`, webhook em `/api/v1/billing/webhook/stripe`, carteira e medição em `servers/fastapi/services` e testes `test_billing_*`.

## Dependências internas e externas

- Provedores de LLM e de imagem configuráveis por variável de ambiente (OpenAI, Google, Vertex, Azure OpenAI, DeepSeek, Bedrock, Ollama e compatíveis com OpenAI); lista completa no `docker-compose.yml` e no README.
- Stripe (cobrança), SMTP (Mailpit em homologação), Chromium (Puppeteer) para export.
- Banco e arquivos de usuário em `app_data` (montado como volume).

## Decisões técnicas

- Ambientes separados por arquivo: `deploy/hostinger/.env` só com chaves `live`; `.env.local` só com chaves `test`. `scripts/check-env-mode.cjs` valida o modo.
- Portão de testes: `scripts/check-tests-pass.sh` com `.githooks/pre-push` e hook `PreToolUse` (ver `AGENTS.md`).
- Dependências do frontend vivem no container, porque `node_modules` é compartilhado com binários Linux.

## Invariantes e pontos de extensão

- Recurso experimental nasce desligado.
- Migração Alembic nova exige atualizar `REVISION_HEAD` em `servers/fastapi/migrations.py`; `tests/unit/test_migrations.py` falha se divergir.
- `PRESENTATION_GENERATION_MODE` configura UI e MCP, não autoriza a API REST.
- Novo provedor de LLM toca `servers/fastapi/utils` (por exemplo `available_models.py`, `get_dynamic_models.py`, `image_provider.py`), `docker-compose.yml`, README e testes.

## Limites conhecidos e riscos técnicos

- Lacuna: os fluxos internos do editor Next.js e do app Electron não foram mapeados aqui.
- Lacuna: o procedimento de deploy da Hostinger além dos arquivos de `deploy/hostinger` não está documentado no repositório.
- Inferência: `docs/macos` trata de desenvolvimento no macOS; seu conteúdo não foi revisado.
