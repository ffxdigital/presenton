import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const read = (file) => readFile(new URL(`../${file}`, import.meta.url), "utf8");
const upload = "app/(presentation-generator)/upload/components";

test("a tela de visual oferece as duas escolhas e os atalhos pedidos", async () => {
  const picker = await read(`${upload}/PresentationVisualPicker.tsx`);
  assert.match(picker, /Usar o visual da minha empresa/);
  assert.match(picker, /Você já tem uma apresentação da empresa\? Anexe aqui\./);
  assert.match(picker, /Prefere informar cores, logo e fontes\?/);
  assert.match(picker, /href="\/marca"/);
  assert.match(picker, /href="\/marca\?importar=site"/);
  assert.match(picker, /Ou escolha um visual pronto/);
  assert.match(picker, /importFromPptx/);
});

test("o upload usa o roteamento do visual e esconde o seletor Inteligente/Padrão", async () => {
  const page = await read(`${upload}/UploadPage.tsx`);
  assert.match(page, /resolveVisualRoute/);
  assert.match(page, /use_brand_kit: visualEnabled \? visualRoute\.useBrandKit : undefined/);
  assert.match(page, /appendTemplateParam\(/);
  assert.match(page, /\{!visualEnabled \? \(/);
  assert.doesNotMatch(page, /BrandStylePicker/);
});

test("o kit aceita anexar a apresentação e o atalho ?importar= da tela /marca", async () => {
  const marca = await read("app/(presentation-generator)/(dashboard)/marca/page.tsx");
  assert.match(marca, /importFromPptx/);
  assert.match(marca, /get\("importar"\)/);
  const api = await read("app/(presentation-generator)/services/api/brand-kit.ts");
  assert.match(api, /\/import-pptx/);
});
