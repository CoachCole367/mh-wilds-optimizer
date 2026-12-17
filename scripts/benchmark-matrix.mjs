import { build } from "esbuild";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFile, writeFile, mkdtemp, rm } from "node:fs/promises";
import { availableParallelism, cpus, tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";

const [fixturePath, reportPath, repeats = "5"] = process.argv.slice(2);
if (!fixturePath || !reportPath) throw Error("Usage: node scripts/benchmark-matrix.mjs DATA.json REPORT.json [repeats]");
const temp = await mkdtemp(join(tmpdir(), "wilds-matrix-"));
try {
  const entry = join(temp, "entry.mjs");
  await writeFile(entry, [
    'export { loadOptimizerData } from ' + JSON.stringify(resolve("src/mhdbApi.ts")),
    'export { optimizeBuilds, prepareSearchData } from ' + JSON.stringify(resolve("src/optimizer.ts")),
  ].join(";\n"));
  const bundle = join(temp, "bundle.mjs");
  await build({ entryPoints: [entry], outfile: bundle, bundle: true, platform: "node", format: "esm" });
  const { loadOptimizerData, optimizeBuilds, prepareSearchData } = await import(pathToFileURL(bundle).href);
  let frozen = await readFile(fixturePath, "utf8").catch((error) => {
    if (error.code !== "ENOENT") throw error;
    return null;
  });
  if (!frozen) {
    frozen = JSON.stringify((await loadOptimizerData("en", true)).data);
    await writeFile(fixturePath, frozen);
  }
  const data = JSON.parse(frozen);
  const hash = (text) => createHash("sha256").update(text).digest("hex");
  const comfort = [{ skillId: 105, level: 3 }, { skillId: 102, level: 1 }];
  const damage = [{ skillId: 57, level: 5 }, { skillId: 144, level: 5 }];
  const measure = [];
  for (const [name, desiredSkills] of [
    ["comfort", comfort],
    ["damage", damage],
    ["combined", [...comfort, ...damage]],
  ]) {
    const runs = [];
    for (let i = 0; i < Number(repeats); i++) {
      const start = performance.now();
      const input = {
        data, desiredSkills, allowAlpha: true, allowGamma: true,
        useAllDecorations: true, allowedDecorationIds: [], maxResults: 25,
        allowedHeadIds: data.armorByKind.head.map((piece) => piece.id),
      };
      const prepared = prepareSearchData(input);
      const preparationMs = performance.now() - start;
      const result = optimizeBuilds({ ...input, data: prepared, prepared: true,
        allowedHeadIds: prepared.armorByKind.head.map((piece) => piece.id) });
      runs.push({ wallMs: performance.now() - start, preparationMs, ...result.stats,
        sampledHeapBytes: process.memoryUsage().heapUsed,
        retained: result.results.length, orderedResultHash: hash(JSON.stringify(result.results.map((r) => r.tieKey))) });
    }
    const ordered = runs.map((r) => r.wallMs).sort((a, b) => a - b);
    measure.push({ name, desiredSkills, runs, medianMs: ordered[Math.floor(ordered.length / 2)],
      p95Ms: ordered[Math.ceil(ordered.length * .95) - 1] });
  }
  await writeFile(reportPath, JSON.stringify({
    revision: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
    dirty: !!execFileSync("git", ["status", "--porcelain"], { encoding: "utf8" }).trim(),
    dataset: data.version, datasetSha256: hash(frozen), node: process.version,
    platform: process.platform, cpu: cpus()[0]?.model, availableParallelism: availableParallelism(),
    workers: 1, workerTransfer: null, renderTime: null, measure,
  }, null, 2) + "\n");
} finally {
  await rm(temp, { recursive: true, force: true });
}
