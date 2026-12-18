import { validTarget } from "./objectives";
import { weaponTypes } from "./presets";
import type { CharmRank, DesiredSkill, NormalizedData, Slots } from "./types";

export type ReviewedMechanics = {
  schema: 1; datasetVersion: string;
  source: { title: string; url: string; revision: string; released: true };
  quests: Array<{ id: string; name: string; status: "permanent" | "event" | "limited";
    minHunterRank: number; armorIds: number[] }>;
  weaponRolls: Array<{ weaponType: string; pairs: Array<{ setId: number | null; groupId: number | null }> }>;
  talismans: Array<{ id: number; name: string; rarity: number; skills: Record<number, number>;
    slots: Slots; weaponSlots?: Slots }>;
  presets: Array<{ weaponType: string; style: "balanced" | "comfort" | "damage"; targets: DesiredSkill[] }>;
};

const key = "mh-wilds:reviewed-mechanics:v1";
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const int = (v: unknown, min: number, max: number): v is number =>
  Number.isSafeInteger(v) && Number(v) >= min && Number(v) <= max;
const text = (v: unknown): v is string => typeof v === "string" && !!v.trim() && v.length <= 500;
const weapon = (v: unknown) => typeof v === "string" && (weaponTypes as readonly string[]).includes(v);

export function validMechanics(value: unknown, data?: NormalizedData): value is ReviewedMechanics {
  if (!record(value) || value.schema !== 1 || !text(value.datasetVersion) ||
      (data && data.version !== value.datasetVersion) || !record(value.source) || value.source.released !== true ||
      !text(value.source.title) || !text(value.source.revision) || !text(value.source.url)) return false;
  try {
    const url = new URL(value.source.url);
    if (url.protocol !== "https:" || url.username || url.password) return false;
  } catch { return false; }
  for (const field of ["quests", "weaponRolls", "talismans", "presets"])
    if (!Array.isArray(value[field]) || value[field].length > 20_000) return false;
  const v = value as unknown as ReviewedMechanics;
  const unique = (keys: (number | string)[]) => new Set(keys).size === keys.length;
  const sets = data && new Set(Object.keys(data.armorSetsById).map(Number));
  const groups = data && new Set(Object.values(data.armorSetsById).map((s) => s.groupBonusId));
  if (!v.quests.every((q) => record(q) && text(q.id) && text(q.name) &&
      ["permanent", "event", "limited"].includes(q.status) && int(q.minHunterRank, 1, 999) &&
      Array.isArray(q.armorIds) && q.armorIds.length > 0 && q.armorIds.every((id) =>
        int(id, 1, 9_000_000) && (!data || !!data.armorById[id])) && unique(q.armorIds)) ||
      !unique(v.quests.map((q) => q.id))) return false;
  if (!v.weaponRolls.every((r) => record(r) && weapon(r.weaponType) && Array.isArray(r.pairs) &&
      r.pairs.length > 0 && r.pairs.every((p) => record(p) &&
        (p.setId === null || (int(p.setId, 1, 9_000_000) && (!sets || sets.has(p.setId)))) &&
        (p.groupId === null || (int(p.groupId, 1, 9_000_000) && (!groups || groups.has(p.groupId)))))) ||
      !unique(v.weaponRolls.map((r) => r.weaponType))) return false;
  const slots = (s: unknown) => Array.isArray(s) && s.length <= 3 && s.every((n) => int(n, 1, 4));
  if (!v.talismans.every((t) => record(t) && int(t.id, 1, 1_000_000) && text(t.name) && int(t.rarity, 1, 12) &&
      slots(t.slots) && (t.weaponSlots === undefined || slots(t.weaponSlots)) && record(t.skills) &&
      Object.entries(t.skills).every(([id, n]) => int(Number(id), 1, 9_000_000) && int(n, 1, 99) &&
        (!data || (!!data.skillsById[Number(id)] && ["armor", "weapon"].includes(data.skillsById[Number(id)].kind) &&
          Number(n) <= data.skillsById[Number(id)].maxLevel)))) || !unique(v.talismans.map((t) => t.id))) return false;
  return v.presets.every((p) => record(p) && weapon(p.weaponType) &&
    ["balanced", "comfort", "damage"].includes(p.style) && Array.isArray(p.targets) && p.targets.length > 0 &&
    p.targets.every((t) => record(t) && validTarget(t) && (!data ||
      (!!data.skillsById[t.skillId] && t.level <= data.skillsById[t.skillId].maxLevel))) &&
    unique(p.targets.map((t) => t.skillId))) &&
    unique(v.presets.map((p) => p.weaponType + ":" + p.style));
}

export function reviewedTalismans(table: ReviewedMechanics): CharmRank[] {
  return table.talismans.map((t) => ({ ...t, id: -1_000_000_000 - t.id, charmId: -1_000_000_000 - t.id,
    level: 0, name: `Reviewed roll: ${t.name}`,
    provenance: { kind: "reviewed", title: table.source.title, url: table.source.url, revision: table.source.revision } }));
}

export function reviewedRollAllowed(table: ReviewedMechanics, weaponType: string, setId: number | null, groupId: number | null): boolean | undefined {
  if (setId === null && groupId === null) return true;
  const row = table.weaponRolls.find((r) => r.weaponType === weaponType);
  if (!row) return undefined;
  return row.pairs.some((p) => (setId === null || p.setId === setId) && (groupId === null || p.groupId === groupId));
}

export function readMechanics(backup = false): ReviewedMechanics | undefined {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key + (backup ? ":backup" : "")) ?? "null");
    return validMechanics(value) ? value : undefined;
  } catch { return undefined; }
}
export function writeMechanics(table: ReviewedMechanics): boolean {
  try {
    const old = localStorage.getItem(key);
    if (old) localStorage.setItem(key + ":backup", old);
    localStorage.setItem(key, JSON.stringify(table));
    return true;
  } catch { return false; }
}

export function questArmorIds(table: ReviewedMechanics, mode: string, hunterRank: number, unlocked: string[], owned: number[]): number[] {
  const ids = new Set<number>(mode === "unlocked" ? owned : []);
  for (const quest of table.quests) {
    if (quest.minHunterRank > hunterRank) continue;
    if (mode === "unlocked" ? !unlocked.includes(quest.id) : quest.status !== mode) continue;
    for (const id of quest.armorIds) ids.add(id);
  }
  return [...ids];
}
