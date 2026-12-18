import { Session } from "node:inspector";
import { build } from "esbuild";
import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { cpus, availableParallelism } from "node:os";

const fixture = process.argv[2] ?? "benchmarks/mhdb-en-frozen.json";
const output = process.argv[3] ?? "reports/solver-profile.json";
const raw = await readFile(fixture, "utf8");
const data = JSON.parse(raw);
const bundle = await build({ entryPoints: ["src/optimizer.ts"], bundle: true, platform: "node", format: "esm", write: false });
const { optimizeBuilds } = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text).toString("base64"));
const session = new Session();
session.connect();
const post = (method, params = {}) => new Promise((resolve, reject) =>
  session.post(method, params, (error, result) => error ? reject(error) : resolve(result)));
const reports = [];
try {
  for (const [name, desiredSkills] of [
    ["comfort", [{ skillId: 105, level: 3 }, { skillId: 102, level: 1 }]],
    ["combined", [{ skillId: 105, level: 3 }, { skillId: 102, level: 1 }, { skillId: 57, level: 5 }, { skillId: 144, level: 5 }]],
  ]) {
    const before = process.memoryUsage();
    await post("HeapProfiler.startSampling", { samplingInterval: 32768 });
    const started = performance.now();
    const result = optimizeBuilds({ data, desiredSkills, allowAlpha: true, allowGamma: true,
      useAllDecorations: true, allowedDecorationIds: [], maxResults: 25,
      allowedHeadIds: data.armorByKind.head.map((p) => p.id) });
    const durationMs = performance.now() - started;
    const { profile } = await post("HeapProfiler.stopSampling");
    const allocations = [];
    function walk(node) {
      if (node.selfSize) allocations.push({ function: node.callFrame.functionName || "(anonymous)",
        file: node.callFrame.url.startsWith("data:") ? "bundled optimizer" : node.callFrame.url.slice(0, 120), bytes: node.selfSize });
      node.children.forEach(walk);
    }
    walk(profile.head);
    allocations.sort((a, b) => b.bytes - a.bytes);
    reports.push({ name, durationMs, before, after: process.memoryUsage(), processMaxRssKiB: process.resourceUsage().maxRSS,
      stats: result.stats, retained: result.results.length, topSampledAllocations: allocations.slice(0, 15) });
  }
  await writeFile(output, JSON.stringify({ dataset: data.version, sha256: createHash("sha256").update(raw).digest("hex"),
    node: process.version, cpu: cpus()[0]?.model, parallelism: availableParallelism(),
    note: "Node allocation sampling at 32 KiB. Profiling affects time. Max RSS is process lifetime high water, including prior cases.", reports }, null, 2) + "\n");
  console.log("Wrote", output);
} finally { session.disconnect(); }
