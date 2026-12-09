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
### Publicação na VPS (comprovada em 2026-12-07)

A VPS é acessada pelo alias SSH `rppg-vps` (usuário `ubuntu`, com `sudo`; o login de root está desligado). O app roda em `/opt/presenton`, que **não é um clone git**: só tem `docker-compose.yml`, `.env` (root, modo 600), `Caddyfile`, `slides.nginx.conf` e `app_data`. O compose usa uma imagem pronta (`PRESENTON_IMAGE`, hoje `ghcr.io/ffxdigital/presenton:<tag>`), sem `build:`. Publicar significa construir uma imagem nova na própria VPS e trocar a tag.

1. Garanta que o commit a publicar está enviado ao remoto (`git status -sb`). O build usa o commit informado ao `git archive`, não o working tree. Se o checkout tiver commits locais ainda não enviados (por exemplo de outra sessão), use o hash do commit enviado no lugar de `HEAD` no passo 2, para não publicar código sem passar pelo portão.
2. Envie o código e inicie o build em segundo plano (leva alguns minutos; a imagem tem cerca de 5,4 GB):

```bash
git archive HEAD | ssh rppg-vps 'sudo rm -rf /opt/presenton-src && sudo mkdir -p /opt/presenton-src && sudo tar -x -C /opt/presenton-src && cd /opt/presenton-src && (sudo nohup nice -n 15 docker build -t ghcr.io/ffxdigital/presenton:pt-br-AAAAMMDD -f Dockerfile . > /tmp/presenton-build.log 2>&1 &)'
```

3. Espere o log terminar com `naming to ...pt-br-AAAAMMDD done` (`ssh rppg-vps 'tail -3 /tmp/presenton-build.log'`).
4. Backup antes de trocar: `ssh rppg-vps 'sudo /usr/local/sbin/presenton-backup.sh'` (SQLite, `app_data`, `.env` e compose; envia ao R2) e `sudo cp -p /opt/presenton/.env /opt/presenton/.env.bak-$(date +%Y%m%d%H%M)`.
5. Troque a tag: ajuste `PRESENTON_IMAGE` no `.env` da VPS e rode `cd /opt/presenton && sudo docker compose up -d --no-build --pull never --force-recreate presenton`. O `--force-recreate` é obrigatório para o container ler o `.env` novo.
6. Verifique: container `healthy` (`sudo docker ps`), `https://slides.rainhadoppt.com.br/` com 200 e, para uma flag, `sudo docker exec presenton-presenton-1 sh -c 'echo [$PRESENTON_NATIVE_CHARTS]'`.
7. Se a versão traz migração Alembic, confira no banco real, não pela CLI: `sudo docker exec presenton-presenton-1 python -c "import sqlite3;print(sqlite3.connect('/app_data/fastapi.db').execute('select * from alembic_version').fetchall())"` deve mostrar o head novo, e o log do container traz `Running upgrade <antigo> -> <novo>`.

**Rollback:** volte `PRESENTON_IMAGE` para a tag anterior (as imagens antigas permanecem na VPS até um `docker image prune`) e repita o passo 5. Os dados ficam em `app_data`; o backup do passo 4 cobre o caso de migração de banco.

**Limpeza de disco da VPS (2026-12-09):** o disco passou de 33 GB para 15 GB usados (de 97 GB). Removidos: as imagens `pt-br-20261208f` e `pt-br-20261208g` (`docker rmi`), todo o cache de build (`docker builder prune -af`, 17,7 GB, nenhum build rodando) e a pasta `/opt/presenton-src`, cujo código já não correspondia à imagem em uso. Ficaram a `pt-br-20261208i` (em produção) e a `pt-br-20261208h` (rollback). Tags anteriores citadas como rollback neste documento (`e`, `f`, `g`, `20261207d`) **não existem mais** na VPS. Os backups locais não foram mexidos: o `presenton-backup.sh` já guarda os 7 últimos (`KEEP=7`, cerca de 2 GB) e envia cada um ao R2; backups manuais de publicação contam nessa conta e empurram os diários para fora do disco local. Depois da limpeza o contêiner seguiu `healthy` e o site respondeu 200. Efeito colateral: o próximo build não tem cache e leva mais tempo. Para repetir depois de cada publicação: mantenha só a imagem em uso e a anterior, rode `sudo docker builder prune -af` quando não houver build em andamento e apague `/opt/presenton-src` depois do build.

**Swap da VPS (2026-12-09):** a VPS (7,8 GB de RAM, 2 núcleos) não tinha swap; foi criado `/swapfile` de 4 GB (root, modo 600, ext4), ativado e gravado no `/etc/fstab` (`/swapfile none swap sw 0 0`, backup `/etc/fstab.bak-<data>`). Conferido com `swapoff -a` seguido de `swapon -a`, que leu a linha do `fstab`; não houve reinício da máquina. `vm.swappiness` ficou no padrão (60). O objetivo é que um pico de memória na exportação (Chromium) fique lento em vez de derrubar o contêiner. Conferir: `swapon --show` e `free -h`. Desfazer: `sudo swapoff /swapfile`, remover a linha do `/etc/fstab` e `sudo rm /swapfile`.

