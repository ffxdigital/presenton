# Instruções para agentes

Base de instruções compartilhada por todos os agentes. O Claude Code a lê através de `.claude/CLAUDE.md`, que a importa com `@../AGENTS.md`; Codex, Cursor e demais ferramentas leem este arquivo diretamente. Regra que vale para todos vive aqui e em nenhum outro lugar.

## Expectativas do repositório

- O Presentor é um fork do Presenton (gerador de apresentações com IA, Apache 2.0): backend FastAPI, frontend Next.js, app desktop Electron e runtime de exportação em `presentation-export/`.
- Preserve a compatibilidade com o upstream: mudança do fork entra com teste e sem reescrever o que não precisa mudar.
- Recursos experimentais ficam desligados por padrão e são ligados por variável de ambiente (`PRESENTON_RENDER_CHECK`, `PRESENTON_NATIVE_CHARTS`, `PRESENTON_EMBED_FONTS`). Não inverta esses padrões sem pedido explícito.
- Cobrança (Stripe), cadastro público e e-mail só se comportam como em produção com `BILLING_ENABLED`/`ENABLE_PUBLIC_SIGNUP`; trate qualquer mudança nessa área como sensível.
- Pergunte antes de: mexer em `deploy/hostinger`, trocar chave ou modo de ambiente, alterar migração Alembic já publicada, ou ampliar o que `.claude/tests-paths.txt` classifica como implementação.

## Mapa de contexto

- `README.md` — porta de entrada humana e referência das variáveis de ambiente.
- `.claude/docs/PROJECT_GUIDE.md` — **comece aqui**: panorama autossuficiente do projeto para qualquer IA ou pessoa nova.
- `.claude/docs/CURRENT_STATE.md` — estado atual e trabalho ativo.
- `.claude/docs/ARCHITECTURE.md` — arquitetura e decisões.
- `.claude/docs/RUNBOOK.md` — operação, ambientes, deploy e guard de documentação.
- `.claude/docs/SECURITY.md` — segurança e regras de segredos.
- `docs/` — documentação de produto herdada do upstream (modos de geração, Bedrock, template v2, export a partir de JSON).
- `VISION.md` e `CONTRIBUTING.md` — visão do projeto e guia de contribuição do upstream.

## Comandos do projeto

Verificados em `package.json`, `scripts/`, `docker-compose.yml` e `.github/workflows/test-all.yml`:

- Suíte integral: `bash scripts/run-full-suite.sh` (container `presentor-development-1`; suba com `docker compose up -d development`).
- Scripts da raiz: `npm test`; conversores de template: `npm run test:template-converter`, `npm run convert:template`, `npm run convert:presentation-template`.
- Runtime de exportação: `npm run sync:presentation-export` e `npm run check:presentation-export`.
- Homologação local: `bash scripts/compose-local.sh --profile mailpit up -d development mailpit`.
- Validar ambiente: `node scripts/check-env-mode.cjs production deploy/hostinger/.env` ou `node scripts/check-env-mode.cjs local .env.local`.

## Convenções

- Idioma dominante: português do Brasil nos documentos, mensagens de commit e comentários dos scripts; identificadores de código em inglês.
- Commits no padrão Conventional Commits (`feat(export): …`, `fix(env): …`), como no histórico.
- Testes do backend em `servers/fastapi/tests` (`unit`, `integration`, `regression`, `edge_cases`); do frontend em `servers/nextjs` (`node --test`, Cypress, Playwright em `e2e`); dos scripts em `scripts/*.test.mjs`.

## Segurança e limites

- Nenhum `.env` é versionado; só os modelos. Nunca coloque chave, token ou senha em documento, teste ou log.
- Produção usa só chaves `live` do Stripe; homologação e testes usam só chaves `test`. O `check-env-mode.cjs` e o `compose-local.sh` recusam a mistura.
- Instale dependências do frontend de dentro do container (ver "Ambiente"): um `npm install` no macOS quebra o frontend do container.

## Testes obrigatórios em toda implementação

Nenhuma funcionalidade ou mudança de comportamento é concluída sem teste automatizado de regressão que falhe sem a mudança e passe com ela.

O comando canônico da suíte integral é `bash scripts/run-full-suite.sh`. Ele roda no container `presentor-development-1` (`docker compose up -d development`) e cobre: `pytest` do backend (`servers/fastapi/tests`), `node --test` e `tsc` do frontend (`servers/nextjs`) e `npm test` dos scripts da raiz.

