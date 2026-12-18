import { isSavedBuild, type SavedBuild } from "./buildStorage";
import type { ArmorKind, CharmRank, DecorationPlacement, DesiredSkill, SkillPoints, Slots } from "./types";
import { validTarget } from "./objectives";

const currentKey = "mh-wilds:current-equipment:v1";
const presetKey = "mh-wilds:presets:v1";

export type CurrentLoadout = {
  weaponType: string;
  weaponSlots: Slots;
  weaponSkills: SkillPoints;
  weaponSet: string;
  weaponGroup: string;
  talisman?: CharmRank;
  placements: DecorationPlacement[];
};

export type CurrentEquipment = {
  schema: 1;
  build?: SavedBuild;
  armor: Partial<Record<ArmorKind, number>>;
  ownedArmor: number[];
  loadout?: CurrentLoadout;
  decorationCounts?: Record<number, number>;
  materials?: Record<number, number>;
  zenny?: number;
  unlockedQuests?: string[];
};

export type PlayerPreset = { name: string; weapon: string; targets: DesiredSkill[] };

function validLoadout(loadout: CurrentLoadout): boolean {
  const sizes = (slots: unknown) => Array.isArray(slots) && slots.length <= 3 &&
    slots.every((slot) => Number.isInteger(slot) && slot >= 1 && slot <= 4);
  const points = (v: unknown) => !!v && typeof v === "object" && !Array.isArray(v) &&
    Object.entries(v).every(([id, n]) => Number.isSafeInteger(Number(id)) &&
      Number(id) > 0 && Number.isInteger(n) && n >= 0 && n <= 99);
  const charm = loadout.talisman;
  return typeof loadout.weaponType === "string" && typeof loadout.weaponSet === "string" &&
    typeof loadout.weaponGroup === "string" && sizes(loadout.weaponSlots) && points(loadout.weaponSkills) &&
    (!charm || (typeof charm.name === "string" && Number.isSafeInteger(charm.id) &&
      sizes(charm.slots) && (!charm.weaponSlots || sizes(charm.weaponSlots)) && points(charm.skills))) &&
    Array.isArray(loadout.placements) && loadout.placements.length <= 24 &&
    loadout.placements.every((p) => p && Number.isSafeInteger(p.decorationId) && p.decorationId > 0 &&
      Number.isInteger(p.slotSizeUsed) && p.slotSizeUsed >= 1 && p.slotSizeUsed <= 4 &&
      ["armor", "weapon"].includes(p.slotKind ?? "") &&
      ["head", "chest", "arms", "waist", "legs", "charm", "weapon"].includes(p.piece ?? "") &&
      Number.isInteger(p.slotIndex) && Number(p.slotIndex) >= 0 && Number(p.slotIndex) < 3);
}

export function validCurrent(value: unknown): value is CurrentEquipment {
  if (!value || typeof value !== "object") return false;
  const item = value as CurrentEquipment;
  return item.schema === 1 && (!item.build || isSavedBuild(item.build)) &&
    !!item.armor && typeof item.armor === "object" && !Array.isArray(item.armor) &&
    Object.entries(item.armor).every(([key, id]) => ["head", "chest", "arms", "waist", "legs"].includes(key) &&
      Number.isSafeInteger(id) && Number(id) > 0) &&
    Array.isArray(item.ownedArmor) && item.ownedArmor.length <= 10_000 &&
    item.ownedArmor.every((id) => Number.isSafeInteger(id) && id > 0) &&
    (item.loadout === undefined || (!!item.loadout && validLoadout(item.loadout))) &&
    (item.unlockedQuests === undefined || (Array.isArray(item.unlockedQuests) && item.unlockedQuests.length <= 20_000 &&
      item.unlockedQuests.every((id) => typeof id === "string" && id.length > 0 && id.length <= 500))) &&
    (item.zenny === undefined || (Number.isSafeInteger(item.zenny) && item.zenny >= 0)) &&
    (item.materials === undefined || (!!item.materials && typeof item.materials === "object" &&
      !Array.isArray(item.materials) && Object.entries(item.materials).every(([id, n]) =>
        Number.isSafeInteger(Number(id)) && Number(id) > 0 && Number.isSafeInteger(n) && n >= 0))) &&
    (item.decorationCounts === undefined || (!!item.decorationCounts && typeof item.decorationCounts === "object" &&
      !Array.isArray(item.decorationCounts) && Object.entries(item.decorationCounts).every(([id, copies]) =>
        Number.isSafeInteger(Number(id)) && Number(id) > 0 && Number.isInteger(copies) && copies >= 0 && copies <= 99)));
}

function read(key: string): unknown {
  try { return JSON.parse(localStorage.getItem(key) ?? "null"); }
  catch { return null; }
}

function write(key: string, value: unknown, backup = false): boolean {
  try {
    const previous = localStorage.getItem(key);
    if (backup && previous) localStorage.setItem(key + ":backup", previous);
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch { return false; }
}

export function readCurrent(): CurrentEquipment {
  const item = read(currentKey);
  return validCurrent(item) ? item : { schema: 1, armor: {}, ownedArmor: [] };
}

export function readCurrentBackup(): CurrentEquipment | undefined {
  const backup = read(currentKey + ":backup");
  return validCurrent(backup) ? backup : undefined;
}

export function writeCurrent(item: CurrentEquipment, previous?: CurrentEquipment): boolean {
  if (!previous) return write(currentKey, item, true);
  try {
    localStorage.setItem(currentKey + ":backup", JSON.stringify(previous));
    localStorage.setItem(currentKey, JSON.stringify(item));
    return true;
  } catch { return false; }
}

export function readPresets(): PlayerPreset[] {
  const items = read(presetKey);
  return Array.isArray(items) ? items.filter((entry) =>
    entry && typeof entry.name === "string" && typeof entry.weapon === "string" &&
    Array.isArray(entry.targets) && entry.targets.every((t: DesiredSkill) => t && validTarget(t))) : [];
}

export function writePresets(items: PlayerPreset[]): boolean {
  return write(presetKey, items);
}
