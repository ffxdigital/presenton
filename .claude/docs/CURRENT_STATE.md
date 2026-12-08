# Estado atual

Mapa de recuperação: o que um agente ou pessoa precisa saber para retomar o projeto sem depender de histórico de conversa nem de memória local da máquina. Mantenha compacto — isto não é changelog.

## Trabalho ativo

- Export de apresentações: verificação de renderização (`scripts/render-check.mjs`) gráficos Chart.js editáveis no PPTX (`servers/fastapi/utils/native_charts.py`) e fontes embutidas no PPTX (`servers/fastapi/utils/font_embed.py`, `PRESENTON_EMBED_FONTS`), todos atrás de flag e desligados por padrão. Fonte embutida ainda não foi aberta no PowerPoint. Correção de 2026-12-07: o botão de exportar da interface usa a rota do Next.js e nunca aplicava gráficos nativos nem fontes; agora o Next chama o endpoint de pós-processamento do FastAPI (ver ARCHITECTURE). Ainda não validado ponta a ponta pela interface nem na VPS.
- Kit de Marca (identidade visual do cliente aplicada à geração): Fases 1 a 5 de 5 implementadas (as Fases 1 a 4 já estão no `origin/main`; a 5, logo nos slides e na exportação, ainda sem commit). Commitadas na `main`: Fase 1 (`9cde814b`) e Fase 2 (`82b1c4e4`); Fase 3 (injeção na geração atrás de `PRESENTON_BRAND_KIT`, `use_brand_kit`, `services/brand_kit_service.py`) no commit seguinte, que também corrige `REVISION_HEAD` em `migrations.py` (esquecido nas Fases 1 e 2: `test_migrations.py` falhava nesses dois commits). O logo é desenhado por `BrandLogoOverlay` (também no `/pdf-maker`, de onde sai o PPTX/PDF) e referencia o arquivo do kit; não foi conferido em PPTX real nem com SVG. A tela e o logo não foram abertos num navegador nesta sessão: só tipos (`tsc`) e testes de lógica verificados. Decisões pendentes: `font_uploads` não tem `owner_id` (fontes visíveis entre contas) e se o kit fica restrito a planos pagos. A migração nova ainda não foi aplicada em Postgres; `deploy/hostinger/env.example` não recebeu a flag (pede autorização no `AGENTS.md`).
- Kit de Marca, cores nos layouts: implementado (ver ARCHITECTURE, "Cores do kit nos layouts de template") a recolorização que faz gráficos e formas dos templates seguirem a cor do kit, que o teste em produção mostrou ausente no Momentum e no Executive. Verificado: suíte integral (backend 1952 testes, frontend, `tsc`, scripts) e testes novos (`tests/brand-recolor.test.mjs`, 8, incluindo os dados reais do Momentum; `test_brand_kit_generation.py`, 7 novos). **Não verificado**: visualmente em navegador, na exportação PPTX real nem na produção (a VPS roda `pt-br-20261207d`, sem esta mudança, e ainda não foi publicada). Limites conhecidos: imagens raster não são recoloridas; fundo, card e texto não mudam; decks anteriores não têm a paleta do template e seguem com as cores dele; templates com várias famílias de cor só trocam a família da cor principal e as cores de gráfico.
- O ajuste mais recente dos gráficos nativos (rótulos de valor, cor por barra e escala dos eixos) está no commit `b0e4e4df`.
- Padronização do layout `.claude/` (este documento, `ARCHITECTURE.md`, `RUNBOOK.md`, `SECURITY.md`, `.claude/CLAUDE.md`, `.claude/rules/`) e instalação do guard de documentação.

## Estado visível

- Últimos commits: `b0e4e4df` (gráficos nativos com rótulos, cor por barra e escala), `f29fce49` (gráficos Chart.js editáveis no PPTX e documentação das flags), `ada66e0a` (verificação de renderização no export), `c628853c` (mailer recusa autenticar sem TLS), `83613e72` e `c23c52a4` (separação de `.env` de produção e homologação).
- Cobrança Stripe, cadastro público e portão de testes de push já existem e estão ativos.

