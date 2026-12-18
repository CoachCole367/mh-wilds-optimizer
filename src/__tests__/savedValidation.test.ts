import { describe, expect, it } from "vitest";
import { isSavedBuild } from "../buildStorage";
import { optimizeBuilds } from "../optimizer";
import { sampleNormalizedData } from "./fixtures/samplePayload";

describe("saved snapshot validation", () => {
  const data = structuredClone(sampleNormalizedData);
  const build = optimizeBuilds({
    data, desiredSkills: [{ skillId: 1, level: 1 }],
    allowAlpha: true, allowGamma: true, useAllDecorations: true,
    allowedDecorationIds: [], maxResults: 1,
    allowedHeadIds: data.armorByKind.head.map(p => p.id),
    weaponSetBonusPieces: {}, weaponGroupBonusPieces: {},
  }).results[0];
  const saved = { id: "test", name: "Build", version: data.version, locale: data.locale, build };

  it("accepts current and legacy snapshots", () => {
    expect(isSavedBuild(saved)).toBe(true);
    const legacy = structuredClone(saved);
    delete legacy.build.armorPieces;
    delete legacy.build.freeSlots;
    expect(isSavedBuild(legacy)).toBe(true);
  });

  it("rejects malformed nested equipment and metrics", () => {
    const invalid = structuredClone(saved);
    invalid.build.armorPieces!.head.slots = [9 as never];
    expect(isSavedBuild(invalid)).toBe(false);
    const wrongId = structuredClone(saved);
    wrongId.build.armorPieces!.head.id++;
    expect(isSavedBuild(wrongId)).toBe(false);
    const wrongCounts = structuredClone(saved);
    wrongCounts.build.freeSlots = [-1];
    expect(isSavedBuild(wrongCounts)).toBe(false);
  });
});
