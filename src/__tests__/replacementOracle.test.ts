import { expect, it } from "vitest";
import { optimizeBuilds } from "../optimizer";
import { sampleNormalizedData } from "./fixtures/samplePayload";
import type { OptimizeWorkerRequest } from "../types";

it("matches independently enumerated replacement costs with scarce typed jewels and limits", () => {
  let seed = 7091;
  const random = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 12) % n;
  };
  for (let trial = 0; trial < 80; trial++) {
    const data = structuredClone(sampleNormalizedData);
    const kinds = ["head", "chest", "arms", "waist", "legs"] as const;
    data.skillsById[1].maxLevel = 3;
    data.skillsById[2].maxLevel = 3;
    data.armorSetsById = {};
    for (const k of kinds) {
      const p = data.armorByKind[k][0];
      data.armorByKind[k] = [{ ...p, armorSetId: null, skills: {}, slots: k === "head" ? [1, 2, 2] : [] }];
    }
    data.decorations = [
      { id: 900, name: "Small", kind: "armor", slotReq: 1, skills: { 1: 1 } },
      { id: 901, name: "Dual", kind: "armor", slotReq: 2, skills: { 1: 1, 2: 1 } },
      { id: 902, name: "Second", kind: "armor", slotReq: 1, skills: { 2: 1 } },
    ];
    const stock = [random(4), random(4), random(4)];
    const installed = [random(3), random(3), random(3)];
    const required = [1 + random(3), 1 + random(3)];
    const limit = random(4);
    const request: OptimizeWorkerRequest = {
      data, desiredSkills: [{ skillId: 1, level: required[0] }, { skillId: 2, level: required[1] }],
      allowAlpha: true, allowGamma: true, useAllDecorations: true, allowedDecorationIds: [],
      decorationCounts: Object.fromEntries(stock.map((n, i) => [900 + i, n])),
      allowedHeadIds: [data.armorByKind.head[0].id], maxResults: 1, sortMode: "replacements",
      currentArmor: Object.fromEntries(kinds.map((k) => [k, data.armorByKind[k][0].id])),
      currentLoadout: { charmId: null, decorationIds: installed.flatMap((n, i) => Array<number>(n).fill(900 + i)) },
      maxEquipmentReplacements: limit,
      charmPool: [{ id: 0, charmId: 0, name: "None", level: 0, rarity: 0, skills: {}, slots: [] }],
    };
    let best = Infinity;
    for (let a = -1; a < 3; a++) for (let b = -1; b < 3; b++) for (let c = -1; c < 3; c++) {
      if (a === 1) continue; // size two jewel cannot fit the size one socket
      const picked = [a, b, c];
      const used = stock.map((_, i) => picked.filter((x) => x === i).length);
      if (used.some((n, i) => n > stock[i])) continue;
      if (used[0] + used[1] < required[0] || used[1] + used[2] < required[1]) continue;
      const cost = used.reduce((n, count, i) => n + Math.max(0, count - installed[i]), 0);
      if (cost <= limit) best = Math.min(best, cost);
    }
    const result = optimizeBuilds(request).results[0];
    expect(result?.equipmentReplacements ?? Infinity, JSON.stringify({ trial, stock, installed, required, limit, result: result?.placements, cost: result?.equipmentReplacements })).toBe(best);
  }
});