Depois de publicar uma imagem com a compressão do `nginx.conf` (2026-12-09 em diante), confira na VPS que um JSON grande sai comprimido, por exemplo `curl -s -D - -o /dev/null -H 'Accept-Encoding: gzip' http://127.0.0.1:5001/app_data/templates/<arquivo>.json | grep -i content-encoding`, e que a geração continua chegando aos poucos na tela (o SSE não pode ser comprimido).

Armadilhas já vistas:

- O `.env` da VPS pode terminar **sem quebra de linha**. Um `echo VAR=1 >> .env` cola a variável no fim da última linha, e o container sobe sem a flag. Confira o último byte antes de acrescentar e confirme com `docker exec ... printenv` depois do restart.
- Não imprima o `.env` ao conferir: use contagens (`grep -c '^VAR=1$'`) ou `diff` contra o backup.
- As flags `PRESENTON_RENDER_CHECK`, `PRESENTON_NATIVE_CHARTS` e `PRESENTON_EMBED_FONTS` ficam desligadas se ausentes do `.env`. Gráficos nativos exigem `PRESENTON_NATIVE_CHARTS=1` e o commit `82d504a2` ou posterior (a exportação pelo botão da interface passa por `/api/v1/ppt/export/postprocess-pptx`).
- `ubuntu` não tem acesso ao socket do Docker sem `sudo`; use `sudo docker ...`.
- `docker exec ... python -m alembic current` **não serve** para conferir migração: a CLI usa um banco placeholder e mostra a revisão antiga mesmo com o banco do app atualizado. Use o `select` do passo 7.
- Ao esperar o build, `pgrep -f "docker build"` dentro de `ssh ... 'bash -c ...'` casa com o próprio comando e nunca termina. Confira o fim do log (`naming to ... done`) ou use `pgrep -x docker`.

Verificado em 2026-12-07: a imagem `pt-br-20261207d` (commit `7256e409`, com o Kit de Marca e a migração `a1b2c3d4e5f6`, `add brand_kits`) foi publicada por este procedimento. Backup `presenton-202612072216.tgz` (281 MB, também no R2); o `.env` mudou só na linha `PRESENTON_IMAGE`; container `healthy`, página com 200, migração aplicada no banco real e tabela `brand_kits` criada. `PRESENTON_BRAND_KIT` não foi definida, então o recurso segue desligado em produção. Rollback não foi necessário nem exercitado.

### Kit de Marca em produção (ligado em 2026-12-07)

`PRESENTON_BRAND_KIT=1` está no `.env` da VPS e o recurso está ativo na imagem `pt-br-20261207d`. O compose da VPS (`/opt/presenton/docker-compose.yml`, cópia fora do git) precisou de uma linha própria, `- PRESENTON_BRAND_KIT=${PRESENTON_BRAND_KIT:-}`, depois da de `PRESENTON_EMBED_FONTS`: **uma variável no `.env` só chega ao container se o compose a repassar**. Backups: `docker-compose.yml.bak-20261207222131` e `.env.bak-20261207222131`. Para ligar uma flag nova, confira com `grep -n NOME /opt/presenton/docker-compose.yml` antes e, depois do `--force-recreate`, com `docker exec presenton-presenton-1 sh -c 'echo [$NOME]'`.

Lacuna: `deploy/hostinger/docker-compose.yml` e `env.example` do repositório não têm a flag (mexer ali pede autorização), então um compose recopiado do repositório para a VPS desliga o recurso sem aviso. Ambiente verificado (`BRAND=[1]`, container `healthy`, página com 200).

Teste do kit em produção (2026-12-07, conta `admin`, imagem `pt-br-20261207d`):

