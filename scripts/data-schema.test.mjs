import { test } from "node:test";
import assert from "node:assert/strict";
import { compareSchemas, describeSchema } from "./data-schema.mjs";

test("detects nested added, removed and changed fields", () => {
  const before = describeSchema([{ id: 1, slots: [1], old: null }]);
  const after = describeSchema([{ id: "1", slots: [1], extra: true }]);
  const delta = compareSchemas(before, after);
  assert.deepEqual(delta.added, ["$[].extra"]);
  assert.deepEqual(delta.removed, ["$[].old"]);
  assert.deepEqual(delta.changed, ["$[].id"]);
});
test("merges optional and mixed types across array elements", () => {
  assert.deepEqual(describeSchema([{ value: null }, { value: 1 }])["$[].value"], ["null", "number"]);
});
