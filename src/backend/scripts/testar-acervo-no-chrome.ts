import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { access, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { Client } from "pg";
import { app } from "../src/app.js";
import { closeDatabase, initializeDatabase } from "../src/services/database.service.js";
import { collections, type Collection } from "./acervo-ilustrado.js";

const corpus = resolve("../../docs/acervo-ilustrado");

async function inBrowser(collection?: Collection) {
  function requireValue<T>(value: T, message: string): NonNullable<T> {
    if (!value) throw new Error(message);
    return value;
  }
  async function until<T>(read: () => T, message: string) {
    for (let attempt = 0; attempt < 300; attempt += 1) {
      const found = read();
      if (found) return found;
      const error = document.querySelector(".feedback.error, .bank-panel [role=alert]");
      if (error && getComputedStyle(error).display !== "none") throw new Error(error.textContent ?? message);
      await new Promise((done) => setTimeout(done, 50));
    }
    throw new Error(message);
  }
  const button = (label: string, root: ParentNode = document) =>
    [...root.querySelectorAll("button")].find((item) => item.textContent?.trim() === label && !item.disabled);
  const compact = (value?: string | null) => value?.replace(/\s+/g, " ").trim();
  function setInput(input: HTMLInputElement, value: string) {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }
  if (collection) {
    const mode = collection.layout === "empilhado" ? "Celular" : "PC";
    (await until(() => button(mode), "Modo de demonstração indisponível")).click();
    (await until(() => document.querySelector<HTMLButtonElement>(".submit-button:not(:disabled)"), "Nenhum PDF selecionado")).click();
    await until(() => document.querySelector(".document-name")?.textContent === collection.filename
      && document.querySelector(".review-summary")?.textContent?.startsWith("20 questão"), "Revisão não mostrou 20 questões");
    for (const question of collection.questions) {
      const article = await until(() => {
        const candidate = document.querySelector(".question-item");
        return candidate?.querySelector(".question-label")?.textContent === `Questão ${question.number}` ? candidate : null;
      }, `Questão ${question.number} indisponível`);
      if (compact(article.querySelector(".question-text")?.textContent) !== question.prompt)
        throw new Error(`Questão ${question.number}: enunciado diferente`);
      const alternatives = [...article.querySelectorAll(".question-alternatives li")].map((item) => compact(item.textContent));
      if (alternatives.join("|") !== question.choices.map((choice, i) => "ABCD"[i] + " " + choice).join("|"))
        throw new Error(`Questão ${question.number}: alternativas diferentes`);
      if (article.querySelector<HTMLSelectElement>(".question-inspector select")?.value !== question.answerKey)
        throw new Error(`Questão ${question.number}: gabarito diferente`);
      if (article.querySelector(".question-page")?.textContent !== `Página ${question.page}`)
        throw new Error(`Questão ${question.number}: página de origem diferente`);
      const source = requireValue(article.querySelector<HTMLDetailsElement>(".question-source"), "Editor visual ausente");
      source.open = true;
      const inputs = [...source.querySelectorAll<HTMLInputElement>(".source-crop-fields input")];
      setInput(requireValue(inputs[0], "Campo de página ausente"), String(question.page));
      for (const [i, key] of (["x", "y", "width", "height"] as const).entries())
        setInput(requireValue(inputs[i + 1], `Campo ${key} ausente`), String(question.region[key] * 100));
      requireValue(button("Aplicar recorte à questão", source), "Botão de recorte ausente").click();
      await until(() => {
        const img = source.querySelector("img");
        if (!img) return false;
        img.loading = "eager";
        return img.naturalWidth > 0 && new URL(img.src).searchParams.get("width") !== "1";
      }, `Questão ${question.number}: prévia do recorte indisponível`);
      setInput(requireValue(article.querySelector<HTMLInputElement>(".question-inspector input[maxlength='120']"), "Campo de revisão ausente"), "Revisão automatizada Mentary");
      requireValue(button("Aprovar", article), "Botão Aprovar ausente").click();
      await until(() => article.querySelector(".question-status")?.textContent === "Aprovada"
        && article.textContent?.includes("Publicada no banco de questões."), `Questão ${question.number}: publicação ausente`);
      if (question.number < collection.questions.length)
        requireValue(button("Próxima"), "Navegação para a questão seguinte ausente").click();
    }
    return collection.questions.length;
  }

  const bank = await until(() => document.querySelector(".bank-panel[aria-busy=false]"), "Banco não abriu");
  const records: Array<{ prompt: string; answer: string; image: string }> = [];
  for (let page = 1; ; page += 1) {
    const expected = `Página ${page} de`;
    await until(() => bank.getAttribute("aria-busy") === "false"
      && bank.querySelector(".bank-pagination span")?.textContent?.startsWith(expected), "Paginação do banco indisponível");
    for (const article of bank.querySelectorAll(".bank-question")) {
      for (const details of article.querySelectorAll("details")) details.open = true;
      const image = requireValue(article.querySelector<HTMLImageElement>("img.bank-visual"), "Imagem ausente no banco");
      image.loading = "eager";
      await until(() => image.naturalWidth > 0, "Imagem do banco não carregou");
      records.push({
        prompt: compact(article.querySelector(".question-text")?.textContent) ?? "",
        answer: [...article.querySelectorAll("details p")].find((item) => item.textContent?.startsWith("Gabarito:"))?.textContent?.slice(10) ?? "",
        image: image.alt,
      });
    }
    const next = button("Próxima página", bank);
    if (!next) break;
    next.click();
    await new Promise((done) => setTimeout(done, 100));
  }
  return records;
}

function devtools(ws: WebSocket) {
  let seq = 0;
  return async function call(method: string, params = {}) {
    const id = ++seq;
    return new Promise<any>((resolve, reject) => {
      const timer = setTimeout(() => {
        ws.removeEventListener("message", onMessage);
        reject(new Error(`Chrome não respondeu ao comando ${method}`));
      }, 180_000);
      function onMessage(event: MessageEvent) {
        const data = JSON.parse(String(event.data));
        if (data.id !== id) return;
        clearTimeout(timer);
        ws.removeEventListener("message", onMessage);
        if (data.error) reject(new Error(data.error.message));
        else resolve(data.result);
      }
      ws.addEventListener("message", onMessage);
      ws.send(JSON.stringify({ id, method, params }));
    });
  };
}

const enabled = process.env.DATABASE_URL;
assert.ok(enabled, "Configure DATABASE_URL para o teste isolado.");
await access("public/index.html");
const chrome = process.env.MENTARY_CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
await access(chrome);
const temp = await mkdtemp(join(tmpdir(), "mentary-acervo-chrome-"));
const admin = new Client({ connectionString: enabled });
const database = `mentary_test_${randomUUID().replaceAll("-", "")}`;
let created = false;
let browser: ReturnType<typeof spawn> | undefined;
let ws: WebSocket | undefined;
let server: ReturnType<typeof app.listen> | undefined;
try {
  await admin.connect();
  await admin.query(`CREATE DATABASE "${database}"`);
  created = true;
  const url = new URL(enabled);
  url.pathname = `/${database}`;
  process.env.DATABASE_URL = String(url);
  process.env.MENTARY_DOCUMENT_DIRECTORY = join(temp, "documents");
  process.env.MENTARY_UPLOAD_REGISTRY = join(temp, "manifest.json");
  process.env.MENTARY_REVIEW_DIRECTORY = join(temp, "reviews");
  await initializeDatabase();
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const pageUrl = `http://127.0.0.1:${address.port}`;
  const profile = join(temp, "profile");
  browser = spawn(chrome, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--window-size=1360,900", "about:blank"], {
    stdio: "ignore", windowsHide: true,
  });
  let port = "";
  for (let attempt = 0; !port && attempt < 100; attempt += 1) {
    port = await readFile(join(profile, "DevToolsActivePort"), "utf8").then((data) => data.split("\n")[0]!.trim(), () => "");
    if (!port) await delay(100);
  }
  assert.ok(port, "Chrome não iniciou.");
  const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((response) => response.json()) as Array<{type: string; webSocketDebuggerUrl: string}>;
  ws = new WebSocket(targets.find((target) => target.type === "page")!.webSocketDebuggerUrl);
  await new Promise<void>((ok, fail) => {
    ws!.addEventListener("open", () => ok(), { once: true });
    ws!.addEventListener("error", () => fail(new Error("Conexão com Chrome indisponível")), { once: true });
  });
  const call = devtools(ws);
  await call("Page.enable");
  await call("DOM.enable");
  async function navigate(suffix = "") {
    const loaded = new Promise<void>((ok) => {
      const handler = (event: MessageEvent) => {
        if (JSON.parse(String(event.data)).method !== "Page.loadEventFired") return;
        ws!.removeEventListener("message", handler);
        ok();
      };
      ws!.addEventListener("message", handler);
    });
    await call("Page.navigate", { url: pageUrl + suffix });
    await loaded;
  }
  async function run(collection?: Collection) {
    const response = await call("Runtime.evaluate", {
      expression: `(() => { const __name = (fn) => fn; return (${inBrowser.toString()})(${JSON.stringify(collection) ?? ""}); })()`,
      awaitPromise: true, returnByValue: true,
    });
    if (response.exceptionDetails) throw new Error(response.result.description ?? response.exceptionDetails.text);
    return response.result.value;
  }
  const results = [];
  for (const collection of collections) {
    if (results.length === 0) await navigate("/");
    else await navigate(`/?teste-acervo=${results.length}`);
    let nodeId: number | undefined;
    for (let attempt = 0; !nodeId && attempt < 100; attempt += 1) {
      const { root } = await call("DOM.getDocument");
      ({ nodeId } = await call("DOM.querySelector", { nodeId: root.nodeId, selector: "#document-file" }));
      if (!nodeId) await delay(50);
    }
    assert.ok(nodeId, "Campo de envio não encontrado.");
    await call("DOM.setFileInputFiles", { nodeId, files: [join(corpus, collection.filename)] });
    const approved = await run(collection);
    assert.equal(approved, collection.questions.length);
    results.push({ pdf: collection.filename, approved, mode: collection.layout === "empilhado" ? "celular" : "PC" });
    console.log(`${collection.filename}: ${approved} aprovadas pela interface`);
  }
  await navigate("/?bank=1");
  const bank = await run() as Array<{ prompt: string; answer: string; image: string }>;
  const expected = collections.flatMap(({ questions }) => questions.map((question) => ({
    prompt: question.prompt, answer: question.answerKey, image: `Elemento visual vinculado, página ${question.page}`,
  })));
  assert.deepEqual(bank.sort((a, b) => a.prompt.localeCompare(b.prompt)), expected.sort((a, b) => a.prompt.localeCompare(b.prompt)));
  await writeFile(resolve(corpus, "teste-de-interface.json"), JSON.stringify({ browser: "Chrome", total: bank.length, lists: results }, null, 2) + "\n");
  console.log(`Banco pela interface: ${bank.length} questões, gabaritos e imagens conferidos.`);
} finally {
  ws?.close();
  browser?.kill();
  if (server) {
    server.closeAllConnections();
    await new Promise<void>((ok) => server!.close(() => ok()));
  }
  try {
    await closeDatabase();
    if (created) await admin.query(`DROP DATABASE "${database}"`);
  } finally {
    await admin.end();
    const absoluteTemp = resolve(temp);
    assert.equal(dirname(absoluteTemp), resolve(tmpdir()));
    await rm(absoluteTemp, { recursive: true, force: true, maxRetries: 6, retryDelay: 350 });
  }
}
