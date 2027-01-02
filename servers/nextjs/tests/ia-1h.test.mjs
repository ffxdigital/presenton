import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { closingMessage, generationStage, handoffsUpTo, teamRoles } from "../lib/team.ts";

const read = (path) => readFile(path, "utf8");

test("IA-1H: são 4 agentes até o Revisor estar ligado, e 5 depois", () => {
  assert.deepEqual(teamRoles(false).map((r) => r.short), ["Atendimento", "Analista", "Redator", "Designer"]);
  assert.equal(teamRoles(true).at(-1).short, "Revisor");
  assert.deepEqual(handoffsUpTo("redator", true), [
    "Chamei o Analista de dados.",
    "Passando para o Redator.",
  ]);
});

test("IA-1H: o status usa só o andamento conhecido", () => {
  const base = { streaming: true, brandKit: true, total: 8 };
  assert.equal(generationStage({ ...base, received: 3 }).status, "Redator escrevendo o slide 4 de 8...");
  assert.equal(generationStage({ ...base, received: 8 }).status, "Designer aplicando o seu Kit...");
  assert.equal(generationStage({ ...base, total: 0, received: 1 }).status, "Redator escrevendo o slide 2...");
});

test("IA-1H: o fechamento aponta a diferença e só afirma o que foi conferido", () => {
  const full = closingMessage({
    slides: { requested: 8, delivered: 8, closing: false },
    files: ["relatorio.docx", "planilha.xlsx"],
    files_unavailable: false,
    numbers: { checked: 24, missing: [] },
    differences: [
      {
        item: "Arujá",
        values: [
          { file: "relatorio.docx", value: "84%" },
          { file: "planilha.xlsx", value: "82%" },
        ],
        used: "84%",
      },
    ],
    unsupported: [],
  }).join(" ");
  assert.match(full, /Conferi 24 números com os seus arquivos\./);
  assert.match(full, /1 diferença.*Arujá: 84% em relatorio\.docx e 82% em planilha\.xlsx\. Usei 84%\./);
  assert.doesNotMatch(full, /tudo batendo/);

  const noFiles = closingMessage({
    slides: { requested: 3, delivered: 3, closing: false },
    files: [],
    files_unavailable: false,
    numbers: null,
    differences: null,
    unsupported: [],
  }).join(" ");
  assert.doesNotMatch(noFiles, /Conferi|batendo/);
  assert.doesNotMatch(closingMessage(null).join(" "), /Conferi|slides/);
});

test("IA-1H: as telas mostram a equipe", async () => {
  const flow = await read("app/(presentation-generator)/upload/components/ConversationFlow.tsx");
  assert.match(flow, /<TeamBar/);
  assert.match(flow, /<RoleMessage role="atendimento"/);
  assert.match(await read("app/(presentation-generator)/outline/components/OutlinePage.tsx"), /<OutlineTeam/);
  assert.match(await read("app/(presentation-generator)/presentation/components/PresentationPage.tsx"), /<GenerationTeam/);
});

test("IA-1H: roteiro vazio não marca o Redator como concluído", async () => {
  assert.match(await read("components/team/OutlineTeam.tsx"), /ready \? 3 : 1/);
});

test("IA-1H: no celular os nomes da barra não encostam um no outro", async () => {
  assert.match(await read("components/team/TeamBar.tsx"), /max-w-full truncate text-\[10px\]/);
});
