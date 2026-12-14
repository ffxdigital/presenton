import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { build } from "esbuild";

let dir;
let mod;

before(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "presenton-visual-"));
  const outfile = path.join(dir, "presentationVisual.mjs");
  await build({ entryPoints: [path.resolve("utils/presentationVisual.ts")], outfile, bundle: true, format: "esm", platform: "node" });
  mod = await import(outfile);
});
after(async () => rm(dir, { recursive: true, force: true }));

const base = { standardAvailable: true, smartAvailable: true, smartAllowedByPlan: true };

test("visual da empresa roda no Inteligente quando o plano permite", () => {
  assert.deepEqual(mod.resolveVisualRoute({ ...base, choice: { kind: "company" } }), {
    generationMode: "smart",
    useBrandKit: true,
  });
});

test("visual da empresa cai no Padrão (recoloração do kit) sem plano Inteligente", () => {
  const route = mod.resolveVisualRoute({ ...base, smartAllowedByPlan: false, choice: { kind: "company" } });
  assert.equal(route.generationMode, "standard");
  assert.equal(route.useBrandKit, true);
});

test("visual pronto roda no Padrão com o template de origem e sem o kit da conta", () => {
  const route = mod.resolveVisualRoute({
    ...base,
    choice: { kind: "style", styleId: "creme-coral" },
    styleTemplateId: "uuid-do-template",
  });
  assert.deepEqual(route, {
    generationMode: "standard",
    brandStyleId: "creme-coral",
    useBrandKit: false,
    templateId: "uuid-do-template",
  });
});

test("sem estilo escolhido: Padrão, sem identidade e sem template", () => {
  const route = mod.resolveVisualRoute({ ...base, choice: { kind: "style", styleId: null } });
  assert.deepEqual(route, { generationMode: "standard", useBrandKit: false });
});

test("servidor só com Inteligente: o estilo vai no Inteligente e sem template", () => {
  const route = mod.resolveVisualRoute({
    standardAvailable: false,
    smartAvailable: true,
    smartAllowedByPlan: false,
    choice: { kind: "style", styleId: "creme-coral" },
    styleTemplateId: "x",
  });
  assert.equal(route.generationMode, "smart");
  assert.equal(route.templateId, undefined);
  assert.equal(route.brandStyleId, "creme-coral");
});

test("visual da empresa sem kit salvo bloqueia a geração", () => {
  assert.match(mod.visualBlockReason({ kind: "company" }, false), /Cadastre/);
  assert.equal(mod.visualBlockReason({ kind: "company" }, true), undefined);
  assert.equal(mod.visualBlockReason({ kind: "style", styleId: null }, false), undefined);
});

test("com kit salvo o visual da empresa já vem marcado; sem kit, Padrão sem estilo", () => {
  assert.deepEqual(mod.defaultVisualChoice(true), { kind: "company" });
  assert.deepEqual(mod.defaultVisualChoice(false), { kind: "style", styleId: null });
});

test("plano: cobrança desligada, ilimitado ou recurso ausente não bloqueiam o Inteligente", () => {
  assert.equal(mod.smartAllowedByPlan(null), true);
  assert.equal(mod.smartAllowedByPlan({ enabled: false }), true);
  assert.equal(mod.smartAllowedByPlan({ enabled: true, unlimited: true, features: { smart_generation: false } }), true);
  assert.equal(mod.smartAllowedByPlan({ enabled: true, features: { smart_generation: false } }), false);
  assert.equal(mod.smartAllowedByPlan({ enabled: true, features: {} }), true);
});

test("o template do estilo entra no destino do roteiro", () => {
  assert.equal(mod.appendTemplateParam("/outline?id=1", "a b"), "/outline?id=1&template=a%20b");
  assert.equal(mod.appendTemplateParam("/outline?id=1"), "/outline?id=1");
});
