import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

// O guard avalia o índice do git. O Dockerfile.dev instala git, mas um container criado antes
// disso (ou outro ambiente sem git) não tem o que avaliar: nesse caso os testes são pulados e
// aparecem como skipped em vez de falhar.
const hasGit = spawnSync("git", ["--version"]).status === 0;
const guard = (name, fn) => test(name, { skip: hasGit ? false : "git indisponível neste ambiente" }, fn);

const script = fileURLToPath(new URL("./check-docs-update.sh", import.meta.url));
const config = fileURLToPath(new URL("../.claude/docs-paths.txt", import.meta.url));

function repo(t, { withConfig = true } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "presenton-docs-guard-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", args, { cwd: root, stdio: "pipe" });
  git("init", "-q");
  git("config", "user.email", "t@example.com");
  git("config", "user.name", "t");
  if (withConfig) {
    fs.mkdirSync(path.join(root, ".claude"));
    fs.copyFileSync(config, path.join(root, ".claude", "docs-paths.txt"));
  }
  const stage = (...files) => {
    for (const file of files) {
      fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      fs.writeFileSync(path.join(root, file), `${file}\n`);
    }
    git("add", "-A");
  };
  const run = (message = "feat: x") => spawnSync("sh", [script, message], { cwd: root, encoding: "utf8" });
  return { root, git, stage, run };
}

guard("implementação sem documentação no mesmo commit é recusada e lista os arquivos", (t) => {
  const r = repo(t);
  r.stage("scripts/deploy.sh", "servers/fastapi/services/x.py");
  const result = r.run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /implementação sem documentação/);
  assert.match(result.stderr, /scripts\/deploy\.sh/);
  assert.match(result.stderr, /servers\/fastapi\/services\/x\.py/);
});

guard("implementação com Markdown ou docs/ no mesmo commit passa", (t) => {
  for (const doc of ["README.md", ".claude/docs/CURRENT_STATE.md", "docs/guia.txt"]) {
    const r = repo(t);
    r.stage("scripts/deploy.sh", doc);
    assert.equal(r.run().status, 0, doc);
  }
});

guard("[skip-docs] na mensagem libera o commit", (t) => {
  const r = repo(t);
  r.stage("scripts/deploy.sh");
  assert.equal(r.run("fix: ajuste [skip-docs]").status, 0);
});

guard("testes, documentação e arquivos fora da lista não disparam o guard", (t) => {
  const r = repo(t);
  r.stage("scripts/deploy.test.mjs", "servers/fastapi/tests/unit/test_x.py", "package.json", "notas.txt");
  assert.equal(r.run().status, 0);
});

guard("índice vazio passa", (t) => {
  const r = repo(t);
  assert.equal(r.run().status, 0);
});

guard("sem .claude/docs-paths.txt o guard recusa em vez de aprovar às cegas", (t) => {
  const r = repo(t, { withConfig: false });
  r.stage("scripts/deploy.sh");
  const result = r.run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /configuração ausente/);
});

guard("merge em andamento não é tratado como implementação", (t) => {
  const r = repo(t);
  r.stage("scripts/deploy.sh");
  fs.writeFileSync(path.join(r.root, ".git", "MERGE_HEAD"), "0".repeat(40));
  assert.equal(r.run().status, 0);
});

guard("o hook commit-msg repassa a mensagem do commit ao núcleo", (t) => {
  const r = repo(t);
  fs.mkdirSync(path.join(r.root, "scripts"), { recursive: true });
  fs.copyFileSync(script, path.join(r.root, "scripts", "check-docs-update.sh"));
  r.stage("scripts/deploy.sh");
  const hook = fileURLToPath(new URL("../.githooks/commit-msg", import.meta.url));
  const message = path.join(r.root, "msg");
  fs.writeFileSync(message, "fix: algo\n");
  assert.equal(spawnSync("sh", [hook, message], { cwd: r.root }).status, 1);
  fs.writeFileSync(message, "fix: algo [skip-docs]\n");
  assert.equal(spawnSync("sh", [hook, message], { cwd: r.root }).status, 0);
});
