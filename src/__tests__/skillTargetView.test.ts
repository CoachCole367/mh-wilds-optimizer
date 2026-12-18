import { expect, it } from "vitest";
import { desiredTargets, skillChoices } from "../skillTargetView";
import { sampleNormalizedData } from "./fixtures/samplePayload";

it("uses one picker for aliases, favorites and bonus threshold guidance", () => {
  const data = structuredClone(sampleNormalizedData);
  const set = skillChoices(data, [], new Set(), "", "set", 20, { set: "", group: "" });
  expect(set.html).toContain("2 pieces");
  const alias = skillChoices(data, [], new Set(), "  CE  ", "all", 20, { set: "", group: "" });
  expect(alias.html).toContain(`data-add-skill="3"`);
  const favorite = skillChoices(data, [], new Set([3]), "", "favorites", 20, { set: "", group: "" });
  expect(favorite.html).toContain(`data-add-skill="3"`);
});

it("escapes target names and preserves unknown IDs", () => {
  const data = structuredClone(sampleNormalizedData);
  data.skillsById[1].name = "<unsafe>";
  const html = desiredTargets(data, [{ skillId: 1, level: 1 }, { skillId: 999999, level: 1 }], { set: "", group: "" });
  expect(html).toContain("&lt;unsafe&gt;");
  expect(html).toContain("Unavailable skill #999999");
});
