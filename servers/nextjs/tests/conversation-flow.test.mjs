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

test("IA-1F item 1: o número pedido no briefing vale exatamente", () => {
  for (const count of [6, 8, 10]) {
    assert.equal(flow.suggestSlideCount(`Crie uma apresentação de resultados com ${count} slides.`), count);
  }
  assert.equal(flow.suggestSlideCount("quero seis slides sobre o trimestre"), 6);
  assert.deepEqual(flow.requestedSlides("faça de 8 a 10 slides"), { count: 10, from: 8 });
  assert.match(flow.sizeQuestion("faça de 8 a 10 slides", "português"), /Você pediu de 8 a 10 slides: vou fazer 10/);
});

test("IA-1F item 1: sem pedido, não há número fixo", () => {
  assert.equal(flow.suggestSlideCount(""), null);
  assert.equal(flow.suggestSlideCount("Resultados do 3º trimestre de 2026 para a diretoria"), null);
  assert.match(flow.sizeQuestion("resultados", "português"), /vou decidir pelo tamanho do conteúdo/);
});

test("índice (IA-1C, D2): regra provisória, só vem marcado acima de 12 slides", () => {
  assert.equal(flow.defaultIncludeIndex(12), false);
  assert.equal(flow.defaultIncludeIndex(13), true);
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
  // "equipe" aparece em briefing sério; só palavras de festa e evento sugerem Divertido.
  assert.equal(flow.suggestTone("Resultados do trimestre para a diretoria, com metas e próximos passos da equipe comercial"), "professional");
  assert.equal(flow.suggestTone("confraternização de fim de ano"), "funny");
});

test("tons da conversa (IA-1C, B1): só quatro, bem diferentes, cada um com uma linha de descrição", () => {
  assert.deepEqual(flow.FLOW_TONE_OPTIONS.map((option) => option.label), ["Profissional", "Educacional", "Venda", "Divertido"]);
  assert.deepEqual(flow.FLOW_TONE_OPTIONS.map((option) => option.tone), ["professional", "educational", "sales_pitch", "funny"]);
  assert.deepEqual(flow.FLOW_TONE_OPTIONS.map((option) => option.description), [
    "Sério e confiável, para clientes, diretoria e reuniões.",
    "Explica passo a passo, para aulas, treinamentos e tutoriais.",
    "Persuasivo, destaca benefícios e chama para a ação, para propostas e pitch.",
    "Leve e bem-humorado, para eventos, redes sociais e equipes.",
  ]);
  // Padrão e Casual continuam existindo no app (Opções avançadas), só não aparecem na conversa.
  assert.equal(flow.toneLabel("default"), "Padrão");
  assert.equal(flow.toneLabel("casual"), "Casual");
});

test("tom sugerido: palavras do briefing primeiro, depois o tom de voz do Kit de marca, depois Profissional (C8)", async () => {
  const kit = await import("node:fs/promises");
  void kit;
  assert.equal(flow.suggestTone("resultados do trimestre", null), "professional");
  assert.equal(flow.suggestTone("resultados do trimestre", "Tom divertido. Leve e bem-humorado, para eventos, redes sociais e equipes."), "funny");
  assert.equal(flow.suggestTone("pitch para investidores", "Tom divertido. Leve e bem-humorado, para eventos, redes sociais e equipes."), "sales_pitch");
  assert.equal(flow.suggestTone("resultados do trimestre", "texto livre da empresa"), "professional");
  assert.equal(flow.toneFromBrandVoice("texto livre"), null);
});

