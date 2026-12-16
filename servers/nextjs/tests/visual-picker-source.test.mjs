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
  // IA-1D, item 7: o seletor Inteligente/Padrão saiu junto com "Opções avançadas".
  assert.doesNotMatch(page, /Modo de apresentação/);
  assert.doesNotMatch(page, /BrandStylePicker/);
});

test("o kit aceita anexar a apresentação e o atalho ?importar= da tela /marca", async () => {
  const marca = await read("app/(presentation-generator)/(dashboard)/marca/page.tsx");
  assert.match(marca, /importFromPptx/);
  assert.match(marca, /get\("importar"\)/);
  const api = await read("app/(presentation-generator)/services/api/brand-kit.ts");
  assert.match(api, /\/import-pptx/);
});

test("o visual da apresentação fica alinhado ao briefing e com cartões enxutos", async () => {
  const page = await read(`${upload}/UploadPage.tsx`);
  // Parte IA-1: o visual agora é o passo 5 da conversa, na mesma coluna estreita do briefing.
  assert.doesNotMatch(page, /<PresentationVisualPicker/);
  const conversation = await read(`${upload}/ConversationFlow.tsx`);
  assert.match(conversation, /max-w-\[600px\]/);
  assert.match(conversation, /<StyleGrid/);
  assert.doesNotMatch(conversation, /<CompanyVisual/, "o kit abre direto em /marca, sem painel intermediário");
  const picker = await read(`${upload}/PresentationVisualPicker.tsx`);
  assert.match(picker, /grid grid-cols-2 gap-2\.5/);
  // a fonte deixa de ocupar uma linha do cartão e vira dica (title)
  assert.doesNotMatch(picker, /\{style\.heading_font\}\s*\{style\.body_font/);
  assert.match(picker, /title=\{`\$\{style\.heading_font\}/);
});
