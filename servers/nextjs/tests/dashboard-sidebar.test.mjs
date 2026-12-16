import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const dir = "app/(presentation-generator)/(dashboard)";
let state;
let temporaryDirectory;

test.before(async () => {
  temporaryDirectory = await mkdtemp(path.join(tmpdir(), "presenton-sidebar-"));
  const outfile = path.join(temporaryDirectory, "bundle.mjs");
  await build({ entryPoints: [path.resolve(`${dir}/utils/sidebarState.ts`)], outfile, bundle: true, platform: "node", format: "esm", logLevel: "silent" });
  state = await import(pathToFileURL(outfile).href);
});

test.after(async () => {
  await rm(temporaryDirectory, { recursive: true, force: true });
});

test("sidebar collapses by choice or on narrow screens", () => {
  assert.equal(state.readSidebarCollapsed("1"), true);
  assert.equal(state.readSidebarCollapsed("0"), false);
  assert.equal(state.readSidebarCollapsed(null), false);
  assert.equal(state.isSidebarCompact(false, 1440), false);
  assert.equal(state.isSidebarCompact(true, 1440), true);
  assert.equal(state.isSidebarCompact(false, 1023), true);
  assert.equal(state.isSidebarCompact(false, 1024), false);
});

test("active nav item matches the section and its subpages only", () => {
  assert.equal(state.isNavItemActive("/dashboard", "/dashboard"), true);
  assert.equal(state.isNavItemActive("/templates/abc", "/templates"), true);
  assert.equal(state.isNavItemActive("/templates-old", "/templates"), false);
  assert.equal(state.isNavItemActive(null, "/marca"), false);
  // Criar apresentação faz parte do Painel.
  assert.equal(state.isNavItemActive("/upload", "/dashboard"), true);
  assert.equal(state.isNavItemActive("/upload", "/marca"), false);
  assert.equal(state.isNavItemActive("/uploads", "/dashboard"), false);
});

test("the new-presentation button lives in the page header, not in the sidebar; labels and compact parts stay", async () => {
  const sidebar = await readFile(`${dir}/Components/DashboardSidebar.tsx`, "utf8");
  assert.doesNotMatch(sidebar, /Nova apresentação/);
  assert.doesNotMatch(sidebar, /href="\/upload"/);
  const page = await readFile(`${dir}/dashboard/components/DashboardPage.tsx`, "utf8");
  assert.match(page, /data-testid="dashboard-new-presentation"/);
  assert.match(page, /href="\/upload"[\s\S]*?Nova apresentação[\s\S]*?<\/header>/);
  assert.match(sidebar, /label: "Kit de marca"/);
  assert.match(sidebar, /aria-current=\{active \? "page" : undefined\}/);
  assert.doesNotMatch(sidebar, /text-\[11px\]/);
  assert.match(sidebar, /<CreditsBadge compact=\{compact\} \/>/);
  assert.match(sidebar, /<UserMenu compact=\{compact\} \/>/);
  const credits = await readFile(`${dir}/Components/CreditsBadge.tsx`, "utf8");
  assert.match(credits, /role="progressbar"/);
});

test("com a barra recolhida, os itens do menu mostram tooltip ao lado", async () => {
  const sidebar = await readFile(`${dir}/Components/DashboardSidebar.tsx`, "utf8");
  assert.match(sidebar, /<TooltipProvider/);
  assert.doesNotMatch(sidebar, /Templates padrão/);
  assert.match(sidebar, /label: "Templates",\s*title: "Templates",/);
  assert.match(sidebar, /<SidebarTooltip key=\{link\.href\} label=\{link\.title\} enabled=\{compact\}>/);
  assert.match(sidebar, /<SidebarTooltip label="Expandir menu" enabled>/);
  // sem o title nativo, que duplicaria o tooltip na barra recolhida
  assert.match(sidebar, /title=\{compact \? undefined : link\.title\}/);
  const tip = await readFile(`${dir}/Components/SidebarTooltip.tsx`, "utf8");
  assert.match(tip, /side="right"/);
  assert.match(tip, /if \(!enabled\) return children;/);
  const credits = await readFile(`${dir}/Components/CreditsBadge.tsx`, "utf8");
  assert.match(credits, /<SidebarTooltip label=\{`Créditos: \$\{balance\}/);
  const user = await readFile(`${dir}/Components/UserMenu.tsx`, "utf8");
  assert.match(user, /<Tooltip open=\{compact \? undefined : false\}>/);
  assert.match(user, /Conta e configurações\s*<\/TooltipContent>/);
});
