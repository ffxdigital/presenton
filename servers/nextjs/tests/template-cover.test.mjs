import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";

import { build } from "esbuild";

const EDITOR_DIR =
  "app/(presentation-generator)/template-preview/components/editor";

let cover;
let utils;
let temporaryDirectory;

async function bundle(entry, name) {
  const outfile = path.join(temporaryDirectory, `${name}.mjs`);
  await build({
    entryPoints: [path.resolve(EDITOR_DIR, entry)],
    outfile,
    bundle: true,
    platform: "node",
    format: "esm",
    tsconfig: path.resolve("tsconfig.json"),
    logLevel: "silent",
  });
  return import(`${pathToFileURL(outfile).href}?cache=${Date.now()}`);
}

test.before(async () => {
  temporaryDirectory = await mkdtemp(path.join(tmpdir(), "presenton-template-cover-"));
  cover = await bundle("templateCover.ts", "template-cover");
  utils = await bundle("templatePreviewUtils.ts", "template-preview-utils");
});

test.after(async () => {
  if (temporaryDirectory) {
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
});

test("usar como capa captura, envia a imagem e grava só o thumbnail do template", async () => {
  const calls = [];
  const jpeg = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: "image/jpeg" });

  const thumbnail = await cover.applyTemplateCover({
    templateId: "tpl-1",
    now: () => 1700000000000,
    capture: async () => {
      calls.push("capture");
      return jpeg;
    },
    upload: async (file) => {
      calls.push(["upload", file.name, file.type, file.size]);
      return { id: "img-1", path: "/data/images/x.jpg", file_url: "/app_data/images/x.jpg" };
    },
    update: async (templateId, payload) => {
      calls.push(["update", templateId, payload]);
    },
  });

  assert.equal(thumbnail, "/app_data/images/x.jpg");
  assert.deepEqual(calls, [
    "capture",
    ["upload", "capa-template-1700000000000.jpg", "image/jpeg", 4],
    ["update", "tpl-1", { id: "tpl-1", thumbnail: "/app_data/images/x.jpg" }],
  ]);
});

test("captura vazia ou upload sem URL não chegam a alterar o template", async () => {
  let updated = false;
  const update = async () => {
    updated = true;
  };

  await assert.rejects(
    cover.applyTemplateCover({
      templateId: "tpl-1",
      capture: async () => new Blob([], { type: "image/jpeg" }),
      upload: async () => ({ file_url: "/app_data/images/x.jpg" }),
      update,
    }),
    /vazia/,
  );
  await assert.rejects(
    cover.applyTemplateCover({
      templateId: "tpl-1",
      capture: async () => new Blob([new Uint8Array([1])], { type: "image/jpeg" }),
      upload: async () => ({ path: "/data/images/x.jpg" }),
      update,
    }),
    /endereço da imagem/,
  );
  assert.equal(updated, false);
});

test("salvar o template não reenvia o thumbnail e não desfaz a capa escolhida", () => {
  const payload = utils.buildTemplateSavePayload({
    layouts: [{ id: "capa", components: [] }],
    name: "Meu template",
    targetTemplateId: "tpl-1",
    template: {
      id: "tpl-1",
      name: "Meu template",
      thumbnail: "/app_data/images/slide-1-do-pptx.png",
      layouts: { layouts: [{ id: "capa", components: [] }] },
    },
  });

  assert.equal(Object.hasOwn(payload, "thumbnail"), false);
  assert.equal(payload.id, "tpl-1");
  assert.equal(payload.name, "Meu template");
});
