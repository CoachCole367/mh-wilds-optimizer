import { expect, it } from "vitest";
import { currentComparison } from "../currentComparison";
import { sampleNormalizedData } from "./fixtures/samplePayload";
import type { CurrentEquipment } from "../playerEquipment";
import type { DisplaySlot } from "../additionalSkills";

it("calculates recorded skill totals and rejects invalid or duplicate jewel placements", () => {
  const data = structuredClone(sampleNormalizedData);
  const kinds = ["head", "chest", "arms", "waist", "legs"] as const;
  const armor = Object.fromEntries(kinds.map((k) => [k, data.armorByKind[k][0].id]));
  for (const k of kinds) {
    const p = data.armorById[armor[k]];
    p.armorSetId = null;
    p.skills = k === "head" ? { 1: 1 } : {};
  }
  data.armorSetsById = {};
  data.decorationsById[900] = { id: 900, name: "Test", kind: "armor", slotReq: 1, skills: { 1: 1 } };
  const current: CurrentEquipment = { schema: 1, armor, ownedArmor: [], loadout: {
    weaponType: "", weaponSlots: [], weaponSkills: { 2: 1 }, weaponSet: "", weaponGroup: "",
    placements: [{ piece: "head", slotKind: "armor", slotIndex: 0, slotSizeUsed: 2, decorationId: 900 }],
  } };
  const slots: DisplaySlot[] = [{ piece: "head", kind: "armor", index: 0, size: 2, name: "Head" }];
  expect(currentComparison(current, data, slots)?.skills).toEqual({ 1: 2, 2: 1 });
  current.loadout!.placements.push({ ...current.loadout!.placements[0] });
  expect(currentComparison(current, data, slots)).toBeUndefined();
  current.loadout!.placements.pop();
  current.loadout!.placements[0].slotKind = "weapon";
  expect(currentComparison(current, data, slots)).toBeUndefined();
});
