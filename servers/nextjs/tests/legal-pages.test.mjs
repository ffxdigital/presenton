import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { build } from "esbuild";

const compiled = await build({
  stdin: { contents: 'export * from "./lib/legal";', resolveDir: process.cwd(), loader: "ts" },
  bundle: true, platform: "node", format: "esm", write: false, logLevel: "silent",
});
const legal = await import(
  `data:text/javascript;base64,${Buffer.from(compiled.outputFiles[0].text).toString("base64")}`
);

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("a versão dos textos legais é uma data e formata em dd/mm/aaaa", () => {
  assert.match(legal.LEGAL_VERSION, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(legal.formatLegalVersion("2026-12-21"), "21/12/2026");
});

test("termos e privacidade têm seções com id único e conteúdo", () => {
  for (const doc of [legal.TERMS, legal.PRIVACY]) {
    assert.ok(doc.intro.length > 50);
    const ids = doc.sections.map((section) => section.id);
    assert.equal(new Set(ids).size, ids.length, "ids de seção repetidos");
    for (const section of doc.sections) {
      assert.ok(section.title);
      assert.ok((section.paragraphs?.length ?? 0) + (section.items?.length ?? 0) > 0, section.id);
    }
  }
});

test("a política cita a LGPD, os direitos do titular, o contato e os operadores", () => {
  const text = JSON.stringify(legal.PRIVACY);
  assert.match(text, /LGPD/);
  assert.match(text, /art\. 18/);
  assert.match(text, /Stripe/);
  assert.match(text, /Anthropic/);
  assert.ok(text.includes(legal.LEGAL_CONTACT_EMAIL));
});

test("as páginas /termos e /privacidade existem e não passam pelo login", () => {
  assert.ok(existsSync(new URL("../app/termos/page.tsx", import.meta.url)));
  assert.ok(existsSync(new URL("../app/privacidade/page.tsx", import.meta.url)));
  for (const path of ["../app/termos/page.tsx", "../app/privacidade/page.tsx", "../components/Legal/LegalPage.tsx"]) {
    assert.doesNotMatch(read(path), /AuthGate/);
  }
});

test("o cadastro exige o aceite e o envia ao backend", () => {
  const source = read("../components/Auth/SignupCard.tsx");
  assert.match(source, /data-testid="signup-accept-terms"/);
  assert.match(source, /href="\/termos"/);
  assert.match(source, /href="\/privacidade"/);
  assert.match(source, /accept_terms: acceptTerms/);
  assert.match(source, /if \(!acceptTerms\)/);
});

test("as telas de login e cadastro trazem os links dos textos legais", () => {
  const source = read("../components/Auth/AuthLayout.tsx");
  assert.match(source, /data-testid="auth-legal-links"/);
  assert.match(source, /href="\/termos"/);
  assert.match(source, /href="\/privacidade"/);
});
