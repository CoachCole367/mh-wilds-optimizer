import {readFileSync,writeFileSync} from "node:fs";
import {createHash} from "node:crypto";
const raw=readFileSync("benchmarks/mhdb-en-frozen.json","utf8");
const d=JSON.parse(raw);
const snapshot=readFileSync("public/data/mhdb-en.json");
const coverage={
  source:"https://wilds.mhdb.io/", dataset:d.version, locale:d.locale,
  frozenSha256:createHash("sha256").update(raw).digest("hex"),
  fallbackSha256:createHash("sha256").update(snapshot).digest("hex"),
  counts:{skills:d.skills.length,armor:Object.values(d.armorByKind).reduce((n,a)=>n+a.length,0),
    armorSets:Object.keys(d.armorSetsById).length, decorations:d.decorations.length,
    charmRanks:d.charmRanks.length, multiSkillDecorations:d.decorations.filter(j=>Object.keys(j.skills).length>1).length},
  verification:{equipmentPatchCoverage:"Uncertified",acquisition:"Incomplete",automaticUpgrades:"No verified tables",
    talismanAndGogmaLegalRolls:"No verified complete tables",futureExpansion:"Excluded"},
  patchNotes:{previousReview:"1.042.00.02",newerAnnouncement:"https://store.steampowered.com/news/app/2246340/view/668383840418398841",
    newerVersion:"1.043.00.00",reviewScope:"Announcement identified; gameplay and equipment changes require review"}
};
writeFileSync("reports/data-coverage.json",JSON.stringify(coverage,null,2)+"\n");
const before=JSON.parse(readFileSync("reports/browser-baseline.json"));
const after=JSON.parse(readFileSync("reports/browser-after.json"));
const rows=after.measure.map(a=>{
 const b=before.measure.find(b=>b.name===a.name&&b.requested===a.requested);
 return `| ${a.name} | ${a.requested} | ${b?.medianMs?.toFixed(1)??"—"} | ${a.medianMs.toFixed(1)} | ${a.p95Ms.toFixed(1)} |`;
});
writeFileSync("reports/README.md",`# Benchmark and data reports

## Browser comparison

Milliseconds, median of three runs. The last column is the after p95. The frozen dataset hash and machine details are in the JSON reports. These measurements precede the final selection and progress-display fixes.

| Case | Workers requested | Before median | After median | After p95 |
| --- | ---: | ---: | ---: | ---: |
${rows.join("\n")}

Chromium ran on Windows with a Ryzen 7 7800X3D. Mobile uses touch emulation and 4× CPU throttling on the same desktop. Browser wall time includes UI and worker startup. Separate render time and transfer time were unavailable. First-message latency combines startup and transfer. Heap samples are not peak memory. The reports do not establish performance on physical phones.

## Solver and feature matrix

The solver baseline and after reports use the same frozen input. The feature matrix uses eight heads and two pieces per other armor kind, with synthetic owned IDs and a synthetic dual-skill jewel. It runs three repetitions at 1/2/4/8 Node worker threads. Its bounded pools are intended for correctness and overhead checks, not full-game throughput claims. Candidate groups are merged using the production comparator. Worker startup and transfer are included. Reports record worker stats and sampled main-thread heap. Cold OS cache and total peak memory were not measured.

Run from the repository root


npm run bench:features
npm run bench:matrix -- benchmarks/mhdb-en-frozen.json reports/solver-current.json 3
npm run bench:browser -- dist benchmarks/mhdb-en-frozen.json reports/browser-current.json 3
npm run data:check -- benchmarks/mhdb-en-frozen.json


Build before the browser benchmark. Run the same commands against the original checkout for new comparisons. Browser runs currently cover comfort and combined searches and mobile comfort. Feature cases use Node threads, so browser-specific feature timing and repeated-edit memory profiling remain unverified. Different candidate universes and discovery modes cannot be compared as equivalent strict top-K searches.

## Data

The MHDB snapshot is dated ${d.version}. See [data-coverage.json](data-coverage.json) for counts, hashes and limits. MHDB is the source of normalized equipment data. Its public project describes the API as a work in progress. Redistribution permission for the game-derived snapshot has not been independently established. Confirm permission before publishing the snapshot; use a locally obtained cache if permission is unavailable.

The newer 1.043 announcement requires review before claiming patch coverage. The weekly data-review workflow compares normalized records and creates artifacts for manual review. It never promotes a candidate automatically. Check schema, gameplay changes and legal roll tables against authoritative sources before updating coverage claims.
`);
