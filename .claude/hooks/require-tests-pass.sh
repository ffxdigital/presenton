#!/usr/bin/env bash
#
# require-tests-pass.sh — hook PreToolUse do Claude Code.
#
# Lê o JSON do evento em stdin, age apenas quando o comando é um git push e
# delega a decisão ao núcleo compartilhado. Em violação escreve o motivo em
# stderr e sai com 2, que é o código documentado de bloqueio para PreToolUse:
# a saída de erro é devolvida ao Claude como razão.
#
# Vale mesmo quando alguém usa --no-verify, porque não depende do hook nativo.
#
# Aqui o intervalo avaliado é @{upstream}..HEAD, que é uma aproximação: um push
# com refspec explícita pode enviar outra coisa. Quem vê as refs de verdade é o
# hook nativo pre-push, que continua sendo o ponto autoritativo.

set -uo pipefail

entrada="$(cat)"

extrai_comando() {
  if command -v jq >/dev/null 2>&1; then
    printf '%s' "$entrada" | jq -r '.tool_input.command // empty' 2>/dev/null
    return
  fi
  printf '%s' "$entrada" |
    sed -n 's/.*"command"[[:space:]]*:[[:space:]]*"\(\([^"\\]\|\\.\)*\)".*/\1/p'
}

comando="$(extrai_comando)"
[[ -n "$comando" ]] || exit 0

# Só interessa git push. git push-tree, git pushd etc. ficam de fora.
[[ "$comando" =~ (^|[^[:alnum:]_-])git([[:space:]]+-[^[:space:]]+)*[[:space:]]+push([[:space:]]|$) ]] || exit 0

raiz="${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel 2>/dev/null)}"
[[ -n "$raiz" ]] || exit 0

nucleo="$raiz/scripts/check-tests-pass.sh"
[[ -f "$nucleo" ]] || exit 0

# O hook não herda o ambiente do comando, então o escape precisa ser lido do
# próprio texto. Sem isso o PreToolUse bloquearia um bypass que o hook nativo
# liberaria, e os dois discordariam sobre a mesma entrega.
extrai_bypass() {
  local valor
  valor="$(printf '%s' "$comando" |
    sed -n "s/.*TESTS_GATE_BYPASS='\\([^']*\\)'.*/\\1/p")"
  [[ -n "$valor" ]] && { printf '%s' "$valor"; return; }

  valor="$(printf '%s' "$comando" |
    sed -n 's/.*TESTS_GATE_BYPASS="\([^"]*\)".*/\1/p')"
  [[ -n "$valor" ]] && { printf '%s' "$valor"; return; }

  printf '%s' "$comando" |
    sed -n 's/.*TESTS_GATE_BYPASS=\([^[:space:]]*\).*/\1/p'
}

bypass="$(extrai_bypass)"

if saida="$(cd "$raiz" && TESTS_GATE_BYPASS="$bypass" sh "$nucleo" 2>&1)"; then
  exit 0
fi

printf '%s\n' "$saida" >&2
exit 2
