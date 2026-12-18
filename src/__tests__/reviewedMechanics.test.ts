import { expect, it } from "vitest";
import { questArmorIds, reviewedRollAllowed, reviewedTalismans, validMechanics, type ReviewedMechanics } from "../reviewedMechanics";
import { sampleNormalizedData } from "./fixtures/samplePayload";

it("validates reviewed data and keeps quest access and independent rolls explicit", () => {
  const data = sampleNormalizedData;
  const table: ReviewedMechanics = { schema: 1, datasetVersion: data.version,
    source: { title: "Fixture", url: "https://example.org/data", revision: "1", released: true },
    quests: [
      { id: "q1", name: "Permanent", status: "permanent", minHunterRank: 10, armorIds: [11] },
      { id: "q2", name: "Event", status: "event", minHunterRank: 100, armorIds: [21] },
    ],
    weaponRolls: [{ weaponType: "Great Sword", pairs: [{ setId: 100, groupId: 901 }] }],
    talismans: [{ id: 1, name: "Test", rarity: 8, skills: { 1: 1 }, slots: [1], weaponSlots: [2] }],
    presets: [{ weaponType: "Great Sword", style: "comfort", targets: [{ skillId: 1, level: 1 }] }],
  };
  expect(validMechanics(table, data)).toBe(true);
  expect(validMechanics({ ...table, datasetVersion: "wrong" }, data)).toBe(false);
  expect(validMechanics({ ...table, source: { ...table.source, url: "http://example.org" } }, data)).toBe(false);
  expect(validMechanics({ ...table, talismans: [{ ...table.talismans[0], skills: { 999999: 1 } }] }, data)).toBe(false);
  expect(questArmorIds(table, "unlocked", 100, [], [31])).toEqual([31]);
  expect(questArmorIds(table, "unlocked", 99, ["q1", "q2"], [])).toEqual([11]);
  expect(questArmorIds(table, "event", 100, [], [])).toEqual([21]);
  expect(reviewedRollAllowed(table, "Great Sword", 100, null)).toBe(true);
  expect(reviewedRollAllowed(table, "Great Sword", null, 901)).toBe(true);
  expect(reviewedRollAllowed(table, "Great Sword", 100, 999)).toBe(false);
  expect(reviewedRollAllowed(table, "Bow", 100, null)).toBeUndefined();
  expect(reviewedTalismans(table)[0]).toMatchObject({ name: "Reviewed roll: Test",
    weaponSlots: [2], provenance: { kind: "reviewed", title: "Fixture" } });
});
