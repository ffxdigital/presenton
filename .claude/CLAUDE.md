<!-- claude-docs-organizer: layout=v2 doctrine=2026-12-04 -->
<!-- Este comentário é removido antes de o arquivo entrar no contexto e não consome tokens. Não o apague: docs-audit.sh o usa para distinguir um layout conforme de um layout divergente. -->

@../AGENTS.md

## Claude Code

O Claude Code carrega automaticamente `.claude/CLAUDE.md`, `.claude/rules/*.md` e `CLAUDE.local.md`. Este arquivo importa o `AGENTS.md` da raiz, que é a base de instruções compartilhada com Codex, Cursor e demais agentes: edite as regras lá para manter todos em sincronia e não as duplique aqui. Os documentos de apoio ficam em `.claude/docs/` e são lidos sob demanda pelo mapa de contexto abaixo.

### Mapa de contexto

- [docs/PROJECT_GUIDE.md](docs/PROJECT_GUIDE.md) — panorama completo do projeto (stack, mapa do código, regras, armadilhas).
- [docs/CURRENT_STATE.md](docs/CURRENT_STATE.md) — trabalho ativo, validações e próximos arquivos a ler.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — componentes, fluxos e decisões técnicas.
- [docs/RUNBOOK.md](docs/RUNBOOK.md) — operação, deploy, troubleshooting e o guard de documentação.
- [docs/SECURITY.md](docs/SECURITY.md) — superfície de segurança e regras de segredos.

### Regras específicas do Claude

- Os hooks `PreToolUse` de `.claude/settings.json` bloqueiam `git push` sem testes (`hooks/require-tests-pass.sh`) e `git commit` sem documentação (`hooks/require-docs-update.sh`). Quando bloquearem, corrija a causa; não contorne com `--no-verify`.
- Não leia nem imprima `.env`, `.env.local` ou `deploy/hostinger/.env`; use os modelos (`.env.local.example`, `deploy/hostinger/env.example`).
- Dependências do frontend se instalam de dentro do container `presentor-development-1`, nunca com `npm install` no macOS.
- Ao concluir uma implementação, atualize `docs/CURRENT_STATE.md` no mesmo commit.