- **Funcionou:** a tela `/marca` abre, salva (`PUT /api/v1/ppt/brand-kit` 200, linha em `brand_kits`) e mostra a prévia. A geração pela interface (modelo do ChatGPT, template Momentum, 5 slides) gravou em `presentations.theme` o tema `source: brand_kit` e a página recebeu `--primary-color` e `--graph-0` com a cor do kit.
- **Correção publicada e verificada (imagem `pt-br-20261208e`, commit `c9587f6b`, 2026-12-08):** foram três correções em sequência, cada uma achada por um teste em produção. (1) `c55fc529` trocou as cores só no caminho de exportação; (2) `de3b8746` ligou o editor Konva (`V1ContentRender`), que é outro renderizador; (3) `c9587f6b` fez o `normalizeTemplateTheme` preservar a paleta do template (`brandTemplateColors`), porque o store do editor guarda o tema normalizado, sem `source` nem `template_colors`. Resultado com o kit `#0B5FA5`: **Momentum** (deck gerado antes da correção 3, recarregado): gráfico em `#005296` (era `#0037C2`); PPTX exportado pelo endpoint, com 1 gráfico nativo em `005296`, formas em `0057A0` e nenhum azul original do template (`213EBB`, `1A3DB3`, `0037C2`, `2444B8`, `4F68C4` ausentes). **Executive** (deck novo): gráfico em `#187acb` (era roxo `#6354a3`/`#a386ea`); o azul-marinho `#1f3344` é neutro e não muda. Não recolorizadas: ondas decorativas do Momentum (imagem raster, seguem `rgb(0,39,179)`). Não verificado: PPTX do Executive, abrir o PPTX no PowerPoint, e se o editor preserva a marca `brandRecolored` depois de editar e salvar um slide. As três linhas abaixo descrevem o comportamento **antes** das correções.
- **Resíduo do reteste (2026-12-08), depois da limpeza:** os três decks de teste (Momentum `0979bb92…` e `a43df35d…`, Executive `d7fcb487…`) foram apagados a pedido (`DELETE /api/v1/ppt/presentation/<id>`, 204) e o kit foi desligado (`GET /api/v1/ppt/brand-kit` devolve `enabled: false`; o kit "Teste kit" `#0B5FA5` e o logo de teste seguem salvos, sem ser aplicados). O arquivo `teste-recolor_*.pptx` de `/app_data/exports/users/<id>/` também foi apagado (`rm` dentro do container, só ele). Sobrou, no Painel, o deck `3af298b2…` (3 slides, criado às 12:25, não é do reteste das cores; provavelmente do teste do logo por outra sessão). Para o próximo teste, ligue o kit em `/marca` antes de gerar e desligue depois.
- **(Antes da correção) Limite observado:** no template Momentum as barras do gráfico (Chart.js em canvas) saíram em `rgb(0,55,194)` e a arte do slide de abertura continuou azul do template, não a cor `#0B5FA5` do kit, mesmo depois de recarregar. O conteúdo dos slides não traz cor fixa, então a cor vem do layout, que não usa as variáveis do tema nesses elementos (inferência; o código do layout não foi lido). Outros templates não foram testados.
- **(Antes da correção) Exportação PPTX com o kit (testada no mesmo deck, pelo botão Exportar):** funciona. O log mostrou `native_charts replaced=1 skipped=0` e `pptx postprocess { chartsReplaced: 1, chartsSkipped: 0, fontsEmbedded: ['Lato'] }`, e o arquivo é um zip válido com `ppt/charts/chart1.xml` e duas fontes em `ppt/fonts`. A cor do kit não chega ao arquivo: `0B5FA5` não aparece em nenhum XML; o gráfico usa `0037C2`, as formas `0033CC` e `F6F7FC`, e o tema do PPTX é o padrão do Office (`accent1` `4472C4`). O arquivo reproduz o que o Momentum desenha, o que confirma o limite acima. Não aberto no PowerPoint.
- **(Antes da correção) Segundo template (Executive, mesmo briefing de 5 slides, kit ligado):** o mesmo resultado. A página recebeu `--primary-color` e `--graph-0` em `#0b5fa5`, mas os pixels do gráfico saíram em `rgb(99,84,163)` e `rgb(163,134,234)`, o roxo do template, e o título e as formas seguem a paleta dele. Com dois templates integrados (Momentum e Executive) o kit grava o tema na apresentação e não colore os gráficos nem a arte; a causa provável é que os layouts embutem a paleta (inferência, código dos layouts não lido). Impacto: hoje o kit só afeta de fato o que o layout lê das variáveis do tema; o resultado visível depende do template.
- **Não testado:** logo (a Fase 5 foi publicada em 2026-12-08, ver abaixo, e ainda não foi exercitada), exportação em PDF, fonte do kit, tom de voz, templates personalizados e os demais templates integrados.
- **Armadilha do teste:** o deck só é gravado no banco quando o streaming termina (o painel mostra "Criando sua apresentação"). Recarregar ou navegar durante a geração deixa um deck com um único slide em branco (`__blank_slide__`); espere os 5 slides aparecerem e confira com `select count(*) from slides where presentation like '<id>%'`.
- **Para inspecionar um PPTX exportado na VPS:** `ssh rppg-vps "sudo docker exec -i presenton-presenton-1 python - <arquivo>" < script.py`; o `-i` é obrigatório para o container ler o script da entrada padrão. Os arquivos ficam em `/app_data/exports/users/<id do usuário>/`.
- **Resíduo deixado:** o kit "Teste kit" (`#0B5FA5`) segue salvo na conta `admin`, com "Usar nas novas apresentações" desligado, e três decks de teste ficaram no Painel: "Reuniões objetivas, resultados melhores" (`af8ab7d3…`, Momentum), o do Executive (`75ab69b5…`) e um deck em branco (`6539444d…`) de uma geração interrompida. O kit foi ligado de novo só durante o teste do Executive e desligado em seguida. O botão "Apagar kit" da tela remove o kit.
- **Verificação de cor sem abrir o arquivo:** com o deck aberto, `getComputedStyle` não enxerga o Chart.js; amostre os pixels do `<canvas>` (`getImageData`) para ver a cor real das barras.

