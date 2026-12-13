import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";

// Os cards da biblioteca mostram o trecho "Indicado para" da descrição.
test("every built-in template has a Portuguese description with 'Indicado para'", async () => {
  const folders = await readdir("templates", { withFileTypes: true });
  for (const folder of folders.filter((entry) => entry.isDirectory())) {
    const template = JSON.parse(await readFile(`templates/${folder.name}/template.json`, "utf8"));
    assert.match(template.description ?? "", /Indicado para: \S/, `${folder.name} sem "Indicado para"`);
  }
});
