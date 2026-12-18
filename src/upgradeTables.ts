import type { ArmorPiece, NormalizedData, Slots } from "./types";

export type UpgradeTable = {
  schema: 1;
  datasetVersion: string;
  source: { title: string; url: string; revision: string; released: true };
  variants: Array<{
    armorId: number; stage: number; state: "upgraded" | "transcended";
    minHunterRank: number; defense: number; slots: Slots;
  }>;
};

const storageKey = "mh-wilds:reviewed-upgrades:v1";
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const integer = (v: unknown, min: number, max: number): v is number =>
  Number.isSafeInteger(v) && Number(v) >= min && Number(v) <= max;

export function validUpgradeTable(input: unknown, data?: NormalizedData): input is UpgradeTable {
  if (!object(input) || input.schema !== 1 || typeof input.datasetVersion !== "string" || !input.datasetVersion ||
      !object(input.source) || input.source.released !== true ||
      ![input.source.title, input.source.url, input.source.revision].every((v) => typeof v === "string" && !!v.trim() && v.length <= 500) ||
      !Array.isArray(input.variants) || input.variants.length < 1 || input.variants.length > 100_000) return false;
  try {
    const url = new URL(String(input.source.url));
    if (url.protocol !== "https:" || url.username || url.password) return false;
  } catch { return false; }
  if (data && input.datasetVersion !== data.version) return false;
  const seen = new Set<string>();
  for (const v of input.variants) {
    if (!object(v) || !integer(v.armorId, 1, 9_000_000) || !integer(v.stage, 1, 99) ||
        !["upgraded", "transcended"].includes(String(v.state)) || !integer(v.minHunterRank, 1, 999) ||
        (v.state === "transcended" && Number(v.minHunterRank) < 100) ||
        !integer(v.defense, 0, 999) || !Array.isArray(v.slots) || v.slots.length > 3 ||
        !v.slots.every((s) => integer(s, 1, 4)) || (data && !data.armorById[v.armorId])) return false;
    const key = `${v.armorId}:${v.stage}`;
    if (seen.has(key)) return false;
    seen.add(key);
    if (data && data.armorById[variantId(v.armorId, v.stage)]) return false;
  }
  return true;
}

export function variantId(armorId: number, stage: number): number {
  return 1_000_000_000 + armorId * 100 + stage;
}

export function baseArmorId(piece: ArmorPiece): number {
  return piece.baseArmorId ?? piece.id;
}

export function upgradeVariants(piece: ArmorPiece, table: UpgradeTable, hunterRank: number, variants = table.variants): ArmorPiece[] {
  return [{ ...piece, defenseMax: piece.defenseBase, upgradeState: "base" }, ...variants
    .filter((v) => v.armorId === piece.id && v.minHunterRank <= hunterRank)
    .sort((a, b) => a.stage - b.stage)
    .map((v): ArmorPiece => ({
      ...piece, id: variantId(piece.id, v.stage), baseArmorId: piece.id,
      defenseMax: v.defense, slots: [...v.slots], upgradeState: "verified",
      upgradeSource: { state: v.state, stage: v.stage, minHunterRank: v.minHunterRank,
        title: table.source.title, url: table.source.url, revision: table.source.revision },
    }))];
}

export function readUpgradeTable(backup = false): UpgradeTable | undefined {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(storageKey + (backup ? ":backup" : "")) ?? "null");
    return validUpgradeTable(value) ? value : undefined;
  } catch { return undefined; }
}

export function writeUpgradeTable(table: UpgradeTable): boolean {
  try {
    const old = localStorage.getItem(storageKey);
    if (old) localStorage.setItem(storageKey + ":backup", old);
    localStorage.setItem(storageKey, JSON.stringify(table));
    return true;
  } catch { return false; }
}
