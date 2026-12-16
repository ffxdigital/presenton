import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { build } from "esbuild";

const read = (file) => readFile(new URL(`../${file}`, import.meta.url), "utf8");
const upload = "app/(presentation-generator)/upload/components";

let dir;
let flow;

before(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "presenton-flow-"));
  const outfile = path.join(dir, "conversationFlow.mjs");
  await build({
    entryPoints: [path.resolve("utils/conversationFlow.ts")],
    outfile,
    bundle: true,
    format: "esm",
    platform: "node",
    alias: { "@": path.resolve(".") },
  });
  flow = await import(outfile);
});
after(async () => rm(dir, { recursive: true, force: true }));

test("slides: sem briefing nem anexo não há como calcular e volta 10", () => {
  assert.equal(flow.suggestSlideCount("", []), 10);
  assert.equal(flow.suggestSlideCount("pitch curto", []), 10);
});

test("slides: cresce com o briefing e com os anexos, dentro de 6 a 20", () => {
  const longBrief = Array(600).fill("palavra").join(" ");
  assert.equal(flow.suggestSlideCount(Array(300).fill("palavra").join(" "), []), 14);
  assert.equal(flow.suggestSlideCount("x ".repeat(20), [{ size: 150 * 1024 * 4 }]), 12);
  assert.equal(flow.suggestSlideCount("pitch com mais de quinze palavras ".repeat(4), []), 8);
  assert.equal(flow.suggestSlideCount(longBrief, [{ size: 50 * 1024 * 1024 }]), 20);
  assert.ok(flow.suggestSlideCount("uma frase com mais de quinze palavras " + "a ".repeat(15), []) >= 6);
});

test("índice só vem marcado quando passa de 10 slides", () => {
  assert.equal(flow.defaultIncludeIndex(10), false);
  assert.equal(flow.defaultIncludeIndex(11), true);
});

test("idioma: detecta pelo briefing e cai em português sem sinal claro", () => {
  assert.match(flow.detectLanguage("Resultados do trimestre para a diretoria, com metas e próximos passos"), /Portuguese/);
  assert.match(flow.detectLanguage("Our quarterly results for the board, with the goals and the next steps"), /English/);
  assert.match(flow.detectLanguage("oi"), /Portuguese/);
  assert.match(flow.detectLanguage(""), /Portuguese/);
});

test("tom: sugere pelo briefing e usa Profissional como padrão", () => {
  assert.equal(flow.suggestTone("pitch para investidores da minha startup"), "sales_pitch");
  assert.equal(flow.suggestTone("aula sobre fotossíntese para alunos"), "educational");
  assert.equal(flow.suggestTone("resultados do trimestre"), "professional");
});

test("tons da conversa: Profissional e Direto vêm primeiro e nenhum tom do app some", () => {
  const labels = flow.FLOW_TONE_OPTIONS.map((option) => option.label);
  assert.deepEqual(labels.slice(0, 2), ["Profissional", "Direto"]);
  const tones = flow.FLOW_TONE_OPTIONS.map((option) => option.tone).sort();
  assert.deepEqual(tones, ["casual", "default", "educational", "funny", "professional", "sales_pitch"]);
});

test("o passo do visual some quando o servidor não oferece o seletor", () => {
  assert.deepEqual(flow.stepsFor(true), ["content", "attachments", "size", "tone", "structure", "visual", "summary"]);
  assert.deepEqual(flow.stepsFor(false), ["content", "attachments", "size", "tone", "structure", "summary"]);
});

test("a conversa guardada no navegador é lida e lixo é ignorado", () => {
  const snapshot = { stepIndex: 3, prompt: "oi", slides: "8" };
  assert.deepEqual(flow.parseFlowSnapshot(JSON.stringify(snapshot)), snapshot);
  assert.equal(flow.parseFlowSnapshot("{quebrado"), null);
  assert.equal(flow.parseFlowSnapshot(null), null);
  assert.equal(flow.parseFlowSnapshot("42"), null);
});

