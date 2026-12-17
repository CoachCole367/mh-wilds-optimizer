import { describe, expect, it } from "vitest";
import { optimizeBuilds } from "../optimizer";
import { sampleNormalizedData } from "./fixtures/samplePayload";
import type { ArmorKind, OptimizeWorkerRequest } from "../types";

describe("search versus independent exhaustive feasibility oracle",()=>{
  it("matches small inventories across targets and missing allowances",()=>{
    for(let target=1;target<=5;target++)for(let missing=0;missing<=2;missing++)for(let stock=0;stock<=2;stock++){
      const data=structuredClone(sampleNormalizedData),kinds:ArmorKind[]=["head","chest","arms","waist","legs"];
      data.skillsById[1].maxLevel=5;
      data.armorSetsById={};data.charmRanks=[{id:0,charmId:0,name:"Empty",rarity:0,level:0,skills:{},slots:[]}];
      kinds.forEach((kind,i)=>{const p=data.armorByKind[kind][0];data.armorByKind[kind]=[{...p,skills:i===0?{1:1}:{},slots:i<2?[1]:[],armorSetId:null}];});
      data.decorations=[{id:900,name:"One point",kind:"armor",slotReq:1,skills:{1:1}}];
      // The oracle enumerates each real slot as empty or occupied; no optimizer helpers are used.
      let oracle=false;
      for(const first of [0,1])for(const second of [0,1]){
        if(first+second>stock)continue;
        if(Math.max(0,target-(1+first+second))<=missing)oracle=true;
      }
      const request:OptimizeWorkerRequest={data,desiredSkills:[{skillId:1,level:target}],allowAlpha:true,allowGamma:true,useAllDecorations:true,allowedDecorationIds:[],decorationCounts:{900:stock},allowedHeadIds:[data.armorByKind.head[0].id],maxResults:1,includeNearMissResults:missing>0,maxMissingPoints:missing};
      expect(optimizeBuilds(request).results.length>0,`target ${target}, missing ${missing}, stock ${stock}`).toBe(oracle);
    }
  });
});

const armorKinds = ["head", "chest", "arms", "waist", "legs"] as const;
const rankingModes = ["defense", "slots", "fire", "water", "ice", "thunder", "dragon", "ownership", "replacements"] as const;

