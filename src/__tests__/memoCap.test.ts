import { expect, it } from "vitest";
import { memoSetWithCap } from "../optimizer";

it("evicts old memo entries while preserving the configured bound", () => {
  const memo = new Map<string, number>();
  memoSetWithCap(memo, "a", 1, 2);
  memoSetWithCap(memo, "b", 2, 2);
  memoSetWithCap(memo, "c", 3, 2);
  expect([...memo]).toEqual([["b", 2], ["c", 3]]);
  memoSetWithCap(memo, "d", 4, 2);
  expect([...memo]).toEqual([["c", 3], ["d", 4]]);
});
