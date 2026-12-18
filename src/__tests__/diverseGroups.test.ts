import { expect, it } from "vitest";
import { CandidateGroups } from "../optimizer";
import { makeBuildResult } from "./fixtures/samplePayload";
import type { BuildResult, OptimizeWorkerRequest } from "../types";

it("retains different armor sets ahead of equivalent jewel variants across partitions", () => {
  const request = { discovery: "diverse", maxResults: 5 } as OptimizeWorkerRequest;
  const compare = (a: BuildResult, b: BuildResult) => b.defenseMax - a.defenseMax || a.tieKey.localeCompare(b.tieKey);
  const first = makeBuildResult({ defenseMax: 100, tieKey: "first", skillTotals: { 1: 1 } });
  const variants = Array.from({ length: 8 }, (_, i) => ({ ...first, tieKey: "variant-" + i }));
  const other = makeBuildResult({ armor: { ...first.armor, head: 99 }, defenseMax: 90,
    tieKey: "other", skillTotals: { 1: 1 } });
  const left = new CandidateGroups(request, compare);
  const right = new CandidateGroups(request, compare);
  [first, ...variants].forEach((b) => left.consider(b));
  right.consider(other);
  const merged = new CandidateGroups(request, compare);
  [...left.candidates(), ...right.candidates()].forEach((b) => merged.consider(b));
  const results = merged.results([first, ...variants].sort(compare));
  expect(results.some((b) => b.armor.head === 99)).toBe(true);
  expect(results.filter((b) => b.armor.head === first.armor.head)).toHaveLength(1);
});
