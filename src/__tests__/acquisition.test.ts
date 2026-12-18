import { expect, it } from "vitest";
import { acquisitionSteps } from "../acquisition";
import type { ReviewedMechanics } from "../reviewedMechanics";
import { sampleNormalizedData } from "./fixtures/samplePayload";

it("prioritizes recorded accessible quests for unowned base armor", () => {
  const head = sampleNormalizedData.armorByKind.head[0];
  const chest = sampleNormalizedData.armorByKind.chest[0];
  const table: ReviewedMechanics = {
    schema: 1, datasetVersion: "test-version",
    source: { title: "Fixture", url: "https://example.org", revision: "1", released: true },
    quests: [
      { id: "high", name: "High rank", status: "event", minHunterRank: 100, armorIds: [head.id] },
      { id: "open", name: "Open", status: "permanent", minHunterRank: 1, armorIds: [head.id, chest.id] },
    ], weaponRolls: [], talismans: [], presets: [],
  };
  const steps = acquisitionSteps([{ ...head, id: 9000001, baseArmorId: head.id }, chest],
    { ownedArmor: [chest.id] }, table, 10, ["open"]);
  expect(steps.missing).toHaveLength(1);
  expect(steps.quests.map((q) => [q.quest.id, q.access])).toEqual([
    ["open", "recorded unlocked"], ["high", "rank required"],
  ]);
});
