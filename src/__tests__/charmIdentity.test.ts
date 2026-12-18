import { expect, it } from "vitest";
import { charmIdentity, matchesCurrentCharm } from "../charmIdentity";
import { optimizeBuilds } from "../optimizer";
import { sampleNormalizedData } from "./fixtures/samplePayload";
import type { CharmRank, OptimizeWorkerRequest } from "../types";

it("keeps recorded owned talismans stable when library positions change", () => {
  const a: CharmRank = { id: -1, charmId: -1, name: "A", level: 0, rarity: 8, skills: { 1: 1 }, slots: [1] };
  const b: CharmRank = { ...a, id: -2, charmId: -2, name: "B", skills: { 2: 1 } };
  const reordered = [{ ...b, id: -1 }, { ...a, id: -2 }];
  const current = { charmId: a.id, charmKey: charmIdentity(a), decorationIds: [] };
  expect(matchesCurrentCharm(reordered[0], current)).toBe(false);
  expect(matchesCurrentCharm(reordered[1], current)).toBe(true);
  const data = structuredClone(sampleNormalizedData);
  const kinds = ["head", "chest", "arms", "waist", "legs"] as const;
  for (const k of kinds) data.armorByKind[k] = [{ ...data.armorByKind[k][0], armorSetId: null, skills: {}, slots: [] }];
  data.armorSetsById = {};
  const request: OptimizeWorkerRequest = { data, desiredSkills: [{ skillId: 1, level: 1 }],
    weaponSkills: { 1: 1 }, allowAlpha: true, allowGamma: true, useAllDecorations: true, allowedDecorationIds: [],
    allowedHeadIds: [data.armorByKind.head[0].id], maxResults: 2, sortMode: "replacements",
    currentArmor: Object.fromEntries(kinds.map((k) => [k, data.armorByKind[k][0].id])),
    currentLoadout: current, maxEquipmentReplacements: 0, charmPool: reordered };
  const results = optimizeBuilds(request).results;
  expect(results).toHaveLength(1);
  expect(results[0].charmRankId).toBe(-2);
});
