import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Garante que todos os botões do produto compartilham o mesmo visual.
// O estilo mora em components/ui/button.tsx; um <button> cru só é aceito nos
// arquivos listados em fixtures/raw-button-baseline.json (exceções
// documentadas: barras de ferramentas do editor de slides, cartões e tiles
// clicáveis, abas e chips de seleção, itens de menu, controles sobre o canvas).
// O baseline só pode diminuir: criar botão novo com estilo próprio falha aqui.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const baseline = JSON.parse(
  fs.readFileSync(path.join(root, "tests/fixtures/raw-button-baseline.json"), "utf8"),
);

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (["node_modules", ".next", ".next-build"].includes(entry.name)) continue;
      walk(full, out);
    } else if (/\.tsx$/.test(entry.name) && !/\.(cy|test)\.tsx$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

function rawButtonCounts() {
  const counts = {};
  for (const dir of ["app", "components"]) {
    for (const file of walk(path.join(root, dir))) {
      const rel = path.relative(root, file).split(path.sep).join("/");
      if (rel === "components/ui/button.tsx") continue;
      const n = (stripComments(fs.readFileSync(file, "utf8")).match(/<button\b/g) || []).length;
      if (n > 0) counts[rel] = n;
    }
  }
  return counts;
}

const buttonSource = fs.readFileSync(path.join(root, "components/ui/button.tsx"), "utf8");

test("o componente base define as variantes e os tamanhos do visual único", () => {
  for (const variant of ["default", "destructive", "outline", "secondary", "soft", "ghost", "link"]) {
    assert.match(buttonSource, new RegExp(`\\n\\s+"?${variant}"?:`), `variante ${variant}`);
  }
  for (const size of ["default", "sm", "lg", "icon", "icon-sm"]) {
    assert.match(buttonSource, new RegExp(`\\n\\s+"?${size}"?:`), `tamanho ${size}`);
  }
});

test("a base traz canto de 8px, foco visível e estado desabilitado para toda variante", () => {
  assert.match(buttonSource, /rounded-\[8px\]/);
  assert.doesNotMatch(buttonSource, /rounded-full/);
  assert.match(buttonSource, /focus-visible:ring-2/);
  assert.match(buttonSource, /disabled:opacity-50/);
  assert.match(buttonSource, /font-semibold/);
});

test("o botão aceita loading: spinner, bloqueio e aria-busy", () => {
  assert.match(buttonSource, /loading\?: boolean/);
  assert.match(buttonSource, /aria-busy=\{loading/);
  assert.match(buttonSource, /disabled=\{disabled \|\| loading\}/);
});

test("não surge <button> cru fora do baseline de exceções", () => {
  const current = rawButtonCounts();
  const offenders = [];
  for (const [file, n] of Object.entries(current)) {
    const allowed = baseline[file] ?? 0;
    if (n > allowed) offenders.push(`${file}: ${n} <button> crus (permitido ${allowed})`);
  }
  assert.deepEqual(
    offenders,
    [],
    "Use <Button> de @/components/ui/button (ou buttonVariants em <Link>) em vez de <button> cru.",
  );
});

test("o baseline não guarda entradas obsoletas (só pode diminuir)", () => {
  const current = rawButtonCounts();
  const stale = Object.entries(baseline)
    .filter(([file, n]) => (current[file] ?? 0) < n)
    .map(([file, n]) => `${file}: baseline ${n}, atual ${current[file] ?? 0}`);
  assert.deepEqual(stale, [], "Reduza o número em tests/fixtures/raw-button-baseline.json.");
});

test("telas de ação migradas não voltam a ter botão de CSS próprio", () => {
  const admin = fs.readFileSync(
    path.join(root, "app/(presentation-generator)/(dashboard)/admin/AdminPanel.tsx"),
    "utf8",
  );
  assert.doesNotMatch(admin, /styles\.(primaryButton|secondaryButton|dangerButton|iconButton)/);
  const auth = fs.readFileSync(path.join(root, "components/Auth/AuthLayout.tsx"), "utf8");
  assert.match(auth, /AUTH_PRIMARY_BUTTON_CLASS = buttonVariants\(/);
  assert.doesNotMatch(auth, /bg-\[#162D3A\]/);
});

test("<Button> não sobrescreve cor de fundo com valor fixo", () => {
  const offenders = [];
  for (const dir of ["app", "components"]) {
    for (const file of walk(path.join(root, dir))) {
      const source = stripComments(fs.readFileSync(file, "utf8"));
      for (const m of source.matchAll(/<Button\b[^>]*?className="([^"]*)"/g)) {
        if (/(?<![:\w-])bg-(\[#|sky-|blue-|red-|gray-|gradient)/.test(m[1]) && !/presentation-controls|absolute right-5 top-5/.test(m[1])) {
          offenders.push(`${path.relative(root, file)}: ${m[1]}`);
        }
      }
    }
  }
  assert.deepEqual(offenders, [], "Use as variantes (default, outline, secondary, soft, destructive).");
});
