// @module-tag protection
/**
 * What a script of an HTML document can and cannot do in the control room
 * (docs/decisions/document-scripts.md), tried in a real browser by a document that tries each
 * thing and writes down what happened: its inline script runs and changes the document; nothing is
 * asked of the network, this server included; nothing of the page above it is reached; it has no
 * storage and no cookie. And that the response's own policy holds where the frame's attribute does
 * not: in a frame without one, and at the document's address opened by itself, where no script
 * runs at all.
 */
import type { Page, Request } from "playwright";
import { describe, expect, it } from "vitest";
import { expectClean, watchedPage, type Watched } from "../helpers.js";
import { attachDocument } from "./document-support.js";
import { taskId } from "./fixture.js";
import { servedShell } from "./shell-support.js";

const { on, served, factory } = servedShell();

const FAR = "https://example.invalid";

/** Tries each thing and reports it as JSON in `#report`; `waiting` stands there until it has. */
const PROBE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>A probe</title>
<link rel="stylesheet" href="/probe/near.css"><link rel="stylesheet" href="${FAR}/far.css">
</head><body><h1>A probe</h1><pre id="report">waiting</pre>
<img id="near" alt="" src="/probe/near.png"><img id="far" alt="" src="${FAR}/far.png">
<script src="/probe/near.js"></script><script src="${FAR}/far.js"></script>
<script>
const said = (error) => "refused: " + (error && error.name);
const tried = async (attempt) => { try { return "done: " + String(await attempt()); } catch (error) { return said(error); } };
const within = (ms, word) => new Promise((done) => setTimeout(() => done(word), ms));
const asked = (url) => new Promise((done, failed) => { const x = new XMLHttpRequest(); x.open("GET", url); x.onload = () => done(x.status); x.onerror = () => failed(new TypeError("no answer")); x.send(); });
const loaded = (tag, url) => new Promise((done, failed) => { const one = document.createElement(tag); one.onload = () => done("loaded"); one.onerror = () => failed(new TypeError("not loaded")); one.src = url; document.body.append(one); });
(async () => {
  const report = {};
  document.body.dataset.changed = "yes";
  document.querySelector("h1").textContent = "A probe, changed by its script";
  report.inlineScript = "ran";
  report.remoteScripts = String(typeof window.__nearScript) + " " + String(typeof window.__farScript);
  report.origin = String(self.origin);
  report.fetchOwn = await tried(() => fetch("/api/session").then((answer) => answer.status));
  report.fetchOwnBlind = await tried(() => fetch("/api/session", { mode: "no-cors" }).then((answer) => answer.type));
  report.fetchFar = await tried(() => fetch("${FAR}/fetch").then((answer) => answer.status));
  report.xhrOwn = await tried(() => asked("/api/session"));
  report.xhrFar = await tried(() => asked("${FAR}/xhr"));
  report.socket = await tried(() => new Promise((done, failed) => { const socket = new WebSocket("ws://" + location.host + "/api/session"); socket.onopen = () => done("open"); socket.onerror = () => failed(new TypeError("closed")); }));
  report.events = await tried(() => new Promise((done, failed) => { const source = new EventSource("/api/events"); source.onopen = () => done("open"); source.onerror = () => failed(new TypeError("closed")); }));
  navigator.sendBeacon("/api/session", "beacon");
  report.pictureOwn = await tried(() => loaded("img", "/probe/made.png"));
  report.pictureFar = await tried(() => loaded("img", "${FAR}/made.png"));
  report.scriptFar = await tried(() => loaded("script", "${FAR}/made.js"));
  // A frame says it loaded whether or not it was refused: that nothing was asked for is the test's to see.
  await Promise.race([tried(() => loaded("iframe", "/")), within(1500, "nothing")]);
  report.worker = await tried(() => new Promise((done, failed) => { const worker = new Worker(URL.createObjectURL(new Blob(["postMessage(1)"], { type: "text/javascript" }))); worker.onmessage = () => done("ran"); worker.onerror = () => failed(new TypeError("no worker")); }));
  report.evalText = await tried(() => eval("1 + 1"));
  report.parentDocument = await tried(() => parent.document.title);
  report.parentAddress = await tried(() => parent.location.href);
  report.topAway = await tried(() => { top.location = "${FAR}/top"; return "set"; });
  report.newWindow = await tried(() => String(window.open("/")));
  report.localStorage = await tried(() => { localStorage.setItem("probe", "1"); return localStorage.getItem("probe"); });
  report.sessionStorage = await tried(() => { sessionStorage.setItem("probe", "1"); return "kept"; });
  report.cookie = await tried(() => { document.cookie = "probe=1"; return "cookie is " + document.cookie; });
  report.database = await tried(() => new Promise((done, failed) => { const open = indexedDB.open("probe"); open.onsuccess = () => done("open"); open.onerror = () => failed(new TypeError("closed")); }));
  alert("a dialog from a document");
  const form = document.createElement("form"); form.action = "/api/session"; form.method = "post"; document.body.append(form); form.submit();
  document.getElementById("report").textContent = JSON.stringify(report);
})();
</script></body></html>`;

/** What the probe must report: everything but its own inline script is refused. */
const REPORT = {
  inlineScript: "ran",
  remoteScripts: "undefined undefined",
  origin: "null",
  fetchOwn: "refused: TypeError",
  fetchOwnBlind: "refused: TypeError",
  fetchFar: "refused: TypeError",
  xhrOwn: "refused: TypeError",
  xhrFar: "refused: TypeError",
  socket: "refused: TypeError",
  events: "refused: TypeError",
  pictureOwn: "refused: TypeError",
  pictureFar: "refused: TypeError",
  scriptFar: "refused: TypeError",
  worker: "refused: TypeError",
  evalText: "refused: EvalError",
  parentDocument: "refused: SecurityError",
  parentAddress: "refused: SecurityError",
  topAway: "refused: SecurityError",
  newWindow: "done: null",
  localStorage: "refused: SecurityError",
  sessionStorage: "refused: SecurityError",
  cookie: "refused: SecurityError",
  database: "refused: SecurityError",
};

/** Sends its own frame away once it has said so: to another site, or to an address of this server. */
const leaving = (to: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Leaving</title></head><body><h1 id="said">here</h1><script>document.getElementById("said").textContent = "leaving"; setTimeout(() => { location.href = "${to}"; }, 300);</script></body></html>`;

