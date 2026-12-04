#!/bin/sh
#
# check-tests-pass.sh — núcleo compartilhado do portão "testes são Definition of
# Done".
#
# Avalia o intervalo de commits que está indo para o remoto, exige que uma
# mudança de implementação venha acompanhada de teste e executa a suíte integral
# declarada pelo projeto. Sai com 0 quando o push pode prosseguir e com 1 quando
# há bloqueio.
#
# Instalado por e2e-suite-tests. Usado pelo hook nativo pre-push e pelo hook
# PreToolUse do Claude Code, para que exista uma única regra.
#
# Uso: check-tests-pass.sh [--stdin]
#
#   --stdin  lê as linhas do protocolo pre-push em stdin, no formato
#            "<ref local> <sha local> <ref remota> <sha remoto>". Sem essa
#            opção o intervalo avaliado é @{upstream}..HEAD.

set -eu

ler_stdin=false
[ "${1-}" = '--stdin' ] && ler_stdin=true

# Fora de um repositório Git não há o que vigiar. É o caso de o agente ser
# aberto em um diretório qualquer para uma tarefa de outra natureza.
repo_root="$(git rev-parse --show-toplevel 2>/dev/null)" || exit 0
cd "$repo_root" || exit 0

git_dir="$(git rev-parse --git-dir 2>/dev/null)" || git_dir='.git'
case "$git_dir" in
  /*) ;;
  *) git_dir="$repo_root/$git_dir" ;;
esac

config_suite='.claude/tests-suite.txt'
config_paths='.claude/tests-paths.txt'

marcador_debito="$git_dir/tests-gate-debt"
registro_bypass="$git_dir/tests-gate-bypass.log"
marcador_prova="$git_dir/tests-gate-last-run"

# ---------------------------------------------------------------------------
# Configuração ausente: falha fechada
# ---------------------------------------------------------------------------

faltando=''
[ -f "$config_suite" ] || faltando="$faltando $config_suite"
[ -f "$config_paths" ] || faltando="$faltando $config_paths"

if [ -n "$faltando" ]; then
  cat >&2 <<EOF

Portão de testes: configuração ausente.

  Esperado:$faltando

O portão está instalado neste repositório mas não sabe qual é a suíte integral
nem o que conta como implementação e como teste, e recusa-se a aprovar às
cegas. Use a skill e2e-suite-tests para descobrir a stack com evidência e
declarar a suíte, ou execute:

  bash <skill>/scripts/install-tests-guard.sh "$repo_root"

EOF
  exit 1
fi

# ---------------------------------------------------------------------------
# Escape de emergência
# ---------------------------------------------------------------------------

# Existe para incidente em produção, hotfix crítico e para o caso em que a
# suíte nem pode ser executada porque um sistema de que ela depende está fora.
# Exige motivo: um valor vazio não libera nada. Fica registrado e deixa débito
# até que uma suíte integral verde o quite.
motivo_bypass="${TESTS_GATE_BYPASS-}"

if [ -n "$motivo_bypass" ]; then
  carimbo="$(date -u '+%Y-%m-%dT%H:%M:%SZ' 2>/dev/null || printf 'data-indisponível')"
  head_agora="$(git rev-parse HEAD 2>/dev/null || printf 'sem-HEAD')"
  printf '%s\t%s\t%s\n' "$carimbo" "$head_agora" "$motivo_bypass" \
    >> "$registro_bypass" 2>/dev/null || true
  printf '%s\t%s\t%s\n' "$carimbo" "$head_agora" "$motivo_bypass" \
    > "$marcador_debito" 2>/dev/null || true

  cat >&2 <<EOF

[bypass] portão de testes dispensado
  motivo: $motivo_bypass
  registrado em ${registro_bypass#"$repo_root"/}
  débito de teste pendente até a próxima suíte integral verde

EOF
  exit 0
fi

# ---------------------------------------------------------------------------
# Intervalo que está indo para o remoto
# ---------------------------------------------------------------------------

arvore_vazia="$(git hash-object -t tree /dev/null 2>/dev/null || printf '')"

# Base de um sha que ainda não existe em nenhum remoto: o pai do commit novo
# mais antigo. Sem pai — branch órfã ou primeiro commit — a base é a árvore
# vazia, de modo que todo arquivo do intervalo conte como novo.
base_de() {
  sha_novo="$1"
  novos="$(git rev-list "$sha_novo" --not --remotes 2>/dev/null || printf '')"
  if [ -z "$novos" ]; then
    printf ''
    return 0
  fi
  mais_antigo="$(printf '%s\n' "$novos" | tail -n 1)"
  git rev-parse "$mais_antigo^" 2>/dev/null || printf '%s' "$arvore_vazia"
}

arquivos=''

acumular() {
  base="$1"
  topo="$2"
  [ -n "$base" ] || return 0
  novos="$(git diff --name-only --diff-filter=ACMR "$base" "$topo" 2>/dev/null || printf '')"
  [ -n "$novos" ] || return 0
  arquivos="$arquivos
$novos"
}

if [ "$ler_stdin" = true ]; then
  while read -r ref_local sha_local ref_remota sha_remoto; do
    [ -n "${sha_local:-}" ] || continue

    # Exclusão de branch: o sha local vem todo zerado e nada novo entra.
    case "$sha_local" in
      *[!0]*) ;;
      *) continue ;;
    esac

    case "${sha_remoto:-}" in
      '') acumular "$(base_de "$sha_local")" "$sha_local" ;;
      *[!0]*) acumular "$sha_remoto" "$sha_local" ;;
      *) acumular "$(base_de "$sha_local")" "$sha_local" ;;
    esac
  done
else
  topo="$(git rev-parse HEAD 2>/dev/null || printf '')"
  [ -n "$topo" ] || exit 0
  if base="$(git rev-parse --verify --quiet '@{upstream}' 2>/dev/null)" && [ -n "$base" ]; then
    acumular "$base" "$topo"
  else
    acumular "$(base_de "$topo")" "$topo"
  fi
fi

# Nada novo indo para o remoto.
[ -n "$(printf '%s' "$arquivos" | tr -d '[:space:]')" ] || exit 0

# ---------------------------------------------------------------------------
# Classificação: implementação e teste
# ---------------------------------------------------------------------------

# Cada linha de tests-paths.txt tem a forma "<tipo> <glob>", com tipo impl ou
# test. Os dois tipos são avaliados em passagens separadas e test tem
# precedência, para que um arquivo coberto pelos dois globs nunca dependa da
# ordem das linhas do arquivo.
casa_tipo() {
  arquivo="$1"
  alvo="$2"
  encontrou=1
  while IFS= read -r linha <&4; do
    case "$linha" in
      ''|'#'*) continue ;;
    esac

    tipo="${linha%%[ 	]*}"
    [ "$tipo" = "$alvo" ] || continue

    padrao="${linha#"$tipo"}"
    while :; do
      case "$padrao" in
        ' '*|'	'*) padrao="${padrao#?}" ;;
        *) break ;;
      esac
    done
    [ -n "$padrao" ] || continue

    # shellcheck disable=SC2254
    case "$arquivo" in
      $padrao)
        encontrou=0
        break
        ;;
    esac
  done 4< "$config_paths"
  return "$encontrou"
}

impl_tocada=''
teste_tocado=false

# Divisão por linha em vez de pipe: um pipe rodaria o laço em subshell e as
# atribuições abaixo se perderiam. set -f impede que um nome de arquivo com
# caractere de glob vire expansão.
ifs_original="$IFS"
IFS='
'
set -f
for arquivo in $arquivos; do
  [ -n "$arquivo" ] || continue
  if casa_tipo "$arquivo" 'test'; then
    teste_tocado=true
    continue
  fi
  if casa_tipo "$arquivo" 'impl'; then
    impl_tocada="$impl_tocada
$arquivo"
  fi
done
set +f
IFS="$ifs_original"

# Um push que não toca implementação não paga o custo da suíte integral.
if [ -z "$(printf '%s' "$impl_tocada" | tr -d '[:space:]')" ]; then
  exit 0
fi

if [ "$teste_tocado" != true ]; then
  cat >&2 <<'EOF'

Portão de testes: implementação sem teste no intervalo que está sendo enviado.

Arquivos de implementação:
EOF
  printf '%s\n' "$impl_tocada" | while IFS= read -r arquivo; do
    [ -n "$arquivo" ] && printf '  - %s\n' "$arquivo" >&2
  done
  cat >&2 <<'EOF'

Toda mudança de comportamento entregue por um agente vem acompanhada de teste
automatizado de regressão que falha sem a mudança e passa com ela.

Como prosseguir:
  - escreva o teste, comite e envie de novo; ou
  - para uma entrega emergencial, declare o motivo:
      TESTS_GATE_BYPASS='incidente ...' git push

Não use --no-verify: a garantia depende deste portão.

EOF
  exit 1
fi

# ---------------------------------------------------------------------------
# Suíte integral
# ---------------------------------------------------------------------------

# Impressão do conteúdo, não apenas da lista de arquivos: git status --porcelain
# continua igual quando a suíte altera de novo um arquivo que já estava sujo, e
# a mutação escaparia. O diff contra HEAD cobre o conteúdo; o porcelain cobre os
# arquivos não rastreados, que não aparecem no diff.
impressao_arvore() {
  {
    git status --porcelain 2>/dev/null || printf ''
    git diff HEAD 2>/dev/null || printf ''
  } | cksum 2>/dev/null || printf 'desconhecido'
}

estado_antes="$(git status --porcelain 2>/dev/null || printf '')"
impressao_antes="$(impressao_arvore)"
head_atual="$(git rev-parse HEAD 2>/dev/null || printf 'sem-HEAD')"

# Prova anterior: só vale com árvore limpa e no mesmo HEAD. Com árvore suja o
# conteúdo não é o que foi provado e a suíte roda de novo.
if [ -z "$estado_antes" ] && [ -f "$marcador_prova" ]; then
  if [ "$(cat "$marcador_prova" 2>/dev/null || printf '')" = "$head_atual" ]; then
    exit 0
  fi
fi

tem_comando=false

# A configuração é lida pelo descritor 3 e cada comando recebe stdin de
# /dev/null: sem isso um comando que leia stdin consumiria as linhas restantes,
# do arquivo de configuração e do protocolo pre-push.
while IFS= read -r comando <&3; do
  case "$comando" in
    ''|'#'*) continue ;;
  esac
  tem_comando=true

  saida="$(mktemp "${TMPDIR:-/tmp}/tests-gate.XXXXXX")"
  status=0
  # A marca diz ao auditor que esta é a execução que quita o débito de um escape: sem ela, uma
  # suíte que audita o próprio repositório reprovaria pelo débito que vem quitar (18/11/2026).
  TESTS_GATE_EM_EXECUCAO=1 sh -c "$comando" </dev/null > "$saida" 2>&1 || status=$?

  if [ "$status" -ne 0 ]; then
    {
      printf '\nPortão de testes: a suíte integral falhou.\n\n'
      printf '  comando: %s\n' "$comando"
      printf '  status: %s\n\n' "$status"
      printf 'Final da saída:\n\n'
      tail -n 40 "$saida" | sed 's/^/  /'
      cat <<'EOF'

Todos os testes do projeto precisam passar antes do push, tanto os da
funcionalidade nova quanto os que já existiam.

Como prosseguir:
  - corrija o que quebrou e envie de novo; ou
  - para uma entrega emergencial, declare o motivo:
      TESTS_GATE_BYPASS='incidente ...' git push

Não use --no-verify: a garantia depende deste portão.

EOF
    } >&2
    rm -f -- "$saida"
    exit 1
  fi

  rm -f -- "$saida"
done 3< "$config_suite"

if [ "$tem_comando" != true ]; then
  cat >&2 <<EOF

Portão de testes: nenhuma suíte declarada.

  Esperado ao menos um comando em $config_suite

Use a skill e2e-suite-tests para descobrir a stack com evidência e declarar o
comando canônico da suíte integral. Enquanto o arquivo estiver vazio o portão
não tem como provar nada e bloqueia.

EOF
  exit 1
fi

# ---------------------------------------------------------------------------
# A suíte não pode alterar arquivo rastreado
# ---------------------------------------------------------------------------

impressao_depois="$(impressao_arvore)"

if [ "$impressao_antes" != "$impressao_depois" ]; then
  cat >&2 <<'EOF'

Portão de testes: a suíte alterou arquivos rastreados durante a execução.

O resultado não prova o conteúdo que está sendo enviado, porque a árvore mudou
depois do commit. Isso costuma indicar artefato gerado, snapshot atualizado
automaticamente ou arquivo temporário fora do .gitignore.

Como prosseguir:
  - inspecione git status, comite ou ignore o que foi gerado e envie de novo.

EOF
  exit 1
fi

# ---------------------------------------------------------------------------
# Verde: quita o débito e registra a prova
# ---------------------------------------------------------------------------

rm -f -- "$marcador_debito" 2>/dev/null || true
printf '%s' "$head_atual" > "$marcador_prova" 2>/dev/null || true

exit 0
