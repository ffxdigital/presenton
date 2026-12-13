import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

let mod;
let temporaryDirectory;
const noWait = async () => {};
const res = (status) => ({ ok: status >= 200 && status < 300, status });

test.before(async () => {
  temporaryDirectory = await mkdtemp(path.join(tmpdir(), "presenton-auth-retry-"));
  const outfile = path.join(temporaryDirectory, "bundle.mjs");
  await build({ entryPoints: [path.resolve("components/Auth/authStatusRetry.ts")], outfile, bundle: true, platform: "node", format: "esm", logLevel: "silent" });
  mod = await import(pathToFileURL(outfile).href);
});

test.after(async () => {
  await rm(temporaryDirectory, { recursive: true, force: true });
});

test("retries while the backend is starting, then succeeds", async () => {
  const replies = [() => { throw new Error("ECONNREFUSED"); }, () => res(502), () => res(200)];
  let calls = 0;
  const response = await mod.fetchWithStartupRetry(async () => replies[calls++](), [1, 1, 1], noWait);
  assert.equal(response.status, 200);
  assert.equal(calls, 3);
});

test("does not retry client errors and gives up after the last delay", async () => {
  let calls = 0;
  assert.equal((await mod.fetchWithStartupRetry(async () => { calls++; return res(401); }, [1, 1], noWait)).status, 401);
  assert.equal(calls, 1);
  calls = 0;
  assert.equal((await mod.fetchWithStartupRetry(async () => { calls++; return res(503); }, [1, 1], noWait)).status, 503);
  assert.equal(calls, 3);
  await assert.rejects(mod.fetchWithStartupRetry(async () => { throw new Error("down"); }, [1], noWait), /down/);
});

test("AuthGate uses the retry for the login status", async () => {
  const gate = await readFile("components/Auth/AuthGate.tsx", "utf8");
  assert.match(gate, /fetchWithStartupRetry\(\(\) =>\s*fetch\(getApiUrl\("\/api\/v1\/auth\/status"\)/);
});
