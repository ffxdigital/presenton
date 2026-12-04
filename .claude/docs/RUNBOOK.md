# Runbook

Procedimentos recorrentes de operação, manutenção e diagnóstico. Documente apenas comando comprovado por manifesto, script, CI ou execução real.

## Ambientes

| Ambiente | Arquivo | Chaves | Como subir |
| --- | --- | --- | --- |
| Produção (Hostinger) | `deploy/hostinger/.env` (modelo `env.example`) | só `live` do Stripe, SMTP real | `deploy/hostinger/docker-compose.yml`; app em `127.0.0.1:5001` atrás do nginx (`slides.nginx.conf`) |
| Homologação local | `.env.local` (modelo `.env.local.example`) | só `test` do Stripe, SMTP do Mailpit | `bash scripts/compose-local.sh --profile mailpit up -d development mailpit` |
| Desenvolvimento / testes | container `presentor-development-1` | `test` | `docker compose up -d development` |

E-mails da homologação aparecem em `http://127.0.0.1:8025` (Mailpit). Nenhum `.env` é versionado.

## Deploy e rollback

- Antes de subir produção, valide: `node scripts/check-env-mode.cjs production deploy/hostinger/.env`.
- Rode a suíte integral: `bash scripts/run-full-suite.sh`.
- Lacuna: o passo a passo de publicação na Hostinger e o rollback não estão registrados no repositório; documente aqui quando forem executados e comprovados.

## Rotinas recorrentes

- Suíte integral antes de push (portão automático em `.githooks/pre-push`).
- Testes sob demanda: `bash scripts/run-stripe-live-tests.sh` (Stripe de teste, test clocks, alguns minutos) e `bash scripts/run-e2e-browser.sh` (Playwright do checkout em `/plano`, app em `http://127.0.0.1:5001`).
- Runtime de exportação: `npm run sync:presentation-export` para instalar e `npm run check:presentation-export` para verificar.
- Dependências do frontend: instale de dentro do container (`docker exec presentor-development-1 sh -c 'cd /app/servers/nextjs && npm install'`).

## Troubleshooting

- `compose-local.sh` recusa subir: o `.env.local` tem chave `live` ou falta o arquivo; recrie com `cp .env.local.example .env.local` e use chaves `test`.
- Frontend do container quebrado depois de instalar dependências: um `npm install` no macOS trocou os binários de esbuild e SWC; reinstale de dentro do container.
- Push bloqueado: o portão de testes acusou implementação sem teste, suíte falhando, suíte não declarada ou arquivo rastreado alterado pela execução. Emergência: `TESTS_GATE_BYPASS='motivo' git push` (registrado em `.git/tests-gate-bypass.log`).
- `run-full-suite.sh` diz que o container não está rodando: `docker compose up -d development`.
- Testes do guard de documentação aparecem como `skipped` na suíte: o container foi criado antes de o `Dockerfile.dev` instalar `git`. Reconstrua (`docker compose build development`) ou instale na hora com `docker exec presentor-development-1 sh -c 'apt-get update && apt-get install -y --no-install-recommends git'`.

## Guard de documentação como Definition of Done

Toda implementação atualiza a documentação no mesmo commit. A regra está em `AGENTS.md`; a verificação mecânica tem três peças:

| Peça | Papel |
| --- | --- |
| `scripts/check-docs-update.sh` | núcleo compartilhado; decide bloquear ou liberar |
| `.githooks/commit-msg` | ponto autoritativo; índice final, qualquer ferramenta ou pessoa |
| `.claude/hooks/require-docs-update.sh` | hook `PreToolUse`; antecipa o bloqueio dentro da sessão do Claude Code |

O que o guard vigia está em `.claude/docs-paths.txt`. Mantenha a lista estreita: um guard que dispara em mudança cosmética cria o hábito do `--no-verify`.

Ativação, uma vez por clone:

```bash
git config core.hooksPath .githooks
```

Escape legítimo: `[skip-docs]` na mensagem de commit, quando a alteração comprovadamente não muda o estado documentado. `git commit --no-verify` desliga o hook nativo, mas não o hook `PreToolUse` do Claude Code.

Diagnóstico:

```bash
git config --get core.hooksPath          # deve responder .githooks
sh scripts/check-docs-update.sh ''       # avalia o índice corrente
bash ~/.claude/skills/claude-docs-organizer/scripts/docs-audit.sh .   # audita o layout inteiro
```

## Observabilidade, backups e jobs

- CI: `.github/workflows/test-all.yml` (ferramentas do repositório, FastAPI, Next.js), `codeql.yml` e `export-runtime-regressions.yml`; descrição em `.github/workflows/README.md`.
- Lacuna: backup de `app_data` e observabilidade de produção não estão documentados no repositório.
