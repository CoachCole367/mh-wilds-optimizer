import { expect, it } from "vitest";
import { compareSlotOpportunity, slotOpportunity } from "../objectives";
import type { Decoration } from "../types";

it("counts only individually usable, in-stock typed jewels for remaining targets", () => {
  const jewels: Decoration[] = [
    { id: 1, name: "Armor dual", kind: "armor", slotReq: 2, skills: { 10: 1, 11: 1 } },
    { id: 2, name: "Weapon", kind: "weapon", slotReq: 1, skills: { 12: 1 } },
    { id: 3, name: "Large", kind: "armor", slotReq: 4, skills: { 12: 1 } },
  ];
  const free = [0, 0, 1, 0, 0, 1, 0, 0, 0];
  const needed = new Set([10, 11, 12]);
  expect(slotOpportunity(free, needed, jewels, [], (id) => id === 2 ? 0 : 1))
    .toEqual({ supportedSkills: 2, compatibleTypes: 1 });
  expect(slotOpportunity(free, needed, jewels, [{ decorationId: 1, slotSizeUsed: 2 }], () => 1))
    .toEqual({ supportedSkills: 1, compatibleTypes: 1 });
  expect(compareSlotOpportunity({ supportedSkills: 2, compatibleTypes: 1 }, { supportedSkills: 1, compatibleTypes: 3 })).toBeLessThan(0);
});