A regra é verificada mecanicamente. `scripts/check-tests-pass.sh` é o núcleo compartilhado; `.githooks/pre-push` é o ponto autoritativo, porque vale para qualquer ferramenta ou pessoa que use este clone; `.claude/hooks/require-tests-pass.sh` antecipa o bloqueio dentro da sessão do Claude Code e continua valendo com `--no-verify`. O que conta como implementação e como teste está em `.claude/tests-paths.txt`; os comandos da suíte estão em `.claude/tests-suite.txt`.

O push é bloqueado quando o intervalo enviado toca implementação sem tocar nenhum teste, quando qualquer comando da suíte falha, quando nenhuma suíte está declarada ou quando a execução altera arquivos rastreados. Um push que não toca implementação não roda a suíte.

Para entrega emergencial (incidente em produção, hotfix crítico, container de desenvolvimento indisponível), declare o motivo: `TESTS_GATE_BYPASS='motivo' git push`. Motivo vazio não libera. O uso fica registrado em `.git/tests-gate-bypass.log` e deixa débito até que uma suíte integral verde o quite. Não use `--no-verify`: a garantia depende deste portão.

Use a skill `e2e-suite-tests` para criar os testes que faltam, declarar a suíte e instalar ou corrigir o portão.

## Documentação obrigatória em toda implementação

Toda implementação atualiza, no mesmo commit, a documentação que reflete o estado do projeto: no mínimo `.claude/docs/CURRENT_STATE.md`, mais o documento aplicável entre `ARCHITECTURE.md`, `RUNBOOK.md`, `SECURITY.md` e `README.md`.

Esta regra é verificada mecanicamente, não apenas sugerida. `scripts/check-docs-update.sh` é o núcleo compartilhado; o hook nativo `.githooks/commit-msg` é o ponto autoritativo, porque roda com o índice final e vale para qualquer ferramenta ou pessoa; o hook `PreToolUse` em `.claude/hooks/require-docs-update.sh` antecipa o bloqueio dentro da sessão do Claude Code.

Quando a alteração comprovadamente não muda o estado documentado, acrescente `[skip-docs]` à mensagem de commit. Não use `--no-verify`: a garantia depende deste guard.

## Testes sob demanda (fora do gate de push)

- `scripts/run-stripe-live-tests.sh`: cenários com o Stripe de **teste** e test clocks (assinar, trocar de plano, cancelar, recusar e recuperar). Exige `STRIPE_SECRET_KEY` `sk_test_`, cria e apaga clientes de teste e leva alguns minutos. Código em `servers/fastapi/tests/stripe_live`.
- `scripts/run-e2e-browser.sh`: teste de navegador (Playwright) do checkout embutido em `/plano`. Precisa do app em `http://127.0.0.1:5001` com cobrança, cadastro público e `STRIPE_PUBLISHABLE_KEY`. Código em `servers/nextjs/e2e`.

## Ambiente

- `servers/nextjs/node_modules` é compartilhado com o container (binários Linux). Instale dependências **de dentro do container** (`docker exec presentor-development-1 sh -c 'cd /app/servers/nextjs && npm install'`); um `npm install` no macOS troca esbuild e SWC pelos binários do Mac e quebra o frontend do container.

## Ambientes (.env)

- **Produção**: `deploy/hostinger/.env` (modelo em `deploy/hostinger/env.example`), só com chaves `live` do Stripe e SMTP real. Valide antes de subir: `node scripts/check-env-mode.cjs production deploy/hostinger/.env`.
- **Homologação local**: `.env.local` na raiz (modelo em `.env.local.example`), só com chaves `test` do Stripe e SMTP do Mailpit (e-mails em `http://127.0.0.1:8025`). Suba com `bash scripts/compose-local.sh --profile mailpit up -d development mailpit`; o script recusa chave `live` antes de iniciar.
- Nenhum `.env` é versionado; só os modelos.

## Preparo do clone

Uma vez por clone, para ativar os hooks nativos (`pre-push` e `commit-msg`):

```bash
git config core.hooksPath .githooks
```

## Critérios de conclusão

Uma tarefa só está concluída quando a documentação foi atualizada, o guard passa e as validações abaixo foram executadas e reportadas:

- `bash scripts/run-full-suite.sh` passa por completo (ou o motivo de não ter rodado está reportado).
- Existe teste de regressão que falha sem a mudança e passa com ela.
- `.claude/docs/CURRENT_STATE.md` e o documento aplicável refletem o estado novo.
- `git diff --check` limpo e nenhum `.env` ou segredo no diff.