it("matches exhaustive weighted, breakpoint and typed-slot rankings across fixed-seed setups", () => {
  let seed = 991203;
  const random = (size: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 10) % size;
  };
  for (let iteration = 0; iteration < 100; iteration++) {
    const data = structuredClone(sampleNormalizedData);
    data.skillsById[1].maxLevel = 3;
    data.skillsById[2].maxLevel = 3;
    data.skillsById[5].maxLevel = 3;
    data.armorSetsById = {};
    armorKinds.forEach((kind) => {
      data.armorByKind[kind] = data.armorByKind[kind].map((piece) => ({
        ...piece, armorSetId: null, slots: [], skills: {},
      }));
    });
    const head = data.armorByKind.head[0];
    data.armorByKind.head = [1, 2, 3].map((n) => ({
      ...head, id: 900 + n, defenseMax: 20 + random(3), defenseBase: 10,
      slots: [n as 1 | 2 | 3], skills: { 1: random(2), 2: random(2) },
      resist: { fire: random(5), water: random(5), ice: random(5), thunder: random(5), dragon: random(5) },
    }));
    data.decorations = [
      { id: 900, name: "Required", kind: "armor", slotReq: 1, skills: { 1: 1 } },
      { id: 901, name: "Dual", kind: "armor", slotReq: 2, skills: { 1: 1, 2: 1 } },
      { id: 902, name: "Preferred", kind: "armor", slotReq: 1, skills: { 2: 1 } },
      { id: 903, name: "Weapon dual", kind: "weapon", slotReq: 1, skills: { 2: 1, 5: 1 } },
      { id: 904, name: "Weapon preferred", kind: "weapon", slotReq: 2, skills: { 5: 2 } },
    ];
    const stock = Object.fromEntries(data.decorations.map((jewel) => [jewel.id, random(3)]));
    const required = 1 + random(3);
    const missingAllowed = random(3);
    const mode = rankingModes[iteration % rankingModes.length];
    const weights = [0, 1 + random(5), 1 + random(5), 1 + random(5)];
    const weapon = [0, 2, 5, 6];
    const request: OptimizeWorkerRequest = {
      data, desiredSkills: [
        { skillId: 1, level: required },
        { skillId: 2, level: 3, optional: true, weight: 2, breakpoints: weights.slice(1) },
        { skillId: 5, level: 3, optional: true, breakpoints: [2, 3, 1] },
      ],
      charmPool: [
        { id: 0, charmId: 0, name: "None", rarity: 0, level: 0, skills: {}, slots: [] },
        { id: 1, charmId: 1, name: "Owned", rarity: 0, level: 0, skills: { 2: 1 }, slots: [1] },
      ],
      useAllDecorations: true, allowedDecorationIds: [], decorationCounts: stock,
      weaponSlots: [2], allowedHeadIds: [901, 902, 903], maxResults: 3, sortMode: mode,
      allowAlpha: true, allowGamma: true, maxMissingPoints: missingAllowed, includeNearMissResults: !!missingAllowed,
      currentArmor: { head: 902 }, ownedArmorIds: [901, 21, 31, 41, 51],
    };
    type Entry = { id: string; values: number[] };
    const sorted = (a: Entry, b: Entry) => {
      for (let i = 0; i < a.values.length; i++) if (a.values[i] !== b.values[i]) return a.values[i] - b.values[i];
      return a.id.localeCompare(b.id);
    };
    const perGear: Entry[] = [];
    const measure = (head: (typeof data.armorByKind.head)[number], charm: number, picked: number[], totals: number[], sizes: number[]) => {
      const missing = Math.max(0, required - totals[0]);
      const utility = 2 * weights.slice(1, Math.min(3, totals[1]) + 1).reduce((n, v) => n + v, 0) + weapon[Math.min(3, totals[2])];
      const opened = sizes.map((size, index) => ({ size, weapon: index === sizes.length - 1 })).filter((_, i) => !picked[i]);
      const typed = [4, 3, 2, 1].flatMap((size) => [
        -opened.filter((slot) => slot.size === size).length,
        -opened.filter((slot) => slot.size === size && !slot.weapon).length,
      ]);
      const metric = mode === "defense" ? [] : mode === "slots" ? typed :
        mode === "ownership" ? [Number(head.id !== 901)] :
        mode === "replacements" ? [Number(head.id !== 902)] : [-head.resist[mode]];
      return { id: `${head.id}:${charm}`, values: [missing, -utility, ...metric,
        -head.defenseMax, -opened.reduce((n, slot) => n + slot.size, 0), Math.max(0, totals[0] - required)] };
    };
    for (const head of data.armorByKind.head) for (const charm of request.charmPool!) {
      const slots = [head.slots[0], ...charm.slots, 2];
      let best: Entry | undefined;
      const fill = (picked: number[], totals: number[]) => {
        if (picked.length === slots.length) {
          const entry = measure(head, charm.id, picked, totals, slots);
          if (entry.values[0] <= missingAllowed && (!best || sorted(entry, best) < 0)) best = entry;
          return;
        }
        fill([...picked, 0], totals);
        for (const jewel of data.decorations) {
          const type = picked.length === slots.length - 1 ? "weapon" : "armor";
          if (jewel.kind !== type || jewel.slotReq > slots[picked.length] ||
              picked.filter((id) => id === jewel.id).length >= stock[jewel.id]) continue;
          fill([...picked, jewel.id], [1, 2, 5].map((id, i) => totals[i] + (jewel.skills[id] ?? 0)));
        }
      };
      fill([], [head.skills[1], head.skills[2] + (charm.skills[2] ?? 0), 0]);
      if (best) perGear.push(best);
    }
    const expected = perGear.sort(sorted).slice(0, 3);
    const actual = optimizeBuilds(request).results.map((build) => {
      const head = data.armorByKind.head.find((p) => p.id === build.armor.head)!;
      const slots = [head.slots[0], ...build.charmSlots, 2];
      const picked = slots.map((_, index) => build.placements.find((p) =>
        p.piece === (index === 0 ? "head" : index === slots.length - 1 ? "weapon" : "charm") &&
        p.slotIndex === 0)?.decorationId ?? 0);
      return measure(head, build.charmRankId, picked, [1, 2, 5].map((id) => build.skillTotals[id] ?? 0), slots);
    });
    expect(actual, `fixture ${iteration}, sort ${mode}`).toEqual(expected);
  }
});
