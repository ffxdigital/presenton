# Documentação

Ao alterar implementação, atualize no mesmo commit a documentação que reflete o estado do projeto.

- Estado, validações e bloqueios vão para `.claude/docs/CURRENT_STATE.md`, que é mapa de recuperação e não changelog.
- Decisões, componentes e fluxos vão para `.claude/docs/ARCHITECTURE.md`.
- Procedimentos, deploy, rollback e troubleshooting vão para `.claude/docs/RUNBOOK.md`.
- Autenticação, autorização, segredos e superfície exposta vão para `.claude/docs/SECURITY.md`.
- Instalação, execução e testes vão para `README.md`.

Regras normativas que valem para qualquer agente pertencem ao `AGENTS.md` da raiz, nunca a este arquivo nem a `.claude/CLAUDE.md`: os dois últimos apenas apontam para a base.

Separe fato confirmado de inferência, registre lacuna conhecida em vez de preenchê-la com suposição, e não descreva como automático nenhum arquivo que não seja carregado automaticamente pelo Claude Code.
