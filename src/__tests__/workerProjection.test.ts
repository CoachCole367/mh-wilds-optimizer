import { expect, it } from "vitest";
import { optimizeBuilds, prepareSearchData, projectWorkerData } from "../optimizer";
import { sampleNormalizedData } from "./fixtures/samplePayload";
import type { OptimizeWorkerRequest } from "../types";

it("projects prepared data without changing solver results or mutating display data", () => {
  const data = structuredClone(sampleNormalizedData);
  const request: OptimizeWorkerRequest = {
    data, desiredSkills: [{ skillId: 1, level: 1 }], allowAlpha: true, allowGamma: true,
    useAllDecorations: true, allowedDecorationIds: [], maxResults: 5,
    allowedHeadIds: data.armorByKind.head.map((p) => p.id),
  };
  const prepared = prepareSearchData(request);
  const projected = projectWorkerData(prepared);
  const original = optimizeBuilds({ ...request, data: prepared, prepared: true });
  const compact = optimizeBuilds({ ...request, data: projected, prepared: true });
  expect(original.results.length).toBeGreaterThan(0);
  expect(compact.results).toEqual(original.results);
  expect(Object.keys(projected.armorById).length).toBeLessThanOrEqual(Object.keys(prepared.armorById).length);
  expect(JSON.stringify(projected).length).toBeLessThan(JSON.stringify(prepared).length);
  expect(data.skills.some((s) => !!s.description || Object.keys(s.rankDescriptions).length > 0)).toBe(true);
});
