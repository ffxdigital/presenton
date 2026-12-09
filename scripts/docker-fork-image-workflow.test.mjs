import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

// A imagem de produção é construída no GitHub Actions e a VPS só faz pull,
// para o cache de build e as imagens intermediárias não ocuparem o disco da
// VPS (ver .claude/docs/RUNBOOK.md). Estes testes guardam o que a produção
// depende do workflow: os cortes de tamanho e uma tag imutável para rollback.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const workflow = fs.readFileSync(
  path.join(root, ".github/workflows/docker-fork-image.yml"),
  "utf8",
);

function step(name) {
  const start = workflow.indexOf(`- name: ${name}\n`);
  assert.notEqual(start, -1, `passo "${name}" ausente`);
  const next = workflow.indexOf("\n      - name: ", start + 1);
  return next === -1 ? workflow.slice(start) : workflow.slice(start, next);
}

function inputDefault(name) {
  const match = workflow.match(
    new RegExp(`^      ${name}:\\n(?:        .*\\n)*?        default: (\\S+)$`, "m"),
  );
  return match ? match[1] : null;
}

test("cortes de tamanho da produção são o padrão do disparo manual", () => {
  assert.equal(inputDefault("install_cjk_fonts"), "false");
  assert.equal(inputDefault("install_mem0_nlp"), "false");
});

test("os inputs chegam ao docker build como build-args", () => {
  const build = step("Build and push image");
  assert.match(build, /INSTALL_CJK_FONTS=\$\{\{ inputs\.install_cjk_fonts \}\}/);
  assert.match(build, /INSTALL_MEM0_NLP=\$\{\{ inputs\.install_mem0_nlp \}\}/);
  assert.match(build, /tags: \$\{\{ steps\.meta\.outputs\.tags \}\}/);
});

test("publica uma tag imutável com data e commit, além da tag móvel", () => {
  const meta = step("Prepare image name and tags");
  assert.match(meta, /RELEASE_TAG="pt-br-\$\(TZ=America\/Sao_Paulo date \+%Y%m%d\)-\$\{SHORT_SHA\}"/);
  assert.match(meta, /echo "\$\{IMAGE\}:\$\{RELEASE_TAG\}"/);
  assert.match(meta, /echo "\$\{IMAGE\}:sha-\$\{SHORT_SHA\}"/);
  assert.match(meta, /echo "\$\{IMAGE\}:pt-br"/);
  assert.match(meta, /echo "release_tag=\$\{RELEASE_TAG\}"/);
});

test("confere a tag imutável e informa o valor de PRESENTON_IMAGE", () => {
  assert.match(step("Verify image"), /imagetools inspect "\$\{IMAGE\}:\$\{RELEASE_TAG\}"/);
  assert.match(step("Summary"), /PRESENTON_IMAGE=\$\{IMAGE\}:\$\{RELEASE_TAG\}/);
});

test("cache de build fica no GitHub, não em disco de máquina própria", () => {
  const build = step("Build and push image");
  assert.match(build, /cache-from: type=gha/);
  assert.match(build, /cache-to: type=gha,mode=max/);
});

// Versões com runtime Node 24 (Node 20 foi descontinuado nos runners do
// GitHub), fixadas por SHA de commit para a execução não mudar sozinha.
const NODE24_ACTIONS = {
  "actions/checkout": ["3d3c42e5aac5ba805825da76410c181273ba90b1", "v7.0.1"],
  "docker/setup-buildx-action": ["f87e5991a6d7451dcb8d9637bfbc97413f497069", "v4.4.1"],
  "docker/login-action": ["8aa5831fb8d48d8f76594c7ddde61ae58019f550", "v4.8.0"],
  "docker/build-push-action": ["c3c9e263c25d99ce0380d002d59b67737d91b0dc", "v7.4.0"],
};

test("actions usam as versões com Node 24, fixadas por SHA", () => {
  const uses = [...workflow.matchAll(/^\s+uses: (\S+)@(\S+)(?: # (\S+))?$/gm)];
  assert.equal(uses.length, Object.keys(NODE24_ACTIONS).length, "action inesperada no workflow");
  for (const [, name, ref, comment] of uses) {
    assert.ok(NODE24_ACTIONS[name], `action sem versão Node 24 conhecida: ${name}`);
    const [sha, version] = NODE24_ACTIONS[name];
    assert.equal(ref, sha, `${name} deve estar fixada no SHA da ${version}`);
    assert.equal(comment, version, `${name} deve indicar a versão ${version}`);
  }
});
