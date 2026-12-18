import { expect, it } from "vitest";
import { craftingAvailability, craftingRequirements } from "../craftingInventory";
import { optimizeBuilds, prepareSearchData } from "../optimizer";
import { sampleNormalizedData } from "./fixtures/samplePayload";
import type { OptimizeWorkerRequest } from "../types";

it("accounts for shared materials across all armor and preserves unknown recipes", () => {
  const data = structuredClone(sampleNormalizedData);
  const kinds = ["head", "chest", "arms", "waist", "legs"] as const;
  for (const kind of kinds) {
    const p = data.armorByKind[kind][0];
    data.armorByKind[kind] = [{ ...p, armorSetId: null, skills: {}, slots: [],
      crafting: { zenny: 100, materials: [{ id: 999, name: "Ore", quantity: 2 }] } }];
  }
  data.armorSetsById = {};
  const pieces = kinds.map((k) => data.armorByKind[k][0]);
  const inventory = { ownedArmor: [], materials: { 999: 8 }, zenny: 500 };
  expect(craftingAvailability(pieces[0], inventory)).toBe("materials-ready");
  expect(craftingAvailability({ ...pieces[0], crafting: undefined }, inventory)).toBe("unknown");
  expect(craftingRequirements(pieces, inventory)).toMatchObject({
    zenny: 500, zennyShort: 0, materials: [{ id: 999, quantity: 10, short: 2 }],
  });
  const request: OptimizeWorkerRequest = {
    data, desiredSkills: [{ skillId: 1, level: 1 }], weaponSkills: { 1: 1 }, allowAlpha: true, allowGamma: true, useAllDecorations: true,
    allowedDecorationIds: [], allowedHeadIds: [pieces[0].id], maxResults: 1,
    charmPool: [{ id: 0, charmId: 0, name: "None", level: 0, rarity: 0, skills: {}, slots: [] }],
    craftingBudget: inventory,
  };
  expect(optimizeBuilds({ ...request, data: prepareSearchData(request), prepared: true }).results).toHaveLength(0);
  expect(optimizeBuilds({ ...request, craftingBudget: { ...inventory, materials: { 999: 10 } } }).results).toHaveLength(1);
  expect(optimizeBuilds({ ...request, craftingBudget: { ...inventory, ownedArmor: [pieces[0].id] } }).results).toHaveLength(1);
});
