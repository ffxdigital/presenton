import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

// O script que gerou servers/nextjs/public/auth-cover.jpg fica versionado para
// a imagem poder ser refeita (outras cores, outro tamanho). Este teste roda o
// script e confere que a saída continua aceitável para o painel do login.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const script = path.join(root, "scripts/generate-auth-cover.py");

const hasPillow =
  spawnSync("python3", ["-c", "import PIL"], { stdio: "ignore" }).status === 0;

function jpegSize(buffer) {
  // Percorre os segmentos até o SOF (baseline ou progressivo) e lê altura e largura.
  let offset = 2;
  while (offset < buffer.length) {
    const marker = buffer[offset + 1];
    const length = buffer.readUInt16BE(offset + 2);
    if (marker === 0xc0 || marker === 0xc2) {
      return { height: buffer.readUInt16BE(offset + 5), width: buffer.readUInt16BE(offset + 7) };
    }
    offset += 2 + length;
  }
  return null;
}

test("o script gerador da imagem do login está versionado", () => {
  const source = fs.readFileSync(script, "utf8");
  assert.match(source, /servers\/nextjs\/public\/auth-cover\.jpg/);
  assert.match(source, /WIDTH, HEIGHT = 1600, 2000/);
});

test("o script gera um JPEG 1600x2000 abaixo de 300 KB", { skip: !hasPillow && "Pillow ausente" }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "auth-cover-"));
  const output = path.join(dir, "auth-cover.jpg");
  try {
    const run = spawnSync("python3", [script, output], { encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
    const image = fs.readFileSync(output);
    assert.deepEqual([...image.subarray(0, 3)], [0xff, 0xd8, 0xff]);
    assert.deepEqual(jpegSize(image), { width: 1600, height: 2000 });
    assert.ok(image.length < 300 * 1024, `${image.length} bytes`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
