#!/bin/sh
#
# check-docs-update.sh — núcleo compartilhado do guard "documentação é
# Definition of Done".
#
# Recebe a mensagem de commit como primeiro argumento (pode ser vazia) e avalia
# o índice corrente. Sai com 0 quando o commit pode prosseguir e com 1 quando
# há implementação sem documentação correspondente.
#
# Instalado por claude-docs-organizer. Usado pelo hook nativo commit-msg e pelo
# hook PreToolUse do Claude Code, para que exista uma única regra.

set -eu

mensagem="${1-}"

repo_root="$(git rev-parse --show-toplevel 2>/dev/null)" || exit 0
cd "$repo_root" || exit 0

git_dir="$(git rev-parse --git-dir 2>/dev/null)" || git_dir='.git'

# Merges não são implementação: o conteúdo já foi revisado nos commits de origem.
if [ -f "$git_dir/MERGE_HEAD" ] || [ -f "$git_dir/CHERRY_PICK_HEAD" ] ||
   [ -d "$git_dir/rebase-merge" ] || [ -d "$git_dir/rebase-apply" ]; then
  exit 0
fi

case "$mensagem" in
  *'[skip-docs]'*) exit 0 ;;
esac

staged="$(git diff --cached --name-only --diff-filter=ACMR)"
[ -n "$staged" ] || exit 0

config='.claude/docs-paths.txt'

if [ ! -f "$config" ]; then
  cat >&2 <<EOF

Guard de documentação: configuração ausente.

  Esperado: $config

Esse arquivo lista os caminhos de implementação que exigem documentação no
mesmo commit. Sem ele o guard não sabe o que vigiar e recusa-se a aprovar às
cegas. Reinstale com a skill claude-docs-organizer ou execute:

  bash <skill>/scripts/install-docs-guard.sh "$repo_root"

EOF
  exit 1
fi

codigo_tocado=''
doc_tocado=false

for arquivo in $staged; do
  case "$arquivo" in
    *.md|*.mdx|.claude/docs/*|docs/*)
      doc_tocado=true
      continue
      ;;
  esac

  while IFS= read -r padrao; do
    case "$padrao" in
      ''|'#'*) continue ;;
    esac
    # shellcheck disable=SC2254
    case "$arquivo" in
      $padrao)
        codigo_tocado="$codigo_tocado $arquivo"
        break
        ;;
    esac
  done < "$config"
done

if [ -z "$codigo_tocado" ]; then
  exit 0
fi

if [ "$doc_tocado" = true ]; then
  exit 0
fi

cat >&2 <<EOF

Guard de documentação: implementação sem documentação no mesmo commit.

Arquivos de implementação nesta alteração:
EOF

for arquivo in $codigo_tocado; do
  printf '  - %s\n' "$arquivo" >&2
done

cat >&2 <<'EOF'

Toda implementação atualiza, no mesmo commit, a documentação que reflete o
estado do projeto: no mínimo .claude/docs/CURRENT_STATE.md, mais o documento
aplicável (ARCHITECTURE, RUNBOOK, SECURITY ou README).

Como prosseguir:
  - documente a alteração e inclua o arquivo no índice; ou
  - acrescente [skip-docs] à mensagem quando a alteração comprovadamente não
    muda o estado documentado.

Não use --no-verify: a garantia depende deste guard.

EOF

exit 1