Verificado em 2026-12-08: a imagem `pt-br-20261208` (commit `23cf140b`, Kit de Marca Fase 5, logo nos slides e na exportação) foi publicada por este procedimento, com o build a partir do hash enviado ao remoto. Backup `presenton-202612080900.tgz` (282 MB, também no R2) e `.env.bak-202612080901`; só a linha `PRESENTON_IMAGE` mudou (conferido por `md5sum` das demais linhas). Container `healthy`, página com 200, `BRAND=[1] CHARTS=[1] FONTS=[1]`, head do banco `a1b2c3d4e5f6` (sem migração nova), nenhum erro nas últimas 200 linhas do log e o marcador `data-brand-logo` presente nos chunks do Next. Teste do logo em produção (2026-12-08, conta `admin`): o envio do logo em `/marca` funcionou (aparece na prévia) e o tema gravado traz `source: brand_kit` e `logo`, mas o logo **não foi desenhado** no editor nem em `/pdf-maker` (0 elementos `img[data-brand-logo]`): `setPresentationData` normaliza o tema e descartava o logo. Corrigido (`normalizeTemplateTheme` preserva `brandLogo`, commit `8c08efd5`) e publicado em `pt-br-20261208c` (build a partir do hash enviado; backup `presenton-202612080958.tgz`, só a linha `PRESENTON_IMAGE` mudou no `.env`, container `healthy`, página 200, flags em `1`, head do banco `a1b2c3d4e5f6`, log sem erro). Reteste na mesma conta: `/pdf-maker` com 3 logos em 3 slides (180×53 px, a 32 px das bordas direita e inferior, imagem carregada) e logo visível no editor; o PPTX gerado por `POST /presentation/{id}/export` traz o PNG do logo como `p:pic` nativo nos 3 slides, a 32 px das bordas. Não conferido: abrir o PPTX no PowerPoint, logo SVG e logo escuro sobre fundo escuro. Armadilha de publicação: outra atividade também publica na VPS e a tag `pt-br-20261208b` já estava em uso (criada às 09:29 e em produção), então use `docker images ghcr.io/ffxdigital/presenton` antes de escolher a tag e nunca reutilize uma existente (o build retaga ao terminar). Para conferir: `document.querySelectorAll("img[data-brand-logo]")` no editor e em `/pdf-maker?id=...`. Resíduo na conta `admin`: kit ligado com logo de teste vermelho (`LOGO`) e o deck `3af298b2…`. Rollback não foi necessário nem exercitado; para voltar, `PRESENTON_IMAGE=ghcr.io/ffxdigital/presenton:pt-br-20261207d`. Armadilha nova: `diff <(...)` com `sudo` por `ssh` falha (`/dev/fd/63`); compare com `md5sum` das linhas filtradas.

Verificado em 2026-12-08: a imagem `pt-br-20261208f` (logo do kit como elemento do slide e item no painel, commit `80509aad`) foi publicada pela outra sessão, não por esta; o build foi visto em andamento na VPS e depois o container `healthy` por mais de 7 minutos, sem build rodando. Conferido por hash, dentro do container: `utils/brand_kit.py` (`740f060c…`) igual ao de `80509aad` e `cdee58c8`, e `insert-elements.ts`, `lib/brand-kit.ts` e `lib/template-theme.ts` iguais aos de `cdee58c8`. Não conferido: o backup e o `.env.bak` dessa troca, o fluxo do logo no navegador, as flags dentro do container e o restante da imagem (só esses quatro arquivos foram comparados). Lacuna conhecida: o código-fonte que ficou em `/opt/presenton-src` não corresponde a essa imagem (falta o teste novo de logo), então não use essa pasta para saber o que roda; compare por hash dentro do container. O checkout principal tinha alterações ainda não commitadas em `brand_kit.py` e em dois testes de logo; se a outra sessão publicar de novo antes de commitar, a VPS pode divergir do `main`.
Teste visual em produção da `pt-br-20261208g` (2026-12-08, conta `admin`): a `pt-br-20261208f` (logo como elemento solto na raiz do `ui`, deck `1ae4968d…`) mostrava o logo nas miniaturas mas **não no canvas do editor**, porque o importador do Konva (`extractLayoutElements`) só lê os `elements` da raiz quando o slide não tem `components`; o `ffe8fd31` grava o logo como componente `brand_logo`, o mesmo formato do painel Imagens. Reteste com deck novo `0bcc637b…`: o logo aparece no canvas no canto inferior direito, clicar seleciona e arrastar move (uma tentativa), o painel Imagens lista o logo da marca, `img[data-brand-logo]` = 0 (sem camada fixa duplicada) e o PPTX traz o logo como `p:pic` nativo nos 3 slides (91×16 px em 1157,672, a 32 px das bordas direita e inferior). Backup `presenton-202612081150.tgz` (285 MB, também no R2) gravado depois da troca, repetindo o script, que saiu com 0. Não conferido: salvar a posição depois de recarregar, abrir o PPTX no PowerPoint, logo SVG e logo escuro sobre fundo escuro. Limpeza feita em seguida: kit da conta `admin` desligado (`enabled: false`, dados e logo de teste mantidos) e os decks `1ae4968d…` e `0bcc637b…` apagados (204); sobram o deck legado `3af298b2…` e PPTX exportados em `/app_data/exports/`. Rollback, se necessário: `PRESENTON_IMAGE=ghcr.io/ffxdigital/presenton:pt-br-20261208f` (ou `e`, que ainda usa a camada fixa).

