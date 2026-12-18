import { chromium } from "@playwright/test";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { availableParallelism, cpus } from "node:os";
import { extname, resolve, sep } from "node:path";

const [dir, fixtureFile, reportFile, repetitions = "3"] = process.argv.slice(2);
if (!dir || !fixtureFile || !reportFile)
  throw Error("Usage: node scripts/benchmark-browser.mjs DIST DATA.json REPORT.json [repetitions]");

const frozen = await readFile(fixtureFile, "utf8");
const data = JSON.parse(frozen);
const dist = resolve(dir);
const buildSha256 = createHash("sha256").update(await readFile(resolve(dist, "index.html"))).digest("hex");
const mime = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json" };
const server = createServer(async (request, response) => {
  const url = new URL(request.url, "http://localhost");
  const path = resolve(dist, "." + url.pathname + (url.pathname.endsWith("/") ? "index.html" : ""));
  if (!path.startsWith(dist + sep)) return response.writeHead(403).end();
  try { response.writeHead(200, { "content-type": mime[extname(path)] ?? "application/octet-stream" }).end(await readFile(path)); }
  catch { response.destroy(); }
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
let browser;
try {
  browser = await chromium.launch();
  const measure = [];
  const standardScenarios = [
    { name: "comfort", targets: "105:3,102:1", counts: [1, 2, 4, 8], viewport: { width: 1920, height: 1080 } },
    { name: "combined", targets: "105:3,102:1,57:5,144:5", counts: [1, 2, 4, 8], viewport: { width: 1920, height: 1080 } },
    { name: "comfort-mobile-emulation", targets: "105:3,102:1", counts: [1, 2], mobile: true, viewport: { width: 390, height: 844 } },
  ];
  const kinds = ["head", "chest", "arms", "waist", "legs"];
  const bounded = structuredClone(data);
  bounded.armorByKind = Object.fromEntries(kinds.map((kind) =>
    [kind, bounded.armorByKind[kind].slice(0, kind === "head" ? 8 : 2)]));
  bounded.armorById = Object.fromEntries(Object.values(bounded.armorByKind).flat().map((p) => [p.id, p]));
  const set = Object.values(data.armorSetsById).find((s) => s.bonusRanks.length && s.groupBonusId);
  const bonus = Object.keys(set.bonusRanks[0].skills)[0];
  const group = Object.keys(set.groupBonusRanks[0]?.skills ?? {})[0];
  const synthetic = { id: 999999, name: "Synthetic dual-skill fixture", kind: "armor", slotReq: 1, skills: { 105: 1, 102: 1 } };
  const featureScenarios = [
    { name: "simple", targets: "105:3,102:1" },
    { name: "combined", targets: "105:3,102:1,57:5,144:5" },
    { name: "eight-targets", targets: "105:3,102:1,14:1,57:1,144:1,72:1,60:1,59:1" },
    { name: "weighted-breakpoints", targets: "105:3,102:1,57:5:optional,144:5:optional",
      settings: { du: JSON.stringify([{ skillId: 57, weight: 4, breakpoints: [0,1,1,3,2] }, { skillId: 144, weight: 2 }]) } },
    { name: "bonuses", targets: `105:1,${bonus}:1` + (group ? `,${group}:1` : ""),
      settings: { ws: String(set.id), wg: String(set.groupBonusId) } },
    { name: "large-owned-synthetic", targets: "105:3,102:1", settings: { cm: "owned" }, owned: true },
    { name: "scarce-typed", targets: "105:1,102:1", synthetic: true,
      settings: { od: "1", dc: JSON.stringify({ 999999: 1 }), wslots: "3,2,1" } },
    { name: "locks-overrides", targets: "105:3,102:1", settings: {
      locks: JSON.stringify(Object.fromEntries(kinds.map((kind) => [kind, bounded.armorByKind[kind][0].id]))),
      overrides: JSON.stringify({ [bounded.armorByKind.head[0].id]: { defense: 100, slots: [2], state: "custom" } }),
    } },
    { name: "impossible", targets: "105:3,57:5", empty: true, settings: { od: "1", dc: "{}" } },
    { name: "near-miss", targets: "105:3,57:5", empty: true, settings: { od: "1", dc: "{}", nmm: "8" } },
    { name: "diverse", targets: "105:3,102:1", settings: { dsMode: "diverse" } },
    { name: "repeated-edit-cancel", targets: "105:3,102:1", repeatCancel: true },
    { name: "ultrawide", targets: "105:3,102:1", viewport: { width: 3440, height: 1440 } },
    { name: "mobile-feature", targets: "105:3,102:1", mobile: true, counts: [1,2],
      viewport: { width: 390, height: 844 } },
  ].map((s) => ({ counts: [1,2,4,8], viewport: { width: 1920, height: 1080 }, ...s }));
  const scenarios = process.env.WILDS_BROWSER_FEATURES === "1" ? featureScenarios : standardScenarios;
  for (const scenario of scenarios.filter((s) => !process.env.WILDS_FEATURE_CASE || s.name === process.env.WILDS_FEATURE_CASE)) for (const requested of scenario.counts) {
    const caseData = process.env.WILDS_BROWSER_FEATURES === "1" ? structuredClone(bounded) : data;
    if (scenario.synthetic) {
      caseData.decorations.push(synthetic);
      caseData.decorationsById[synthetic.id] = synthetic;
    }
    if (scenario.empty) {
      for (const piece of Object.values(caseData.armorById)) piece.skills = {};
      caseData.charmRanks = []; caseData.charmRankById = {};
    }
    const context = await browser.newContext({ viewport: scenario.viewport, isMobile: !!scenario.mobile, hasTouch: !!scenario.mobile });
    await context.route("https://wilds.mhdb.io/**", (route) => route.fulfill({ json: { version: data.version } }));
    await context.addInitScript(({ data, requested, targets, settings, owned }) => {
      if (owned) localStorage.setItem("mh-wilds-optimizer:owned-charms:v1", JSON.stringify(
        Array.from({ length: 500 }, (_, i) => ({ id: "fixture-" + i, name: "Synthetic roll " + i,
          skills: data.charmRanks[i % data.charmRanks.length].skills, slots: [1,0,0] }))));
      localStorage.setItem("mh-wilds-optimizer:v3:locale:en", JSON.stringify({
        schemaVersion: 3, locale: data.locale, version: data.version, fetchedAt: data.fetchedAt, data,
      }));
      localStorage.setItem("mh-wilds-optimizer:settings:v3", JSON.stringify({
        loc: "en", cm: "off", ds: targets, t: String(requested), r: "25", ...settings,
      }));
      window.benchmarkOwned = owned;
      window.benchmarkWorkers = [];
      window.longTasks = [];
      if (PerformanceObserver.supportedEntryTypes.includes("longtask")) {
        new PerformanceObserver((list) => {
          window.longTasks.push(...list.getEntries().map((e) => ({ start: e.startTime, ms: e.duration })));
        }).observe({ entryTypes: ["longtask"] });
      }
      const NativeWorker = Worker;
      window.Worker = class extends NativeWorker {
        constructor(...args) {
          super(...args);
          const entry = { constructed: performance.now(), firstMessage: null, activeMs: null, postMessageMs: 0 };
          const post = this.postMessage.bind(this);
          this.postMessage = (...args) => {
            const started = performance.now();
            try { return post(...args); }
            finally { entry.postMessageMs += performance.now() - started; }
          };
          window.benchmarkWorkers.push(entry);
          this.addEventListener("message", () => { entry.firstMessage = performance.now() - entry.constructed; }, { once: true });
          this.addEventListener("message", ({ data }) => { if (data.stats) (entry.stats ??= []).push(data.stats); });
          const terminate = this.terminate.bind(this);
          this.terminate = () => { entry.activeMs = performance.now() - entry.constructed; terminate(); };
        }
      };
    }, { data: caseData, requested, targets: scenario.targets, settings: scenario.settings ?? {}, owned: !!scenario.owned });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    if (scenario.mobile) await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    const runs = [];
    for (let i = 0; i < Number(repetitions); i++) {
      await page.goto(`http://127.0.0.1:${server.address().port}/`);
      await page.locator("#optimize:enabled").waitFor();
      const result = await page.evaluate(async ({ repeatCancel }) => {
        let editCancelMs = null;
        const editCancelHeapBytes = [];
        if (repeatCancel) {
          const started = performance.now();
          for (let i = 0; i < 20; i++) {
            document.querySelector("#optimize").click();
            document.querySelector("#stop").click();
            await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
            const limit = document.querySelector("#result-limit");
            limit.value = "24"; limit.dispatchEvent(new Event("change", { bubbles: true }));
            limit.value = "25"; limit.dispatchEvent(new Event("change", { bubbles: true }));
            editCancelHeapBytes.push(performance.memory?.usedJSHeapSize ?? null);
          }
          editCancelMs = performance.now() - started;
        }
        window.benchmarkStarted = performance.now();
        const status = document.querySelector("#run-status");
        const rendered = new Promise((done, fail) => {
          const timer = setTimeout(() => { observer.disconnect(); fail(Error(status.textContent)); }, 120_000);
          const observer = new MutationObserver(() => {
            if (!/builds found|No builds|failed|Discovery budget reached/i.test(status.textContent)) return;
            observer.disconnect();
            clearTimeout(timer);
            const statusObserved = performance.now();
            requestAnimationFrame(() => requestAnimationFrame(() => done({
              wallMs: performance.now() - window.benchmarkStarted,
              renderSettleMs: performance.now() - statusObserved,
            })));
          });
          observer.observe(status, { subtree: true, childList: true, characterData: true });
        });
        document.querySelector(window.benchmarkOwned ? "#evaluate-talismans" : "#optimize").click();
        const timing = await rendered;
        return { ...timing, editCancelMs, editCancelHeapBytes, status: status.textContent, workerCount: window.benchmarkWorkers.length,
          workers: window.benchmarkWorkers, heapBytes: performance.memory?.usedJSHeapSize ?? null,
          longTasks: window.longTasks.filter((t) => t.start >= window.benchmarkStarted),
          retainedRendered: document.querySelectorAll(".result-card").length,
          resultKeys: [...document.querySelectorAll("[data-result-key]")].map((el) => el.dataset.resultKey),
          hardwareConcurrency: navigator.hardwareConcurrency };
      }, { repeatCancel: !!scenario.repeatCancel });
      result.visibleResultHash = createHash("sha256").update(JSON.stringify(result.resultKeys)).digest("hex");
      delete result.resultKeys;
      runs.push(result);
    }
    const sorted = runs.map((run) => run.wallMs).sort((a, b) => a - b);
    const entry = { name: scenario.name, targets: scenario.targets, requested, viewport: scenario.viewport, runs,
      medianMs: sorted[Math.floor(sorted.length / 2)], p95Ms: sorted[Math.ceil(sorted.length * .95) - 1] };
    measure.push(entry);
    console.log(entry.name, requested, Math.round(entry.medianMs), "ms");
    await writeFile(reportFile, JSON.stringify({
      buildSha256, mode: process.env.WILDS_BROWSER_FEATURES === "1" ? "bounded-feature-fixtures" : "full-dataset",
      dataset: data.version, datasetSha256: createHash("sha256").update(frozen).digest("hex"),
      browser: browser.version(), node: process.version, platform: process.platform,
      cpu: cpus()[0]?.model, availableParallelism: availableParallelism(),
      renderTime: "renderSettleMs measures two animation frames after status mutation; earlier DOM work is included in wall time",
      workerTransfer: "postMessageMs measures synchronous serialization and dispatch, not worker receipt",
      combinedStartupTransfer: "First message minus Worker construction",
      mobileEmulation: "390x844, touch, CPU throttle 4×, same desktop Chromium host", measure,
    }, null, 2) + "\n");
    await context.close();
  }
} finally {
  await browser?.close();
  await new Promise((done) => server.close(done));
}
