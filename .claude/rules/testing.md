# Testes

Toda implementação vem acompanhada de teste automatizado de regressão que falha sem a mudança e passa com ela. Isso vale para qualquer agente e para qualquer pessoa que use este clone.

A suíte integral do projeto precisa passar por completo antes do push, tanto os testes da funcionalidade nova quanto os que já existiam. Os comandos canônicos estão em `.claude/tests-suite.txt`; o que conta como implementação e como teste está em `.claude/tests-paths.txt`.

A regra é verificada mecanicamente pelo portão descrito no `AGENTS.md` da raiz. Use a skill `e2e-suite-tests` para descobrir a stack com evidência, criar os testes que faltam, declarar a suíte e instalar ou corrigir o portão. Não reescreva os scripts do portão à mão: eles são versionados e testados na skill.

Para entrega emergencial — incidente em produção, hotfix crítico, sistema de que a suíte depende indisponível — declare o motivo em `TESTS_GATE_BYPASS`. O uso fica registrado e deixa débito até que uma suíte integral verde o quite. Não use `--no-verify`.

Regras normativas que valem para qualquer agente pertencem ao `AGENTS.md` da raiz, nunca a este arquivo nem a `.claude/CLAUDE.md`: os dois últimos apenas apontam para a base.