Verificado em 2026-12-08: a imagem `pt-br-20261208g` (commit `ffe8fd31`, "grava o logo como componente para aparecer no canvas do editor", só backend: `utils/brand_kit.py`, dois testes e docs) foi construída e publicada por este procedimento, com o código enviado por `git archive` do hash já no remoto. Container `healthy`, página com 200, `BRAND=[1] CHARTS=[1] FONTS=[1]`, nenhum traceback nas últimas 80 linhas do log, `.env.bak-20261208114958` criado e só a linha `PRESENTON_IMAGE` mudou (`f` para `g`, a `f` ficou na VPS para rollback). `utils/brand_kit.py` dentro do container tem o hash `79e4ea4d…` de `ffe8fd31`. **Backup desta troca não rodou:** o `presenton-backup.sh` saiu com "outro backup em andamento" (a outra sessão rodava um) e o procedimento seguiu mesmo assim; o último backup completo é o `presenton-202612081117.tgz`, de uns 33 minutos antes, e não houve migração nesta troca. Lição: confira a saída do backup antes de trocar a imagem, em vez de deixar o `set -e` decidir (o script sai com código 0 nesse caso). Não conferido: o fluxo do logo no navegador com o kit ligado (o kit segue desligado).

Verificado em 2026-12-08: a imagem `pt-br-20261208h` (commit `5a3b64ea`, reaplicado em rebases do `main` local de 2026-12-08 e enviado ao remoto como `eec7765f`, que é o hash definitivo; o `generate_smart_presentation.py` em `eec7765f` tem o mesmo md5 `05adc063…` do container; "arquétipos de layout e anti-repetição na geração inteligente", só backend: `utils/llm_calls/generate_smart_presentation.py`, um teste unitário e docs) foi construída e publicada por este procedimento. O código foi enviado por `git archive` de um commit que ainda não estava no remoto (a outra sessão o tinha só local); se ele for reescrito antes do push, o hash da imagem deixa de existir no histórico, então confira o commit no remoto depois do push. Build com saída 0 em 128 s, sem outro build na VPS. Desta vez o backup rodou e foi conferido antes da troca: `presenton-202612081434.tgz` (287 MB), com cópia no R2 de tamanho conferido. `.env.bak-1796751309` criado e só a linha `PRESENTON_IMAGE` mudou (`g` para `h`, a `g` ficou na VPS para rollback). Container `healthy` em menos de 1 minuto, página com 200, `BRAND_KIT`, `NATIVE_CHARTS` e `EMBED_FONTS` em 1, nenhum traceback nos 3 minutos seguintes, e o `generate_smart_presentation.py` dentro do container tem o mesmo md5 (`05adc063…`) do arquivo em `5a3b64ea`. Não conferido: nenhuma apresentação foi gerada pelo modo inteligente em produção, então os arquétipos e a anti-repetição não foram vistos funcionando.

Verificado em 2026-12-08: a imagem `pt-br-20261208i` (commit `9587a2be`, `SMART_LLM_MODEL` e o provedor Anthropic em produção) é a que roda na VPS desde a troca da outra sessão, com a `h` mantida para rollback. Conferido depois da troca: `PRESENTON_IMAGE=…:pt-br-20261208i`, contêiner `healthy`, `LLM=anthropic`, `ANTHROPIC_MODEL=claude-haiku-5-5`, `SMART_LLM_MODEL=claude-sonnet-5-5` e as três flags em 1; `configured_llm.py`, `get_env.py` e `generate_smart_presentation.py` dentro do contêiner têm o mesmo md5 dos arquivos em `9587a2be`. Backup `presenton-202612081955.tgz` e as cópias `.env.bak-202612081956` e `docker-compose.yml.bak-202612081956` estão descritos em "Modelo por modo", abaixo, junto do rollback (que também restaura o `LLM=codex`).

