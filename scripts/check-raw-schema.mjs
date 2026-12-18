import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { compareSchemas, describeSchema } from "./data-schema.mjs";

const args = process.argv.slice(2);
const baseline = "reports/mhdb-raw-schema.json";
const endpoints = ["/en/skills", "/en/armor", "/en/armor/sets", "/en/decorations", "/en/charms"];
async function get(path) {
  const response = await fetch("https://wilds.mhdb.io" + path, { signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw Error(`${path}: HTTP ${response.status}`);
  return response.json();
}
const version = (await get("/version")).version;
const entries = await Promise.all(endpoints.map(async (path) => {
  const data = await get(path);
  if (!Array.isArray(data) || !data.length) throw Error(`${path}: expected a nonempty array`);
  return [path, describeSchema(data)];
}));
if ((await get("/version")).version !== version) throw Error("Database changed during schema check. Retry.");
const schema = Object.fromEntries(entries);
const sha256 = createHash("sha256").update(JSON.stringify(schema)).digest("hex");
if (args.includes("--record")) {
  await writeFile(baseline, JSON.stringify({ source: "https://wilds.mhdb.io/", checkedAt: new Date().toISOString(), version, sha256, schema }, null, 2) + "\n");
  console.log("Recorded schema baseline for review:", sha256);
} else {
  const previous = JSON.parse(await readFile(baseline, "utf8"));
  const delta = Object.fromEntries(endpoints.map((path) => [path, compareSchemas(previous.schema[path] ?? {}, schema[path])]));
  const requiresReview = Object.values(delta).some((d) => Object.values(d).some((keys) => keys.length));
  const report = { source: "https://wilds.mhdb.io/", checkedAt: new Date().toISOString(), previousVersion: previous.version, version,
    previousSha256: previous.sha256, sha256, requiresReview, delta };
  const output = args.includes("--report") ? args[args.indexOf("--report") + 1] : args.find((arg) => !arg.startsWith("--"));
  if (output) await writeFile(output, JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify({ version, sha256, requiresReview }));
}
