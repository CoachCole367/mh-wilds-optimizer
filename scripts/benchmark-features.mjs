import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { build } from "esbuild";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir, cpus, availableParallelism } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

if (!isMainThread) {
  const { optimizeBuilds } = await import(workerData.bundle);
  parentPort.postMessage(optimizeBuilds(workerData.request));
} else {
  const fixture = resolve(process.argv[2] ?? "benchmarks/mhdb-en-frozen.json");
  const output = resolve(process.argv[3] ?? "reports/feature-matrix.json");
  const frozen = await readFile(fixture, "utf8");
  const data = JSON.parse(frozen);
  const temp = await mkdtemp(join(tmpdir(), "wilds-feature-"));
  try {
    const bundlePath = join(temp, "optimizer.mjs");
    const baselineRef = process.env.WILDS_BENCH_BASELINE;
    let baselineCommit = null;
    let entry = "src/optimizer.ts";
    if (baselineRef) {
      baselineCommit = execFileSync("git", ["rev-parse", "--verify", baselineRef + "^{commit}"], {encoding:"utf8"}).trim();
      for (const file of ["optimizer.ts", "weaponSetBonus.ts"]) {
        const source = execFileSync("git", ["show", baselineCommit + ":src/" + file], {encoding:"utf8"});
        await writeFile(join(temp, file), source);
      }
      entry = join(temp, "optimizer.ts");
    }
    await build({ entryPoints: [entry], outfile: bundlePath, bundle: true, platform: "node", format: "esm" });
    const bundle = pathToFileURL(bundlePath).href;
    const { compareForMode, CandidateGroups } = await import(bundle);
    const kinds = ["head", "chest", "arms", "waist", "legs"];
    const constraints = Object.fromEntries(kinds.map(k => [k, data.armorByKind[k].slice(0, k === "head" ? 8 : 2).map(p => p.id)]));
    const base = {
      data, allowAlpha: true, allowGamma: true, useAllDecorations: true,
      allowedDecorationIds: [], maxResults: 25, allowedHeadIds: constraints.head,
      armorConstraints: constraints, desiredSkills: [{ skillId: 105, level: 3 }, { skillId: 102, level: 1 }],
    };
    const set = Object.values(data.armorSetsById).find(s => s.bonusRanks.length && s.groupBonusId);
    const synthetic = { id: 999999, name: "Synthetic dual-skill fixture", kind: "armor", slotReq: 1, skills: {105:1,102:1} };
    const mixedData = {...data, decorations:[...data.decorations, synthetic], decorationsById:{...data.decorationsById,[synthetic.id]:synthetic}};
    const cases = [
      ["simple", {}],
      ["combined", { desiredSkills: [...base.desiredSkills, {skillId:57,level:5}, {skillId:144,level:5}] }],
      ["eight-targets", { desiredSkills: [...base.desiredSkills, ...[14,57,144,72,60,59].map(skillId => ({skillId,level:1}))] }],
      ["weighted-breakpoints", { desiredSkills: [...base.desiredSkills, {skillId:57,level:5,optional:true,weight:4,breakpoints:[0,1,1,3,2]}, {skillId:144,level:5,optional:true,weight:2}] }],
      ["bonuses", { desiredSkills: [{skillId:105,level:1}, ...Object.keys(set.bonusRanks[0].skills).map(id => ({skillId:Number(id),level:1}))], weaponSetBonusPieces: {[set.id]:1}, weaponGroupBonusPieces: {[set.groupBonusId]:1} }],
      ["large-owned-synthetic", { discovery:"talisman", charmPool: Array.from({length:500}, (_, i) => ({...data.charmRanks[i % data.charmRanks.length], id:100000+i})) }],
      ["scarce-typed", { data:mixedData, desiredSkills:[{skillId:105,level:1},{skillId:102,level:1}], weaponSlots:[3,2,1], decorationCounts:{[synthetic.id]:1} }],
      ["locks-ownership", { currentArmor:Object.fromEntries(kinds.map(k => [k,constraints[k][0]])), maxReplacements:1, sortMode:"replacements" }],
      ["impossible", { desiredSkills:[{skillId:105,level:3},{skillId:57,level:5}], decorationCounts:{} }],
      ["near-miss", { desiredSkills:[{skillId:105,level:3},{skillId:57,level:5}], decorationCounts:{}, includeNearMissResults:true, maxMissingPoints:5 }],
      ["diverse", {discovery:"diverse"}],
    ];
    const measure = [];
    const unavailable = ["weighted-breakpoints", "locks-ownership", "diverse"];
    for (const [name, overrides] of cases) for (const requested of [1,2,4,8]) {
      if (baselineCommit && unavailable.includes(name)) continue;
      const runs = [];
      for (let repeat=0; repeat<3; repeat++) {
        const request = {...base,...overrides};
        const count = Math.min(requested, request.allowedHeadIds.length);
        const partitions = Array.from({length:count}, () => []);
        request.allowedHeadIds.forEach((id,i) => partitions[i%count].push(id));
        const start = performance.now();
        const responses = await Promise.all(partitions.map(allowedHeadIds => new Promise((done, fail) => {
          const worker = new Worker(new URL(import.meta.url), {workerData:{bundle,request:{...request,allowedHeadIds}}});
          worker.once("message", value => { done(value); worker.terminate(); });
          worker.once("error", fail);
          worker.once("exit", code => { if (code) fail(Error("Worker exited " + code)); });
        })));
        const compare = (a,b) => compareForMode(a,b,request.sortMode);
        const candidates = responses.flatMap(r => r.candidates ?? r.results);
        const ranked = [...new Map(candidates.map(r => [r.tieKey,r])).values()].sort(compare).slice(0,request.maxResults);
        let results = ranked;
        if (!baselineCommit && request.discovery) {
          const groups = new CandidateGroups(request, compare);
          candidates.forEach(r => groups.consider(r));
          results = groups.results(ranked);
        }
        const hash = createHash("sha256").update(JSON.stringify(results.map(r => r.tieKey))).digest("hex");
        runs.push({wallMs:performance.now()-start, workers:count, retained:results.length, hash,
          stats:responses.map(r => r.stats), sampledMainHeapBytes:process.memoryUsage().heapUsed});
      }
      const times = runs.map(r => r.wallMs).sort((a,b) => a-b);
      measure.push({name,requested,medianMs:times[1],p95Ms:times[2],runs});
      console.log(name, requested, Math.round(times[1]), "ms");
    }
    await writeFile(output, JSON.stringify({fixtureSha256:createHash("sha256").update(frozen).digest("hex"),
      dataset:data.version, node:process.version, cpu:cpus()[0]?.model, parallelism:availableParallelism(),
      baselineCommit, unavailableBaselineCases:baselineCommit ? unavailable : [],
      note:(baselineCommit ? "Historical baseline omits features unavailable in the original solver. Legacy bonus, typed jewel and talisman semantics may differ. " : "") + "Node worker threads; eight heads and two pieces per other armor kind. Synthetic owned IDs and dual-skill jewel in scarce-typed. Wall includes worker startup and transfer. No browser rendering or cold OS cache measurement. Candidate groups are merged using the production comparator.", measure},null,2)+"\n");
  } finally { await rm(temp,{recursive:true,force:true}); }
}