Teste com duas identidades em produção (2026-12-08, imagem `pt-br-20261208h`, conta `admin`, template Momentum, 5 slides, mesmo briefing): o kit foi ligado, o deck A gerado com "Teste kit" (`#0B5FA5`), o kit trocado para "Teste laranja" (`#C2410C`, mesmo logo) e o deck B gerado. A conta guarda um kit só, então "duas identidades" significa trocar o kit entre as gerações. Resultado: no editor, o deck A tem gráfico de rosca e círculos em tons de azul e o B tem círculos e blocos de destaque em laranja; nos PPTX exportados, o A só tem azul do kit (`0B5FA5`, `0057A0`) e neutros, e o B tem laranja do kit (`BE3700`, `BE4210`) e nenhum azul do kit. O logo aparece em todos os slides dos dois. Não acompanham o kit: as ondas e outras artes em imagem (a faixa lilás do slide 2 e o canto azul do slide 5 do B), um violeta `660DF2` do slide 4 do B (2 usos, origem não investigada) e o bege da tabela do template. Observados no B e não investigados: "Canais-chave" quebrou a palavra em duas linhas e fotos em preto e branco ficaram sobre os números do slide 5; o layout sorteado foi outro, então não dá para atribuir ao kit. Limites: as duas identidades usam o mesmo logo (logo diferente e fundo escuro não testados); a contagem por família de cor nos PPTX é aproximada; os PPTX não foram abertos no PowerPoint. Limpeza: o kit voltou a "Teste kit" azul e desligado, os dois decks, o deck `56965a85…` e os PPTX `kit-A-azul_*`, `kit-B-laranja_*` e `teste-logo_*` foram apagados da VPS (a primeira exportação de cada kit rodou duas vezes depois de um timeout do script, então havia dois arquivos de cada).

Teste do logo para fundo escuro em produção (2026-12-08, imagem `pt-br-20261208i`, conta `admin`, template Dynamic, 5 slides): como o `pick_logo_variant` escolhe a variante só pela **cor de fundo do kit** (`theme.data.colors.background`), não pelo fundo de cada slide, o teste subiu um logo claro de teste (SVG simples, cinza `#F5F5F5`, feito para isso) como variante "fundo escuro" (`POST /api/v1/ppt/brand-kit/logo?variant=dark`), pôs `#0B1220` na cor de fundo do kit, ligou o kit e gerou o deck. Resultado: o logo claro aparece no canto inferior direito dos slides escuros do Dynamic no editor, os 5 slides do deck usam só o arquivo `logo-dark-…` e o PPTX exportado traz o logo como PNG 182×32 com brilho médio de 245/255 (claro) nos 5 slides. Limites: o logo de teste não é um logo real; kit sem fundo escuro definido continua usando a variante "fundo claro", então num template escuro ele põe um logo escuro sobre fundo escuro (caso não testado); PDF não testado. Observado fora do logo: no Dynamic os números dos blocos ficaram no verde do template, não no azul do kit (não investigado). Limpeza: o deck de teste, o PPTX `kit-logo-escuro_*` e o logo claro de teste foram apagados, a cor de fundo foi limpa e o kit voltou a "Teste kit" azul, desligado, só com o logo claro original. Ao fim a conta tinha 0 decks; os 3 que sobravam do teste anterior sumiram sem que esta sessão os apagasse (o log do contêiner desde o último reinício só mostra o `DELETE` do deck de teste), e a causa não foi apurada.

### Flags de exportação em produção (comprovado em 2026-12-07)

`PRESENTON_NATIVE_CHARTS=1` e `PRESENTON_EMBED_FONTS=1` estão ligadas no `.env` da VPS. Para ligar ou desligar uma flag: faça backup do `.env` (`sudo cp -p .env .env.bak-$(date +%Y%m%d%H%M)`), ajuste a linha (confira a quebra de linha final, ver armadilhas acima) e recrie o container com `--force-recreate`.

Como verificar uma exportação feita pelo botão da interface:

1. Exporte o deck em PPTX na tela da apresentação (menu Exportar).
2. No log (`sudo docker logs --since 5m presenton-presenton-1`), procure `native_charts replaced=N skipped=0`, `embed_fonts embedded=[...] skipped=[]` e `pptx postprocess { chartsReplaced, fontsEmbedded }`, além de `POST /api/v1/ppt/export/postprocess-pptx` com 200.
3. Abra o arquivo mais recente de `/opt/presenton/app_data/exports/` como zip (a VPS não tem `unzip`; use `python3 -c` com `zipfile`): gráficos nativos aparecem como `ppt/charts/chartN.xml` com `ppt/embeddings/*.xlsx`; fontes como `ppt/fonts/fontN.fntdata`, com `<p:embeddedFontLst>` em `ppt/presentation.xml` e `fntdata` em `[Content_Types].xml`. Cuidado ao escolher o arquivo: ordene por data de modificação, porque exportações anteriores continuam na pasta.

