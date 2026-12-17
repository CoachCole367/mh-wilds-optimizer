import { build } from "esbuild";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const args = process.argv.slice(2);
const review = args.includes("--candidate");
const input = args.find((arg) => !arg.startsWith("--"));
const baseline = resolve("public/data/mhdb-en.json");
const temp = await mkdtemp(join(tmpdir(), "wilds-data-check-"));
try {
  let data;
  if (input) data = JSON.parse(await readFile(input, "utf8"));
  else {
    const bundle = join(temp, "api.mjs");
    await build({ entryPoints: ["src/mhdbApi.ts"], bundle: true, platform: "node", format: "esm", outfile: bundle });
    const api = await import(pathToFileURL(bundle).href);
    data = (await api.loadOptimizerData("en", true)).data;
  }
  const snapshot = {
    schema: 1,
    source: "https://wilds.mhdb.io/",
    locale: data.locale,
    version: data.version,
    fetchedAt: data.fetchedAt,
    skills: data.skills.map(({ description, rankDescriptions, ...s }) => ({ ...s, description: "", rankDescriptions: {} })),
    armorByKind: data.armorByKind,
    armorSetsById: data.armorSetsById,
    decorations: data.decorations,
    charmRanks: data.charmRanks,
  };
  const old = await readFile(baseline, "utf8").then(JSON.parse).catch((error) => {
    if (error.code !== "ENOENT") throw error;
    return null;
  });
  const entities = (s) => ({
    skills: s.skills,
    armor: Object.values(s.armorByKind).flat(),
    sets: Object.values(s.armorSetsById),
    jewels: s.decorations,
    talismans: s.charmRanks,
  });
  const delta = {};
  if (old) for (const [key, items] of Object.entries(entities(snapshot))) {
    const before = new Map(entities(old)[key].map((item) => [item.id, JSON.stringify(item)]));
    const after = new Map(items.map((item) => [item.id, JSON.stringify(item)]));
    delta[key] = {
      added: [...after.keys()].filter((id) => !before.has(id)),
      removed: [...before.keys()].filter((id) => !after.has(id)),
      changed: [...after.keys()].filter((id) => before.has(id) && before.get(id) !== after.get(id)),
    };
  }
  const report = { source: snapshot.source, previousVersion: old?.version ?? null, version: snapshot.version,
    changed: old?.version !== snapshot.version || Object.values(delta).some((group) => Object.values(group).some((ids) => ids.length)),
    delta };
  if (review) {
    const output = process.env.WILDS_DATA_REPORT_DIRECTORY ?? ".";
    await writeFile(join(output, "mhdb-en.candidate.json"), JSON.stringify(snapshot) + "\n");
    await writeFile(join(output, "data-diff.json"), JSON.stringify(report, null, 2) + "\n");
  }
  console.log(JSON.stringify(report, null, 2));
} finally {
  await rm(temp, { recursive: true, force: true });
}
