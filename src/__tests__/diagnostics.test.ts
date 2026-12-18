import { expect, it } from "vitest";
import { diagnose } from "../diagnostics";
import { optimizeBuilds } from "../optimizer";
import { sampleNormalizedData } from "./fixtures/samplePayload";
import type { OptimizeWorkerRequest } from "../types";

it("produces executable rarity, rank and specific armor trials without changing the request", () => {
  const data = structuredClone(sampleNormalizedData);
  const head = data.armorByKind.head[0];
  const request: OptimizeWorkerRequest = { data, desiredSkills: [{ skillId: 1, level: 1 }],
    weaponSkills: { 1: 1 }, allowAlpha: true, allowGamma: true, useAllDecorations: true,
    allowedDecorationIds: [], allowedHeadIds: data.armorByKind.head.filter((p) => p.id !== head.id).map((p) => p.id),
    maxResults: 1, maxRarity: 4, armorRank: "high", armorConstraints: { head: [head.id] },
    charmPool: [{ id: 0, charmId: 0, name: "None", level: 0, rarity: 0, skills: {}, slots: [] }] };
  const before = structuredClone(request);
  const { trials } = diagnose(request, [head.id]);
  expect(trials.some((t) => t.change.kind === "rarity" && t.change.value === 5)).toBe(true);
  expect(trials.some((t) => t.change.kind === "rank" && t.request.armorRank === "all")).toBe(true);
  const included = trials.find((t) => t.change.kind === "include")!;
  expect(included.request.allowedHeadIds).toContain(head.id);
  expect(request).toEqual(before);
  const rarity = trials.find((t) => t.change.kind === "rarity")!;
  expect(optimizeBuilds({ ...rarity.request, maxRarity: 12, armorRank: "all",
    allowedHeadIds: [head.id], armorConstraints: { head: [head.id] } }).results.length).toBeGreaterThan(0);
});
