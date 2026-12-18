import { expect, it } from "vitest";
import { optimizeBuilds } from "../optimizer";
import { sampleNormalizedData } from "./fixtures/samplePayload";
import type { CharmRank, OptimizeWorkerRequest } from "../types";

it("matches exhaustive constrained searches with projected upgrades and talisman modes", () => {
  const kinds = ["head", "chest", "arms", "waist", "legs"] as const;
  for (let trial = 0; trial < 96; trial++) {
    const data = structuredClone(sampleNormalizedData);
    data.armorSetsById = {};
    data.decorations = [];
    data.skillsById[1].maxLevel = 3;
    for (const [index, kind] of kinds.entries()) {
      const template = data.armorByKind[kind][0];
      data.armorByKind[kind] = Array.from({ length: index < 2 ? 2 : 1 }, (_, variant) => ({
        ...template, id: 1000 + index * 10 + variant, armorSetId: null,
        rank: index < 2 && variant === 0 ? "low" : "high",
        rarity: variant ? 8 : 5, slots: [], skills: (index === 0 ? { 1: variant + 1 } : {}) as Record<number, number>,
        isAlpha: false, isGamma: false,
        defenseBase: 10 + index, defenseMax: 20 + index + variant * 3,
      }));
    }
    // The optimizer receives the same projected values as a user-entered upgrade.
    if (trial & 1) {
      data.armorByKind.head[0].defenseMax = 99;
      data.armorByKind.head[0].upgradeState = "custom";
    }
    const none = { id: 0, charmId: 0, name: "None", level: 0, rarity: 0, skills: {}, slots: [] };
    const owned = { id: 11, charmId: 11, name: "Owned", level: 1, rarity: 5, skills: { 1: 1 }, slots: [] };
    const hypothetical = { ...owned, id: 12, name: "Hypothetical", skills: { 1: 2 } };
    const charms: CharmRank[] = trial % 3 === 0 ? [none] : trial % 3 === 1 ? [none, owned] : [hypothetical];
    const head = data.armorByKind.head;
    const chest = data.armorByKind.chest;
    const allowedHeadIds = trial & 2 ? [head[0].id] : head.map(p => p.id);
    const lockedChest = trial & 4 ? [chest[1].id] : undefined;
    const maxRarity = trial & 8 ? 5 : 8;
    const rank = trial & 16 ? "high" : "all";
    const near = !!(trial & 32);
    const request: OptimizeWorkerRequest = {
      data, desiredSkills: [{ skillId: 1, level: 3 }], allowAlpha: true, allowGamma: true,
      useAllDecorations: true, allowedDecorationIds: [], allowedHeadIds, charmPool: charms,
      armorConstraints: lockedChest ? { chest: lockedChest } : undefined,
      maxRarity, armorRank: rank, includeNearMissResults: near, maxMissingPoints: near ? 1 : 0,
      maxResults: 1, sortMode: "defense",
    };
    let best: { missing: number; defense: number } | undefined;
    function visit(index: number, defense: number, skill: number) {
      if (index === kinds.length) {
        for (const charm of charms) {
          const missing = Math.max(0, 3 - skill - (charm.skills[1] ?? 0));
          if (missing > (near ? 1 : 0)) continue;
          if (!best || missing < best.missing || (missing === best.missing && defense > best.defense))
            best = { missing, defense };
        }
        return;
      }
      for (const piece of data.armorByKind[kinds[index]]) {
        if (piece.rarity > maxRarity || (rank !== "all" && piece.rank !== rank)) continue;
        if (index === 0 && !allowedHeadIds.includes(piece.id)) continue;
        if (index === 1 && lockedChest && !lockedChest.includes(piece.id)) continue;
        visit(index + 1, defense + piece.defenseMax, skill + (piece.skills[1] ?? 0));
      }
    }
    visit(0, 0, 0);
    const result = optimizeBuilds(request).results[0];
    expect(result ? { missing: result.missingRequestedPoints ?? 0, defense: result.defenseMax } : undefined,
      `trial ${trial}`).toEqual(best);
  }
});

it("ranks preferred-only searches by capped marginal utility", () => {
  const data = structuredClone(sampleNormalizedData);
  data.armorSetsById = {};
  data.decorations = [];
  for (const kind of ["head", "chest", "arms", "waist", "legs"] as const) {
    data.armorByKind[kind] = [{ ...data.armorByKind[kind][0], rank: "high",
      armorSetId: null, slots: [], skills: {} }];
  }
  const head = data.armorByKind.head[0];
  data.armorByKind.head = [
    { ...head, id: 901, defenseMax: 99, skills: { 1: 1 } },
    { ...head, id: 902, defenseMax: 10, skills: { 1: 2 } },
    { ...head, id: 903, defenseMax: 9, skills: { 1: 3 } },
  ];
  const request: OptimizeWorkerRequest = {
    data, desiredSkills: [{ skillId: 1, level: 2, optional: true, weight: 3, breakpoints: [0, 4] }],
    allowAlpha: true, allowGamma: true, useAllDecorations: true, allowedDecorationIds: [],
    allowedHeadIds: [901, 902, 903], maxResults: 1,
    charmPool: [{ id: 0, charmId: 0, name: "None", level: 0, rarity: 0, skills: {}, slots: [] }],
  };
  const best = optimizeBuilds(request).results[0];
  expect(best.armor.head).toBe(902);
  expect(best.optionalSkillPoints).toBe(12);
  expect(best.missingRequestedPoints ?? 0).toBe(0);
});