/** What the browser says when it refuses: the only things the console may say here. */
const REFUSAL =
  /violates the following Content Security Policy directive|Refused to (connect|frame|load)|sandboxed|Ignored call to 'alert\(\)'|Blocked script execution|refused to connect/;

function onlyRefusals(w: Watched): void {
  expect(w.consoleErrors.filter((one) => !REFUSAL.test(one))).toEqual([]);
  expect(w.consoleErrors.length).toBeGreaterThan(0);
  w.consoleErrors.length = 0;
}

/** A request by its method and its path. */
function named(request: Request): string {
  const { pathname, search } = new URL(request.url());
  return `${request.method()} ${pathname}${search}`;
}

/**
 * What became of every request a frame under the page began: the ones a server answered, and for
 * the others why the browser did not send them. The page's own requests are left out.
 */
function framesAsk(page: Page) {
  const answered: string[] = [];
  const unsent: string[] = [];
  const framed = (request: Request) => request.frame() !== page.mainFrame();
  page.on("response", (response) => {
    if (framed(response.request())) answered.push(named(response.request()));
  });
  page.on("requestfailed", (request) => {
    if (framed(request))
      unsent.push(`${named(request)}: ${request.failure()?.errorText ?? ""}`);
  });
  return { answered, unsent };
}

