import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

// Cortes de tamanho da imagem de produção. Os opcionais ficam ligados por
// padrão (comportamento do upstream) e são desligados no build da VPS com
// --build-arg (ver RUNBOOK).
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dockerfile = fs.readFileSync(path.join(root, "Dockerfile"), "utf8");

function stage(name) {
  const start = dockerfile.search(new RegExp(`^FROM .* AS ${name}\\s*$`, "m"));
  assert.notEqual(start, -1, `estágio ${name} ausente`);
  const next = dockerfile.slice(start + 1).search(/^FROM /m);
  return next === -1 ? dockerfile.slice(start) : dockerfile.slice(start, start + 1 + next);
}

function argDefault(block, name) {
  const match = block.match(new RegExp(`^ARG ${name}=(\\S+)`, "m"));
  return match ? match[1] : null;
}

const runtime = stage("runtime");
const fastapi = stage("fastapi-builder");

test("ChromeDriver não entra na imagem: nada no app o usa", () => {
  assert.doesNotMatch(runtime, /chromium-driver/);
});

test("Node vem só do binário da imagem oficial, sem npm nem script da NodeSource", () => {
  assert.doesNotMatch(runtime, /deb\.nodesource\.com/);
  assert.doesNotMatch(runtime, /install -y[^\n]*\bnodejs\b/);
  assert.match(runtime, /^COPY --from=node:22-[\w-]+ \/usr\/local\/bin\/node \/usr\/local\/bin\/node$/m);
});

test("fontes CJK são opção do build, ligadas por padrão", () => {
  assert.equal(argDefault(runtime, "INSTALL_CJK_FONTS"), "true");
  const fixedList = runtime.match(/packages="([^"]+)"/);
  assert.ok(fixedList, "lista fixa de pacotes ausente");
  assert.doesNotMatch(fixedList[1], /fonts-noto-cjk/, "CJK não pode ficar na lista fixa");
  assert.match(
    runtime,
    /if \[ "\$INSTALL_CJK_FONTS" = "true" \]; then packages="\$packages fonts-noto-cjk fonts-noto-cjk-extra"; fi/,
  );
});

test("fontes que não são Noto saem na mesma camada em que são instaladas", () => {
  const aptLayer = runtime.slice(runtime.indexOf("apt-get update"), runtime.indexOf("RUN mkdir -p /app/scripts"));
  assert.match(aptLayer, /find \/usr\/share\/fonts -type f ! -iname 'Noto\*' -delete/);
  assert.doesNotMatch(runtime, /^RUN find \/usr\/share\/fonts/m, "apagar em outra camada não reduz a imagem");
});

test("spaCy (só usado pela memória mem0) é opção do build, ligada por padrão", () => {
  assert.equal(argDefault(fastapi, "INSTALL_MEM0_NLP"), "true");
  const wheel = fastapi.indexOf("en_core_web_sm-3.8.0-py3-none-any.whl");
  assert.notEqual(wheel, -1);
  const guard = fastapi.lastIndexOf('if [ "$INSTALL_MEM0_NLP" = "true" ]', wheel);
  assert.ok(guard !== -1 && wheel - guard < 400, "o modelo do spaCy só entra com INSTALL_MEM0_NLP=true");
  for (const pkg of ["spacy", "thinc", "blis", "srsly", "weasel"]) {
    assert.match(fastapi, new RegExp(`uv pip uninstall[^\\n]*(\\\\\\n[^\\n]*)*\\b${pkg}\\b`), `${pkg} não é removido`);
  }
});
