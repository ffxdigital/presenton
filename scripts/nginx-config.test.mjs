import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const conf = fs.readFileSync(path.join(root, "nginx.conf"), "utf8")
  .split("\n")
  .map((line) => line.replace(/#.*$/, ""))
  .join("\n");

// Diretivas do bloco http, antes do primeiro server: valem para todo o tráfego.
const httpLevel = conf.slice(conf.indexOf("http {"), conf.indexOf("server {"));

function directive(block, name) {
  const match = block.match(new RegExp(`^\\s*${name}\\s+([^;]+);`, "m"));
  return match ? match[1].trim() : null;
}

function location(prefix) {
  const start = conf.search(new RegExp(`location\\s+${prefix.replace(/\//g, "\\/")}\\s*\\{`));
  assert.notEqual(start, -1, `location ${prefix} ausente`);
  return conf.slice(start, conf.indexOf("}", start));
}

test("gzip fica ligado no bloco http e comprime respostas vindas dos upstreams", () => {
  assert.equal(directive(httpLevel, "gzip"), "on");
  // Sem gzip_proxied any, o nginx não comprime respostas do FastAPI quando a
  // requisição chega por outro proxy (o nginx do host manda Via/X-Forwarded-*).
  assert.equal(directive(httpLevel, "gzip_proxied"), "any");
  assert.equal(directive(httpLevel, "gzip_vary"), "on");
  const minLength = Number(directive(httpLevel, "gzip_min_length"));
  assert.ok(minLength > 0 && minLength <= 1024, "respostas pequenas não valem a compressão");
});

test("gzip_types cobre JSON da API, SVG e fontes, que hoje saem sem compressão", () => {
  const types = (directive(httpLevel, "gzip_types") ?? "").split(/\s+/);
  for (const required of ["application/json", "image/svg+xml", "font/ttf", "font/otf", "text/css", "application/javascript"]) {
    assert.ok(types.includes(required), `gzip_types sem ${required}`);
  }
});

test("streaming de geração (SSE) nunca é comprimido, senão o nginx segura os eventos", () => {
  const types = (directive(httpLevel, "gzip_types") ?? "").split(/\s+/);
  assert.ok(!types.includes("text/event-stream"));
  assert.ok(!types.includes("*"));
});

test("MCP segue sem compressão, como no upstream", () => {
  for (const prefix of ["/mcp/", "/mcp"]) {
    assert.equal(directive(location(prefix), "gzip"), "off", `location ${prefix} sem gzip off`);
  }
});
