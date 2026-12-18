import { expect, it } from "vitest";
import { baseArmorId, upgradeVariants, validUpgradeTable, variantId, type UpgradeTable } from "../upgradeTables";
import { optimizeBuilds } from "../optimizer";
import { sampleNormalizedData } from "./fixtures/samplePayload";
import type { OptimizeWorkerRequest } from "../types";

it("validates provenance, version, rank and unique stages", () => {
  const data = sampleNormalizedData;
  const id = data.armorByKind.head[0].id;
  const table: UpgradeTable = { schema: 1, datasetVersion: data.version,
    source: { title: "Reviewed table", url: "https://example.org/table", revision: "r1", released: true },
    variants: [{ armorId: id, stage: 1, state: "transcended", minHunterRank: 100, defense: 90, slots: [3] }] };
  expect(validUpgradeTable(table, data)).toBe(true);
  expect(validUpgradeTable({ ...table, datasetVersion: "other" }, data)).toBe(false);
  expect(validUpgradeTable({ ...table, source: { ...table.source, url: "javascript:alert(1)" } }, data)).toBe(false);
  expect(validUpgradeTable({ ...table, variants: [...table.variants, ...table.variants] }, data)).toBe(false);
  expect(validUpgradeTable({ ...table, variants: [{ ...table.variants[0], minHunterRank: 99 }] }, data)).toBe(false);
  expect(upgradeVariants(data.armorByKind.head[0], table, 99)).toHaveLength(1);
  const variant = upgradeVariants(data.armorByKind.head[0], table, 100)[1];
  expect(variant).toMatchObject({ id: variantId(id, 1), baseArmorId: id, defenseMax: 90, slots: [3] });
  expect(baseArmorId(variant)).toBe(id);
});

it("searches eligible variants while ownership and replacement use the base item", () => {
  const data = structuredClone(sampleNormalizedData);
  const kinds = ["head", "chest", "arms", "waist", "legs"] as const;
  data.armorSetsById = {};
  for (const k of kinds) {
    const p = data.armorByKind[k][0];
    data.armorByKind[k] = [{ ...p, armorSetId: null, skills: {}, slots: k === "head" ? [1] : [] }];
  }
  const head = data.armorByKind.head[0];
  const table: UpgradeTable = { schema: 1, datasetVersion: data.version,
    source: { title: "Fixture", url: "https://example.org", revision: "1", released: true },
    variants: [{ armorId: head.id, stage: 1, state: "transcended", minHunterRank: 100, defense: 90, slots: [3] }] };
  data.armorByKind.head = upgradeVariants(head, table, 100);
  data.armorByKind.head.forEach((p) => { data.armorById[p.id] = p; });
  data.decorations = [{ id: 900, name: "Large", kind: "armor", slotReq: 3, skills: { 1: 1 } }];
  const armor = Object.fromEntries(kinds.map((k) => [k, data.armorByKind[k][0].id]));
  const request: OptimizeWorkerRequest = { data, desiredSkills: [{ skillId: 1, level: 1 }],
    allowAlpha: true, allowGamma: true, useAllDecorations: true, allowedDecorationIds: [],
    allowedHeadIds: data.armorByKind.head.map((p) => p.id), maxResults: 1, currentArmor: armor,
    onlyOwnedArmor: true, ownedArmorIds: Object.values(armor), sortMode: "replacements",
    currentLoadout: { charmId: null, decorationIds: [900] }, maxEquipmentReplacements: 0,
    charmPool: [{ id: 0, charmId: 0, name: "None", level: 0, rarity: 0, skills: {}, slots: [] }] };
  const result = optimizeBuilds(request).results[0];
  expect(result).toMatchObject({ equipmentReplacements: 0, unownedArmor: 0 });
  expect(result.armor.head).toBe(variantId(head.id, 1));
  expect(optimizeBuilds({ ...request, armorConstraints: { head: [head.id] } }).results).toHaveLength(1);
});
