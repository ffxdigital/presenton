# Instruções para agentes

## Testes obrigatórios em toda implementação

Nenhuma funcionalidade ou mudança de comportamento é concluída sem teste automatizado de regressão que falhe sem a mudança e passe com ela.

O comando canônico da suíte integral é `bash scripts/run-full-suite.sh`. Ele roda no container `presentor-development-1` (`docker compose up -d development`) e cobre: `pytest` do backend (`servers/fastapi/tests`), `node --test` e `tsc` do frontend (`servers/nextjs`) e `npm test` dos scripts da raiz.

A regra é verificada mecanicamente. `scripts/check-tests-pass.sh` é o núcleo compartilhado; `.githooks/pre-push` é o ponto autoritativo, porque vale para qualquer ferramenta ou pessoa que use este clone; `.claude/hooks/require-tests-pass.sh` antecipa o bloqueio dentro da sessão do Claude Code e continua valendo com `--no-verify`. O que conta como implementação e como teste está em `.claude/tests-paths.txt`; os comandos da suíte estão em `.claude/tests-suite.txt`.

O push é bloqueado quando o intervalo enviado toca implementação sem tocar nenhum teste, quando qualquer comando da suíte falha, quando nenhuma suíte está declarada ou quando a execução altera arquivos rastreados. Um push que não toca implementação não roda a suíte.

Para entrega emergencial (incidente em produção, hotfix crítico, container de desenvolvimento indisponível), declare o motivo: `TESTS_GATE_BYPASS='motivo' git push`. Motivo vazio não libera. O uso fica registrado em `.git/tests-gate-bypass.log` e deixa débito até que uma suíte integral verde o quite. Não use `--no-verify`: a garantia depende deste portão.

Uma vez por clone: `git config core.hooksPath .githooks`.

## Testes sob demanda (fora do gate de push)

- `scripts/run-stripe-live-tests.sh`: cenários com o Stripe de **teste** e test clocks (assinar, trocar de plano, cancelar, recusar e recuperar). Exige `STRIPE_SECRET_KEY` `sk_test_`, cria e apaga clientes de teste e leva alguns minutos. Código em `servers/fastapi/tests/stripe_live`.
- `scripts/run-e2e-browser.sh`: teste de navegador (Playwright) do checkout embutido em `/plano`. Precisa do app em `http://127.0.0.1:5001` com cobrança, cadastro público e `STRIPE_PUBLISHABLE_KEY`. Código em `servers/nextjs/e2e`.

## Ambiente

- `servers/nextjs/node_modules` é compartilhado com o container (binários Linux). Instale dependências **de dentro do container** (`docker exec presentor-development-1 sh -c 'cd /app/servers/nextjs && npm install'`); um `npm install` no macOS troca esbuild e SWC pelos binários do Mac e quebra o frontend do container.

## Ambientes (.env)

- **Produção**: `deploy/hostinger/.env` (modelo em `deploy/hostinger/env.example`), só com chaves `live` do Stripe e SMTP real. Valide antes de subir: `node scripts/check-env-mode.cjs production deploy/hostinger/.env`.
- **Homologação local**: `.env.local` na raiz (modelo em `.env.local.example`), só com chaves `test` do Stripe e SMTP do Mailpit (e-mails em `http://127.0.0.1:8025`). Suba com `bash scripts/compose-local.sh --profile mailpit up -d development mailpit`; o script recusa chave `live` antes de iniciar.
- Nenhum `.env` é versionado; só os modelos.
