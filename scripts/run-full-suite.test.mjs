import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./run-full-suite.sh", import.meta.url));

// Pasta principal falsa e um `docker` falso: `inspect` devolve o que o container montaria em
// /app e `exec` só registra o comando e se o link das dependências existia naquele momento.
function setup(t) {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "presenton-suite-")));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const main = path.join(tmp, "main");
  const log = path.join(tmp, "docker.log");
  const bin = path.join(tmp, "bin");
  fs.mkdirSync(bin);
  fs.writeFileSync(
    path.join(bin, "docker"),
    `#!/bin/sh
case "$*" in
  *State.Running*) echo true ;;
  *Mounts*) echo "${main}" ;;
  *) [ -L "$FAKE_ROOT/servers/nextjs/node_modules" ] && echo LINK >> "${log}"; echo "$5" >> "${log}" ;;
esac
`,
    { mode: 0o755 },
  );
  const checkout = (root, lock = "{}") => {
    fs.mkdirSync(path.join(root, "scripts"), { recursive: true });
    fs.mkdirSync(path.join(root, "servers", "nextjs"), { recursive: true });
    fs.copyFileSync(script, path.join(root, "scripts", "run-full-suite.sh"));
    fs.writeFileSync(path.join(root, "servers", "nextjs", "package-lock.json"), lock);
    return root;
  };
  checkout(main);
  const run = (root) => {
    const result = spawnSync("bash", [path.join(root, "scripts", "run-full-suite.sh")], {
      encoding: "utf8",
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, FAKE_ROOT: root },
    });
    const calls = fs.existsSync(log) ? fs.readFileSync(log, "utf8") : "";
    return { ...result, calls };
  };
  return { tmp, main, checkout, run };
}

test("a pasta principal é testada em /app", (t) => {
  const s = setup(t);
  const result = s.run(s.main);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.calls, /^cd '\/app\/servers\/fastapi' && python -m pytest/m);
  assert.match(result.calls, /^cd '\/app' && npm test$/m);
  assert.doesNotMatch(result.calls, /LINK/);
});

// O `ln -s` do Git Bash não cria link para um destino que só existe dentro do container.
const symlinkSkip = process.platform === "win32" ? "link para caminho do container não existe no Windows" : false;

test("um worktree é testado no próprio caminho, com as dependências emprestadas só durante a suíte", { skip: symlinkSkip }, (t) => {
  const s = setup(t);
  const tree = s.checkout(path.join(s.main, ".claude", "worktrees", "x"));
  const result = s.run(tree);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.calls, /^cd '\/app\/\.claude\/worktrees\/x\/servers\/fastapi' && python -m pytest/m);
  assert.match(result.calls, /^cd '\/app\/\.claude\/worktrees\/x\/servers\/nextjs' && node --test$/m);
  assert.match(result.calls, /^cd '\/app\/\.claude\/worktrees\/x' && npm test$/m);
  assert.doesNotMatch(result.calls, /cd '\/app(\/servers\/\w+)?' &&/);
  assert.match(result.calls, /LINK/);
  assert.equal(fs.lstatSync(path.join(tree, "servers", "nextjs", "node_modules"), { throwIfNoEntry: false }), undefined);
});

test("uma cópia fora da pasta montada é recusada sem rodar nada", (t) => {
  const s = setup(t);
  const result = s.run(s.checkout(path.join(s.tmp, "fora")));
  assert.equal(result.status, 1);
  assert.match(result.stderr, /não enxerga/);
  assert.equal(result.calls, "");
});

test("um worktree com outras dependências no frontend é recusado", (t) => {
  const s = setup(t);
  const result = s.run(s.checkout(path.join(s.main, "wt"), '{"outra":1}'));
  assert.equal(result.status, 1);
  assert.match(result.stderr, /package-lock\.json/);
  assert.equal(result.calls, "");
});