Resultado comprovado com o deck "Palmeiras: do Palestra ao Verdão": 2 gráficos nativos editáveis e a fonte Inter embutida (arquivo de 35 KB para 364 KB, cerca de 330 KB por variante de fonte); o PowerPoint abriu sem reparo (confirmado pelo usuário). Não testados: Keynote, Google Slides, itálico e decks com muitas fontes (o arquivo cresce por fonte). Se o PowerPoint passar a pedir reparo ou ignorar a fonte, desligue `PRESENTON_EMBED_FONTS`.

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

## Login com ChatGPT (Codex) em produção

**Estado atual (2026-12-08):** a produção deixou o login do ChatGPT e roda com `LLM=anthropic` (chave de API da Anthropic), desde a imagem `pt-br-20261208i`; ver "Modelo por modo". Esta seção descreve o caminho do Codex, que volta a valer só se o `.env` for restaurado para `LLM=codex` (rollback) ou se esse provedor for escolhido de novo.

A OpenAI redireciona o navegador para `http://localhost:1455/auth/callback`. Esse `localhost` é o computador de quem faz o login, não a VPS. Na VPS a porta 1455 só escuta em loopback (`127.0.0.1:1455`, ver `deploy/hostinger/docker-compose.yml`), então o callback automático só funciona com um túnel SSH. O login vale para a instalação inteira: a conta conectada passa a ser a usada nas gerações de todos os usuários. Procedimento comprovado em 2026-12-07:

1. Libere a porta 1455 do seu computador. O container `presentor-development-1` a publica; pare-o antes (`docker stop presentor-development-1`) e religue depois (`docker compose up -d development`).
2. Abra o túnel e deixe-o rodando: `ssh -N -L 1455:127.0.0.1:1455 rppg-vps`.
3. Em `https://slides.rainhadoppt.com.br/settings` (como admin), escolha o provedor ChatGPT e clique em "Entrar com o ChatGPT". Conclua o login na OpenAI com a sua conta. A tela de configurações sai de "Aguardando login…" sozinha.
4. Sem túnel, o caminho alternativo é colar a URL completa do redirecionamento (a que tem `code=` e `state=`) no campo da tela "Aguardando login…". A tela mostra o passo a passo e valida o texto antes de enviar (`servers/nextjs/lib/codex-manual-input.ts`): URL sem `code=` ou com `error=` é recusada com uma mensagem, e o botão Enviar só habilita com entrada válida. O código expira em poucos minutos e vale só para a sessão de login em andamento.
5. Feche o túnel quando terminar.

Como confirmar pelo log da VPS: `sudo docker logs --since 10m presenton-presenton-1 | grep -v -E 'auth/status|billing'` deve mostrar `POST https://auth.openai.com/oauth/token` e `GET https://chatgpt.com/backend-api/codex/models` com 200.

Limite conhecido: a OpenAI só aceita `http://localhost:1455/auth/callback` como retorno para o `client_id` do Codex (testado em 2026-12-07: o mesmo pedido com `https://slides.rainhadoppt.com.br/auth/callback` volta `400 invalid_request_error`). Por isso o login no subdomínio não é possível sem um `client_id` próprio cadastrado pela OpenAI.

Verificado em produção em 2026-12-07 (imagem `pt-br-20261207c`):

- Com o ChatGPT desconectado, a tela "Aguardando login…" mostra o passo a passo, mantém o botão Enviar desabilitado com o campo vazio e, ao colar uma URL sem `code=` (por exemplo a de login da OpenAI), exibe o erro "Essa URL não tem o parâmetro code=…" sem habilitar o envio.
- Login pelo túnel SSH: a conexão se completa sozinha (`oauth/token` e `codex/models` com 200, tela "Login no ChatGPT realizado").
- Não verificado nessa versão: o envio de uma URL válida colada no campo (o caminho `/exchange` por colagem não mudou, mas só foi exercitado em versões anteriores).

Cuidados:

- Desconectar (ícone de lixeira na tela de configurações) desconecta a instalação inteira: as gerações de todos os usuários ficam sem IA até um novo login. Isso também **limpa o modelo selecionado** ("Selecione um modelo"): depois de reconectar, escolha o modelo e clique em "Salvar configurações".
- Sem túnel, a primeira tentativa termina na página de erro de `localhost:1455` e o código da URL expira em poucos minutos; se demorar, clique em Cancelar, inicie o login de novo e cole a URL nova.
- A URL de retorno contém um código de login de uma conta real: cole-a só no campo da tela de configurações, nunca em chat, ticket ou log.
- Não dispare chamadas de teste em `localhost:1455/auth/callback` com `code` ou `state` inventados enquanto há um login em andamento: o servidor de callback aceita o código e estraga a tentativa.
- Um `401` em `chatgpt.com/backend-api/codex/models` indica token expirado ou revogado; refaça o login.
- Só um login fica ativo por vez; iniciar outro (`initiate`) substitui o servidor de callback anterior.

