import { expect, it } from "vitest";
import { prepareSearchData } from "../optimizer";
import { sampleNormalizedData } from "./fixtures/samplePayload";
import type { OptimizeWorkerRequest } from "../types";

it("excludes unreviewed future ranks until explicitly released", () => {
  const data = structuredClone(sampleNormalizedData);
  const head = data.armorByKind.head[0];
  head.rank = "master";
  const request: OptimizeWorkerRequest = {
    data, desiredSkills: [{ skillId: 1, level: 1 }], allowAlpha: true, allowGamma: true,
    useAllDecorations: true, allowedDecorationIds: [], maxResults: 5,
    allowedHeadIds: data.armorByKind.head.map((p) => p.id),
  };
  expect(prepareSearchData(request).armorByKind.head.some((p) => p.id === head.id)).toBe(false);
  expect(prepareSearchData({ ...request, releasedArmorIds: [head.id] }).armorByKind.head
    .some((p) => p.id === head.id)).toBe(true);
});