test("a tela /upload é a conversa, com os textos finais da Ana e sem botões de exemplo", async () => {
  const conversation = await read(`${upload}/ConversationFlow.tsx`);
  const page = await read(`${upload}/UploadPage.tsx`);
  assert.match(page, /<ConversationFlow/);
  assert.doesNotMatch(page, /<PromptInput/);
  assert.doesNotMatch(page, /prompt-starter/);
  for (const text of [
    "Oi, eu sou a Ana Freire, da Rainha do PPT.",
    "Tem algum material que me ajude a criar o conteúdo?",
    "Pode ser",
    "Ajustar",
    "Que tom combina mais com essa apresentação?",
    "Quer um índice?",
    "Não tenho, seguir sem anexo",
    "Opções avançadas",
    "incluídos",
    "Agora o visual. Quer usar o da sua empresa ou escolher um pronto?",
    "Pronto. Confere se está tudo certo.",
    "Criar minha apresentação",
    "Estou criando. Leva alguns instantes.",
    "IA da Ana Freire",
    "Recomendado",
    "Sugerido, continuar",
  ]) {
    assert.ok(conversation.includes(text), `falta o texto: ${text}`);
  }
  assert.ok(flow.EMPTY_BRIEF_MESSAGE === "Preciso de pelo menos uma frase sobre o que você vai apresentar.");
  assert.doesNotMatch(conversation, /\btô\b/);
  assert.doesNotMatch(conversation, /sugestões/);
});

test("nenhum parâmetro de geração saiu: tudo continua indo para createPresentation", async () => {
  const page = await read(`${upload}/UploadPage.tsx`);
  for (const field of [
    "n_slides: parseLimitedSlideCount(config?.slides)",
    "language: selectedLanguage",
    "tone: config?.tone",
    "verbosity: config?.verbosity",
    "instructions: config?.instructions || null",
    "include_table_of_contents: !!config?.includeTableOfContents",
    "include_title_slide: true",
    "web_search: !!config?.webSearch",
    "brand_style_id: buildBrandStyleId(brandStyleId)",
    "use_brand_kit: visualEnabled ? visualRoute.useBrandKit : undefined",
    "file_paths: documentPaths",
  ]) {
    assert.ok(page.includes(field), `parâmetro removido: ${field}`);
  }
  // O que saiu da frente continua acessível em "Opções avançadas".
  assert.match(page, /<AdvanceSettings/);
  assert.match(page, /<TemplateReferencePicker/);
  assert.match(page, /<CommunityReferencePicker/);
  assert.match(page, /Modo de apresentação/);
});