## Validações que comprovam o estado

- Portão de testes de push: `bash scripts/run-full-suite.sh`.
- `scripts/check-docs-update.test.mjs` cobre o guard de documentação e roda no host e no container. O `Dockerfile.dev` instala `git` (camada própria, depois do Node); um container antigo precisa de rebuild ou da instalação manual descrita no `RUNBOOK.md`, senão esses testes ficam `skipped`.

## Bloqueios, riscos e lacunas conhecidas

- Arquivos não rastreados que provavelmente não devem ser commitados: `.build.log` e `.claude/settings.json.tests-bak`.
- Deploy na VPS (build da imagem na própria VPS, troca de `PRESENTON_IMAGE`, rollback) e login do ChatGPT em produção por túnel SSH estão documentados no `RUNBOOK.md`; o script de backup da VPS não está versionado no repositório.
- Login do ChatGPT: a tela de configurações explica o fluxo de colar a URL de retorno e valida a entrada (`lib/codex-manual-input.ts`, teste `tests/codex-manual-input.test.mjs`). Verificada em produção em 2026-12-07 (imagem `pt-br-20261207c`): passo a passo, botão desabilitado e erro para URL sem `code=` funcionam, e o login pelo túnel SSH conectou a conta. Sem teste: envio de URL válida colada nessa versão. Layout da coluna de instruções é estreito. Desconectar limpa o modelo selecionado (reescolher e salvar).
- Produção (VPS `rppg-vps`) roda a imagem `pt-br-20261208` (commit `23cf140b`, Kit de Marca Fases 1 a 5, publicada em 2026-12-08; antes era a `pt-br-20261207d`, commit `7256e409`, Fases 1 a 4; migração `a1b2c3d4e5f6` aplicada, tabela `brand_kits` criada; `PRESENTON_BRAND_KIT=1` ligada em 2026-12-07 (testada em 2026-12-07: tela, gravação e tema na geração funcionam, mas no template Momentum o gráfico e a arte mantêm o azul do template em vez da cor do kit; a exportação PPTX com o kit funciona (1 gráfico nativo, fonte Lato embutida), mas o arquivo também não traz a cor do kit (tema padrão do Office e azuis do template); o template Executive se comporta igual (gráfico roxo do template, tema do kit só nas variáveis); o logo da Fase 5 publicado em `pt-br-20261208` **não aparecia** no editor nem no `/pdf-maker` (o reducer normalizava o tema e perdia o logo); a correção está no código, falta publicar e reconferir em produção; sem teste de PDF, fonte do kit e templates personalizados; o kit "Teste kit" e três decks de teste (um em branco, de geração interrompida) ficaram na conta admin, com o kit desligado; o compose da VPS ganhou a linha da flag, que não está em `deploy/hostinger`); a publicação da Fase 5 não traz migração nova: o head segue `a1b2c3d4e5f6`) com `PRESENTON_NATIVE_CHARTS=1` e `PRESENTON_EMBED_FONTS=1`. Exportação PPTX pelo botão testada em 2026-12-07 com um deck real: 2 gráficos nativos editáveis (planilha embutida) e a fonte Inter embutida; o arquivo abriu no PowerPoint sem reparo (confirmado pelo usuário). Sem teste: Keynote, Google Slides, itálico e decks com muitas fontes.
- Modelo de ameaças formal e desenho de autorização por usuário não escritos (ver `SECURITY.md`).

## Próximos documentos e arquivos a ler

- `AGENTS.md` (regras de testes, documentação e ambientes).
- `.claude/docs/ARCHITECTURE.md`, `.claude/docs/RUNBOOK.md`, `.claude/docs/SECURITY.md`.
- `README.md` (variáveis de ambiente e flags do export) e `docs/` (modos de geração, template v2).
