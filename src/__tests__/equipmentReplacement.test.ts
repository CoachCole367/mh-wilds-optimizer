import { expect, it } from "vitest";
import { optimizeBuilds } from "../optimizer";
import { sampleNormalizedData } from "./fixtures/samplePayload";
import type { OptimizeWorkerRequest } from "../types";

it("ranks reusable talismans and jewel copies before spare capacity", () => {
  const data = structuredClone(sampleNormalizedData);
  const kinds = ["head", "chest", "arms", "waist", "legs"] as const;
  data.armorSetsById = {};
  for (const kind of kinds) {
    const p = data.armorByKind[kind][0];
    data.armorByKind[kind] = [{ ...p, armorSetId: null, skills: {}, slots: kind === "head" ? [1, 2] : [] }];
  }
  data.decorations = [
    { id: 900, name: "Small", kind: "armor", slotReq: 1, skills: { 1: 1 } },
    { id: 901, name: "Large", kind: "armor", slotReq: 2, skills: { 1: 1 } },
  ];
  const request: OptimizeWorkerRequest = {
    data, desiredSkills: [{ skillId: 1, level: 1 }], allowAlpha: true, allowGamma: true,
    useAllDecorations: true, allowedDecorationIds: [], allowedHeadIds: [data.armorByKind.head[0].id],
    maxResults: 5, sortMode: "replacements", currentLoadout: { charmId: 1, decorationIds: [901] },
    currentArmor: Object.fromEntries(kinds.map((kind) => [kind, data.armorByKind[kind][0].id])),
    charmPool: [
      { id: 1, charmId: 1, name: "Current", level: 1, rarity: 1, skills: {}, slots: [] },
      { id: 2, charmId: 2, name: "Larger", level: 1, rarity: 1, skills: {}, slots: [1] },
    ],
  };
  const best = optimizeBuilds(request).results[0];
  expect(best.charmRankId).toBe(1);
  expect(best.placements.map((p) => p.decorationId)).toEqual([901]);
  expect(best.equipmentReplacements).toBe(0);
  expect(best.newDecorations).toBe(0);
  expect(optimizeBuilds({ ...request, maxEquipmentReplacements: 0 }).results.every((b) => b.equipmentReplacements === 0)).toBe(true);
  expect(optimizeBuilds({ ...request, currentLoadout: { charmId: null, decorationIds: [] }, maxEquipmentReplacements: 0 }).results).toHaveLength(0);
});