## Observabilidade, backups e jobs

- CI: `.github/workflows/test-all.yml` (ferramentas do repositório, FastAPI, Next.js), `codeql.yml` e `export-runtime-regressions.yml`; descrição em `.github/workflows/README.md`.
- Backup da VPS: script `/usr/local/sbin/presenton-backup.sh` (fora do repositório), agendado por cron, com cópias em `/var/backups/presenton` e envio ao R2; credenciais em `/etc/presenton-backup.r2.env` (root). Lacuna: o script e o agendamento não estão versionados aqui, e a observabilidade de produção não está documentada.

## Modelo por modo

- Para usar um modelo mais barato no modo padrão e outro no Modo Inteligente, defina o do provedor e o do Modo Inteligente, por exemplo `LLM=anthropic`, `ANTHROPIC_MODEL=claude-haiku-5-5` e `SMART_LLM_MODEL=claude-sonnet-5-5`. Ambos precisam existir no mesmo provedor e a chave da Anthropic precisa estar vinculada a um workspace.
- Em homologação local, ponha as variáveis em `.env.local`; o `docker-compose.yml` as repassa. Aplicado em produção em 2026-12-08 (imagem `pt-br-20261208i`, commit `9587a2be`): backup `presenton-202612081955.tgz` (286 MB, também no R2) e cópias `/opt/presenton/.env.bak-202612081956` e `docker-compose.yml.bak-202612081956`; o `.env` da VPS ganhou `LLM=anthropic`, `ANTHROPIC_API_KEY` (chave de produção vinculada a um workspace), `ANTHROPIC_MODEL=claude-haiku-5-5` e `SMART_LLM_MODEL=claude-sonnet-5-5`, e o compose da VPS (cópia fora do git) recebeu a linha `- SMART_LLM_MODEL=${SMART_LLM_MODEL:-}`, sem a qual a variável não chega ao app. Verificação: contêiner `healthy`, site com 200, `get_llm_provider()` e `get_model()` resolvendo Anthropic e Haiku, sem arquivo de configuração salva que sobrescreva o `.env`, e uma geração inteligente real que usou só o Sonnet. **Troca de chave (2026-12-08):** a chave de produção da Anthropic passou a ser `presentor-producao-vps` (sem expiração, espaço de trabalho padrão), no lugar da `presentor-comparativo`, que expirava em 2027-01-07 e agora está **desativada** (reativável no console); só a linha `ANTHROPIC_API_KEY` do `.env` da VPS mudou, com backup `.env.bak-202612082042` (apagado depois, ver abaixo), o contêiner foi recriado e uma chamada mínima da VPS devolveu 200 antes e depois de desativar a antiga. Uma chave `presentor-producao`, criada e nunca usada (o valor não foi copiado), também foi **desativada** no console (reativável); a única chave ativa é a `presentor-producao-vps`. **Rollback:** `PRESENTON_IMAGE` de volta para `pt-br-20261208h`, voltar `LLM=codex` e o login do ChatGPT no `.env` da VPS (os `.env.bak-*` foram todos apagados em 2026-12-08, a pedido; o único `.env` anterior restante está dentro do backup `presenton-202612081955.tgz`, em `/var/backups/presenton` e no R2) e `docker compose up -d --no-build --pull never --force-recreate presenton`. Em produção, `deploy/hostinger/docker-compose.yml` repassa a variável e `env.example` a traz comentada; para valer, defina-a em `deploy/hostinger/.env` e recrie o contêiner do app.

## Comparativo de modelos

- Roda a geração do Modo Inteligente com os mesmos temas para cada candidato e grava tempo, tokens, custo, tentativas extras e variedade de layouts: `docker exec -e ANTHROPIC_API_KEY -e OPENAI_API_KEY presentor-development-1 sh -c 'cd /app/servers/fastapi && python scripts/benchmark_models.py scripts/benchmark_candidates.json --decks 5 --slides 8 --out /tmp/bench'`.
- As chaves vêm do ambiente do comando, nunca do arquivo de candidatos. Preencha `price` (`input_per_mtok`, `output_per_mtok`, em US$) por candidato; sem preço o custo sai `n/d`.
- Cada execução consome a API do provedor (custo real, poucos dólares com 5 decks por modelo). Use chaves de teste ou de um projeto separado e não coloque chave em documento ou log.