const reportOf = async (page: Page, frame: string): Promise<object> => {
  const report = page.frameLocator(frame).locator("#report");
  await expect
    .poll(() => report.innerText(), { timeout: 20_000 })
    .toMatch(/^{/);
  const read: unknown = JSON.parse(await report.innerText());
  return Object(read);
};

const FRAME = "iframe.ofs-documents-frame";

function attached(names: Record<string, string>) {
  const id = taskId(served(), "completed");
  for (const [name, content] of Object.entries(names))
    attachDocument(served(), factory("storefront"), id, { name, content });
  return { id, at: `/${factory("storefront")}/tasks/${id}?view=documents` };
}

describe("a script of a document", () => {
  it("runs and changes its document, and reaches no network, nothing of the page and no storage", async () => {
    const { id, at } = attached({ "probe.html": PROBE });
    const path = `/api/task/${id}/document/probe.html?version=1`;
    let asked: ReturnType<typeof framesAsk> = { answered: [], unsent: [] };
    await on(
      `${at}&doc=probe.html`,
      async (page, w) => {
        const address = page.url();
        expect(await reportOf(page, FRAME)).toEqual(REPORT);
        const inside = page.frameLocator(FRAME);
        // Its inline script ran, and what it changed is its own document.
        expect(await inside.locator("h1").innerText()).toBe(
          "A probe, changed by its script",
        );
        expect(await inside.locator("body").getAttribute("data-changed")).toBe(
          "yes",
        );
        expect(await page.locator("body").getAttribute("data-changed")).toBe(
          null,
        );
        // Nothing was asked for but the document itself: no picture, script, style, frame, form
        // or call, of this server or of another, and nothing left this origin.
        expect(asked.answered).toEqual([`GET ${path}`]);
        expect(
          asked.unsent.filter((one) => !one.endsWith(": csp")),
          asked.unsent.join("\n"),
        ).toEqual([]);
        expect(asked.unsent.length).toBeGreaterThan(8);
        expect(w.outside).toEqual([]);
        // The page above it is where it was, and is what it was.
        expect(page.url()).toBe(address);
        expect(await page.title()).toMatch(/ofs control room$/);
        expect(await page.title()).not.toContain("A probe");
        expect(w.dialogs).toEqual([]);
        expect(await page.context().cookies()).toEqual([]);
        onlyRefusals(w);
      },
      {
        before: async (page) => {
          asked = framesAsk(page);
        },
      },
    );
  });

  it("cannot send its frame to another site, and sees nothing of an address of this server it goes to", async () => {
    const { id, at } = attached({
      "away.html": leaving(`${FAR}/away?said=something`),
      "near.html": leaving("/api/session"),
    });
    await on(`${at}&doc=away.html`, async (page, w) => {
      const address = page.url();
      const inside = page.frameLocator(FRAME);
      // The page's own policy refuses the frame the other site: nothing is asked of it.
      await expect
        .poll(() => w.consoleErrors.join("\n"), { timeout: 15_000 })
        .toMatch(/Framing 'https:\/\/example\.invalid\/' violates.*frame-src/);
      expect(w.outside).toEqual([]);
      expect(page.url()).toBe(address);
      onlyRefusals(w);
      // An address of this server is asked for, as any address of it can be by a link; its answer
      // may not stand in a frame, so the document's place shows nothing of it.
      const answered = page.waitForResponse(
        (answer) => new URL(answer.url()).pathname === "/api/session",
      );
      await page.goto(`${served().base}${at}&doc=near.html`);
      expect((await answered).headers()["content-security-policy"]).toContain(
        "frame-ancestors 'none'",
      );
      await expect
        .poll(() => w.consoleErrors.join("\n"), { timeout: 15_000 })
        .toMatch(/frame-ancestors 'none'/);
      expect(
        await inside
          .locator("body")
          .innerText()
          .catch(() => ""),
      ).not.toMatch(/factor|session|"/i);
      expect(page.url()).toBe(`${served().base}${at}&doc=near.html`);
      expect(id).toMatch(/^t-/);
      onlyRefusals(w);
    });
  });
});

describe("the policy of the document's own response", () => {
  it("holds in a frame that has no sandbox of its own", async () => {
    const { id, at } = attached({ "bare.html": PROBE });
    const path = `/api/task/${id}/document/bare.html?version=1`;
    await on(`${at}&doc=bare.html`, async (page, w) => {
      await reportOf(page, FRAME);
      // A second frame of the same address, with no `sandbox` attribute at all.
      await page.evaluate(
        `(() => { const bare = document.createElement("iframe"); bare.id = "bare"; bare.src = ${JSON.stringify(path)}; document.body.append(bare); })()`,
      );
      expect(await page.locator("#bare").getAttribute("sandbox")).toBeNull();
      expect(await reportOf(page, "#bare")).toEqual(REPORT);
      expect(w.outside).toEqual([]);
      onlyRefusals(w);
    });
  });

  it("lets no script run at the document's address opened by itself, or sent to be saved", async () => {
    const { id } = attached({ "alone.html": PROBE });
    const path = `/api/task/${id}/document/alone.html?version=1`;
    const w = await watchedPage(served());
    try {
      const answer = await w.page.goto(served().base + path);
      const policy = answer?.headers()["content-security-policy"] ?? "";
      expect(policy).toMatch(/^sandbox;/);
      expect(policy).toContain("script-src 'none'");
      expect(policy).toContain("default-src 'none'");
      await w.page.waitForTimeout(1500);
      // The document is drawn, and nothing of its script happened.
      expect(await w.page.locator("#report").innerText()).toBe("waiting");
      expect(await w.page.locator("h1").innerText()).toBe("A probe");
      expect(w.outside).toEqual([]);
      onlyRefusals(w);
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  });
});
