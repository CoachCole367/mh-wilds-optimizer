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
  const scenarios = [
    { name: "comfort", targets: "105:3,102:1", counts: [1, 2, 4, 8], viewport: { width: 1920, height: 1080 } },
    { name: "combined", targets: "105:3,102:1,57:5,144:5", counts: [1, 2, 4, 8], viewport: { width: 1920, height: 1080 } },
    { name: "comfort-mobile-emulation", targets: "105:3,102:1", counts: [1, 2], mobile: true, viewport: { width: 390, height: 844 } },
  ];
  for (const scenario of scenarios) for (const requested of scenario.counts) {
    const context = await browser.newContext({ viewport: scenario.viewport, isMobile: !!scenario.mobile, hasTouch: !!scenario.mobile });
    await context.route("https://wilds.mhdb.io/**", (route) => route.fulfill({ json: { version: data.version } }));
    await context.addInitScript(({ data, requested, targets }) => {
      localStorage.setItem("mh-wilds-optimizer:v3:locale:en", JSON.stringify({
        schemaVersion: 3, locale: data.locale, version: data.version, fetchedAt: data.fetchedAt, data,
      }));
      localStorage.setItem("mh-wilds-optimizer:settings:v3", JSON.stringify({
        loc: "en", cm: "off", ds: targets, t: String(requested), r: "25",
      }));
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
    }, { data, requested, targets: scenario.targets });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    if (scenario.mobile) await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    const runs = [];
    for (let i = 0; i < Number(repetitions); i++) {
      await page.goto(`http://127.0.0.1:${server.address().port}/`);
      await page.locator("#optimize:enabled").waitFor();
      const result = await page.evaluate(async () => {
        window.benchmarkStarted = performance.now();
        const status = document.querySelector("#run-status");
        const rendered = new Promise((done, fail) => {
          const timer = setTimeout(() => { observer.disconnect(); fail(Error(status.textContent)); }, 120_000);
          const observer = new MutationObserver(() => {
            if (!/builds found|No builds|failed/i.test(status.textContent)) return;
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
        document.querySelector("#optimize").click();
        const timing = await rendered;
        return { ...timing, status: status.textContent, workerCount: window.benchmarkWorkers.length,
          workers: window.benchmarkWorkers, heapBytes: performance.memory?.usedJSHeapSize ?? null,
          longTasks: window.longTasks.filter((t) => t.start >= window.benchmarkStarted),
          retainedRendered: document.querySelectorAll(".result-card").length, hardwareConcurrency: navigator.hardwareConcurrency };
      });
      runs.push(result);
    }
    const sorted = runs.map((run) => run.wallMs).sort((a, b) => a - b);
    const entry = { name: scenario.name, targets: scenario.targets, requested, viewport: scenario.viewport, runs,
      medianMs: sorted[Math.floor(sorted.length / 2)], p95Ms: sorted[Math.ceil(sorted.length * .95) - 1] };
    measure.push(entry);
    console.log(entry.name, requested, Math.round(entry.medianMs), "ms");
    await writeFile(reportFile, JSON.stringify({
      buildSha256, dataset: data.version, datasetSha256: createHash("sha256").update(frozen).digest("hex"),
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