test("a conversa guarda o estado no navegador e restaura ao recarregar", async () => {
  const conversation = await read(`${upload}/ConversationFlow.tsx`);
  assert.match(conversation, /localStorage\.setItem\(FLOW_STORAGE_KEY/);
  assert.match(conversation, /parseFlowSnapshot\(localStorage\.getItem\(FLOW_STORAGE_KEY\)/);
  assert.match(conversation, /indexedDB/);
});

test("não aparece preço em nenhum texto novo", async () => {
  const conversation = await read(`${upload}/ConversationFlow.tsx`);
  assert.doesNotMatch(conversation, /R\$|\bpreço|\bpreco|\/mês/i);
});


test("B1: uma pergunta por tela, com o briefing sozinho na tela 1 e os anexos na tela 2", async () => {
  const conversation = await read(`${upload}/ConversationFlow.tsx`);
  const content = conversation.slice(conversation.indexOf('case "content":'), conversation.indexOf('case "attachments":'));
  assert.doesNotMatch(content, /SupportingDoc/);
  assert.doesNotMatch(content, /Tem algum material/);
  const attachments = conversation.slice(conversation.indexOf('case "attachments":'), conversation.indexOf('case "size"'));
  assert.match(attachments, /Tem algum material que me ajude a criar o conteúdo\? Word, planilha, PDF/);
  assert.match(attachments, /<SupportingDoc/);
  assert.match(attachments, /Não tenho, seguir sem anexo/);
});

test("B2: nenhum atalho de excesso nas telas; as opções ficam só no resumo, em um link recolhido", async () => {
  const conversation = await read(`${upload}/ConversationFlow.tsx`);
  const page = await read(`${upload}/UploadPage.tsx`);
  for (const gone of ["Criar agora", "Mais ajustes", "Esconder mais ajustes", "Configurações avançadas"]) {
    assert.ok(!conversation.includes(gone), `ainda aparece: ${gone}`);
    assert.ok(!page.includes(`label="${gone}"`), `ainda aparece na página: ${gone}`);
  }
  const summary = conversation.slice(conversation.indexOf('case "summary":'));
  assert.ok(summary.includes("Opções avançadas") && summary.includes("{moreAdjustments}"));
  assert.equal(conversation.split("{moreAdjustments}").length - 1, 1);
});

test("B3: capa e encerramento sempre incluídos, índice é Sim ou Não", async () => {
  const conversation = await read(`${upload}/ConversationFlow.tsx`);
  const page = await read(`${upload}/UploadPage.tsx`);
  const advanced = await read(`${upload}/AdvanceSettings.tsx`);
  assert.doesNotMatch(conversation, /flow-title-slide|aria-label="Capa"/);
  assert.match(conversation, /Quer um índice\?/);
  assert.match(conversation, /data-testid=\{value \? "flow-toc-yes" : "flow-toc-no"\}/);
  assert.doesNotMatch(page, /include_title_slide: !!/);
  assert.equal(page.split("include_title_slide: true").length - 1, 3);
  assert.doesNotMatch(advanced, /Slide de título/);
  assert.match(advanced, /onConfigChange\('includeTitleSlide', true\)/);
});

test("B4: /upload usa a moldura do painel, sem logo no cabeçalho e sem rodapé", async () => {
  const header = await read(`${upload}/GenerateHeader.tsx`);
  const page = await read("app/(presentation-generator)/upload/page.tsx");
  // O logo continua no cabeçalho de quem não tem barra lateral; o /upload o desliga.
  assert.match(header, /\{showLogo \? <Link href="\/upload"[^>]*><Image src="\/logo-with-bg.png"/);
  assert.doesNotMatch(header, /rainhadoppt\.com\.br/);
  assert.match(page, /<GenerateHeader showLogo=\{false\} \/>/);
  assert.match(page, /<SidebarSwitch[\s\S]*<GenerateHeader/);
  assert.match(page, /data-testid="upload-panel"[\s\S]*Transforme ideias em[\s\S]*<UploadPage/);
  assert.doesNotMatch(page, /<footer/);
  // Medidas do print da Ana (tela a 125%): painel de 688 px na cor do fundo do app, título de 36 px, centralizado na altura.
  assert.match(page, /max-w-\[688px\][^"]*bg-\[#FBFCFD\]/);
  assert.match(page, /sm:text-\[36px\]/);
  assert.match(page, /<main className="[^"]*justify-center/);
});

test("B5: sem foto lateral; o avatar recortado da Ana segue no balão", async () => {
  const conversation = await read(`${upload}/ConversationFlow.tsx`);
  assert.doesNotMatch(conversation, /ana-freire-notebook\.webp|data-testid="ana-photo"/);
  assert.match(conversation, /AVATAR_SRC = "\/ana-freire-avatar\.webp"/);
  const { stat } = await import("node:fs/promises");
  assert.ok((await stat(new URL("../public/ana-freire-avatar.webp", import.meta.url))).size > 0);
});

test("B6: Visual da minha empresa abre o Kit de marca direto e o retorno escolhe o visual", async () => {
  const conversation = await read(`${upload}/ConversationFlow.tsx`);
  assert.match(conversation, /COMPANY_VISUAL_URL = "\/marca\?retorno=upload"/);
  assert.match(conversation, /router\.push\(COMPANY_VISUAL_URL\)/);
  assert.doesNotMatch(conversation, /CompanyVisual|showCompany/);
  assert.match(conversation, /get\("visual"\) === "empresa"/);
  assert.match(conversation, /steps\.indexOf\("summary"\)/);
  assert.match(conversation, /Usar o visual da \$\{kit\.name\}/);
});

test("a conversa guardada usa a chave v2 (os índices da v1 não valem mais)", () => {
  assert.equal(flow.FLOW_STORAGE_KEY, "rainha-ia:conversa:v2");
});