test("a conversa tem seis telas: o índice saiu (IA-1C, A2)", () => {
  assert.deepEqual(flow.stepsFor(true), ["content", "attachments", "size", "tone", "visual", "summary"]);
  assert.deepEqual(flow.stepsFor(false), ["content", "attachments", "size", "tone", "summary"]);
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
    "Não tenho, seguir sem anexo",
    "Agora o visual. Quer usar o da sua empresa ou escolher um pronto?",
    "Pronto. Confere se está tudo certo.",
    "Criar minha apresentação",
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
  // IA-1D, item 7: sem "Opções avançadas"; esses valores vão sempre com o padrão do estado inicial.
  assert.match(page, /verbosity: VerbosityType\.Standard/);
  assert.match(page, /instructions: ""/);
  assert.match(page, /includeTableOfContents: false/);
  assert.doesNotMatch(page, /<AdvanceSettings|<CommunityReferencePicker|Modo de apresentação/);
  // O único que valia, "Meus templates como referência", vive na tela do Visual.
  assert.match(page, /<TemplateReferencePicker/);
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

test("B2: nenhum atalho de excesso nas telas e sem link de opções avançadas no resumo", async () => {
  const conversation = await read(`${upload}/ConversationFlow.tsx`);
  const page = await read(`${upload}/UploadPage.tsx`);
  for (const gone of ["Criar agora", "Mais ajustes", "Esconder mais ajustes", "Configurações avançadas"]) {
    assert.ok(!conversation.includes(gone), `ainda aparece: ${gone}`);
    assert.ok(!page.includes(`label="${gone}"`), `ainda aparece na página: ${gone}`);
  }
  const summary = conversation.slice(conversation.indexOf('case "summary":'));
  assert.ok(!summary.includes("Opções avançadas") && !conversation.includes("moreAdjustments"));
});

test("B3/A2: capa e encerramento sempre incluídos, sem perguntar nem mencionar, e o índice não é mais pergunta", async () => {
  const conversation = await read(`${upload}/ConversationFlow.tsx`);
  const page = await read(`${upload}/UploadPage.tsx`);
  const advanced = await read(`${upload}/AdvanceSettings.tsx`); // continua no app, só não aparece mais no /upload
  assert.doesNotMatch(conversation, /flow-title-slide|aria-label="Capa"/);
  assert.doesNotMatch(conversation, /Quer um índice|flow-toc-|Capa e encerramento|incluídos|"Índice"|case "structure"/);
  assert.doesNotMatch(page, /include_title_slide: !!/);
  assert.equal(page.split("include_title_slide: true").length - 1, 3);
  assert.doesNotMatch(advanced, /Slide de título/);
  assert.match(advanced, /onConfigChange\('includeTitleSlide', true\)/);
  // O resumo tem só as linhas CONTEÚDO, ANEXOS, SLIDES E IDIOMA, TOM e VISUAL.
  const summary = conversation.slice(conversation.indexOf('case "summary":'));
  for (const label of ["Conteúdo", "Anexos", "Slides e idioma", "Tom", "Visual"]) assert.ok(summary.includes(`label: "${label}"`), label);
  const rows = summary.slice(summary.indexOf("const rows"), summary.indexOf("const reason"));
  assert.equal((rows.match(/label: "/g) ?? []).length, 5);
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
  assert.match(page, /max-w-\[688px\][^"]*bg-white/);
  assert.doesNotMatch(page, /FBFCFD/, "o cartão de /upload não tem fundo cinza (IA-1E, item 2)");
  assert.match(page, /sm:text-\[36px\]/);
  assert.match(page, /<main className="[^"]*justify-center/);
});

test("A1: sem a foto grande ao lado do balão; só o avatar pequeno da Ana", async () => {
  const conversation = await read(`${upload}/ConversationFlow.tsx`);
  assert.doesNotMatch(conversation, /ana-freire-notebook|ana-photo|PHOTO_SRC/);
  assert.match(conversation, /\/ana-freire-avatar\.webp/);
  const { stat } = await import("node:fs/promises");
  assert.ok((await stat(new URL("../public/ana-freire-avatar.webp", import.meta.url))).size > 0);
  await assert.rejects(stat(new URL("../public/ana-freire-notebook.webp", import.meta.url)));
});

test("B1: o passo do tom mostra a descrição de uma linha abaixo de cada nome e mantém o Sugerido", async () => {
  const conversation = await read(`${upload}/ConversationFlow.tsx`);
  const tone = conversation.slice(conversation.indexOf('case "tone":'), conversation.indexOf('case "visual"'));
  assert.match(tone, /option\.description/);
  assert.match(tone, /Sugerido, continuar/);
  assert.match(tone, /flow-tone-suggested/);
  assert.match(tone, /suggestedTone === option\.tone/);
});

test("B3: uma só mensagem de espera e uma barra que nunca volta, do /upload até o editor", async () => {
  const page = await read(`${upload}/UploadPage.tsx`);
  const editor = await read("app/(presentation-generator)/presentation/components/PresentationPage.tsx");
  const bar = await read("components/ui/progress-bar.tsx");
  const overlay = await read("components/ui/overlay-loader.tsx");
  assert.equal(flow.CREATING_MESSAGE, "Estou criando a sua apresentação.");
  assert.equal(flow.CREATING_EXTRA, "Pode levar alguns minutos, dependendo da quantidade de slides.");
  for (const source of [page, editor]) {
    assert.doesNotMatch(source, /Iniciando apresentação Inteligente|Criando sua apresentação|Processando documentos|Preparando a geração da estrutura|Gerando a estrutura da apresentação/);
    assert.match(source, /progressKey=\{CREATING_PROGRESS_KEY\}/);
  }
  assert.ok(page.split("CREATING_LOADING").length > 3, "as etapas do /upload usam o mesmo estado de espera");
  assert.match(editor, /message: CREATING_MESSAGE/);
  assert.match(bar, /sessionStorage/);
  assert.match(overlay, /clearProgress\(progressKey\)/);
  // IA-1D, item 10: a frase aparece uma vez só, na janela com a barra; sem balão duplicado na conversa.
  const conversation = await read(`${upload}/ConversationFlow.tsx`);
  assert.doesNotMatch(conversation, /CREATING_MESSAGE|CREATING_EXTRA|ana-bubble-creating/);
});

test("B4: o Kit de marca aberto pela conversa esconde a barra lateral e mostra só Voltar para a conversa", async () => {
  const sidebar = await read("app/(presentation-generator)/(dashboard)/Components/SidebarSwitch.tsx");
  const marca = await read("app/(presentation-generator)/(dashboard)/marca/page.tsx");
  assert.match(sidebar, /isReturningToConversation\(pathname, window\.location\.search\)/);
  assert.match(sidebar, /if \(hidden\) return null/);
  assert.match(marca, /Voltar para a conversa/);
  assert.match(marca, /href="\/upload\?retomar=1"/);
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

test("a conversa guardada usa a chave v3 (os índices da v2 não valem mais, o passo do índice saiu)", () => {
  assert.equal(flow.FLOW_STORAGE_KEY, "rainha-ia:conversa:v3");
});

test("IA-1D item 1: /upload sempre começa do zero; só continua ao voltar do Kit de marca", async () => {
  const conversation = await read(`${upload}/ConversationFlow.tsx`);
  const marca = await read("app/(presentation-generator)/(dashboard)/marca/page.tsx");
  // Sem parâmetro (menu, link, endereço, recarregar): recomeça e apaga rascunho e anexos guardados.
  assert.equal(flow.shouldResumeConversation(new URLSearchParams("")), false);
  assert.equal(flow.shouldResumeConversation(new URLSearchParams("foo=1")), false);
  assert.equal(flow.shouldResumeConversation(new URLSearchParams("retomar=1")), true);
  assert.equal(flow.shouldResumeConversation(new URLSearchParams("visual=empresa")), true);
  assert.match(conversation, /if \(!resume\) await clearConversationState\(\)/);
  assert.match(conversation, /if \(!resume\) return null/);
  // Ao voltar, o parâmetro sai do endereço: recarregar depois recomeça.
  assert.match(conversation, /params\.delete\(RESUME_PARAM\)/);
  // Os dois caminhos de volta do Kit levam o parâmetro.
  assert.match(marca, /href="\/upload\?retomar=1"/);
  assert.match(marca, /router\.push\(fromConversation \? "\/upload\?visual=empresa" : "\/upload"\)/);
  // O Kit já salvo nunca é apagado por esse recomeço.
  assert.doesNotMatch(conversation, /BrandKitApi|brand-kit/);
});

test("IA-1D item 9: venda e produtos/serviços sugerem Venda; Divertido só com sinal explícito", () => {
  assert.equal(
    flow.suggestTone("Preciso apresentar meus serviços e produtos para um possível cliente"),
    "sales_pitch",
  );
  for (const text of ["proposta para o cliente", "orçamento do projeto", "vamos vender o plano anual"]) {
    assert.equal(flow.suggestTone(text), "sales_pitch", text);
  }
  for (const text of ["uma apresentação divertida para o time", "festa de fim de ano", "conteúdo descontraído para redes sociais", "brincadeira de integração"]) {
    assert.equal(flow.suggestTone(text), "funny", text);
  }
  // Sem sinal, Profissional; "equipe" e "amigos" sozinhos não bastam.
  for (const text of ["relatório mensal da equipe", "reunião com amigos da diretoria", "resultados do trimestre"]) {
    assert.equal(flow.suggestTone(text), "professional", text);
  }
});

test("IA-1D item 11: a barra lateral some no celular em /upload e /marca, sem mudar o computador", async () => {
  const sidebar = await read("app/(presentation-generator)/(dashboard)/Components/SidebarSwitch.tsx");
  assert.match(sidebar, /HIDE_ON_PHONE_PATHS = \["\/upload", "\/marca"\]/);
  assert.match(sidebar, /className="hidden sm:contents"/);
});
