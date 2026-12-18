import { charmIdentity } from "./charmIdentity";
import type { CurrentEquipment } from "./playerEquipment";
import type { DisplaySlot } from "./additionalSkills";
import type { ArmorKind, NormalizedData, SkillPoints } from "./types";
import { computeSetAndGroupBonusSkills } from "./optimizer";

const kinds: ArmorKind[] = ["head", "chest", "arms", "waist", "legs"];

export type CurrentComparison = {
  armor: Partial<Record<ArmorKind, number>>;
  charmId: number | null;
  charmKey: string | null;
  decorationIds: number[];
  skills: SkillPoints;
  inventory?: Record<number, number>;
};

export function currentComparison(
  current: CurrentEquipment, data: NormalizedData, slots: DisplaySlot[],
): CurrentComparison | undefined {
  const loadout = current.loadout;
  if (!loadout || kinds.some((kind) => data.armorById[current.armor[kind] ?? 0]?.kind !== kind)) return undefined;
  const pieces = kinds.map((kind) => data.armorById[current.armor[kind]!]);
  const skills: SkillPoints = {};
  const add = (points: SkillPoints) => {
    for (const [id, n] of Object.entries(points)) skills[Number(id)] = (skills[Number(id)] ?? 0) + n;
  };
  for (const piece of pieces) add(piece.skills);
  add(loadout.weaponSkills);
  if (loadout.talisman) add(loadout.talisman.skills);
  if (loadout.weaponSet && !data.armorSetsById[Number(loadout.weaponSet)]) return undefined;
  if (loadout.weaponGroup && !Object.values(data.armorSetsById).some((s) => s.groupBonusId === Number(loadout.weaponGroup))) return undefined;
  add(computeSetAndGroupBonusSkills(pieces, data.armorSetsById,
    loadout.weaponSet ? { [loadout.weaponSet]: 1 } : {},
    loadout.weaponGroup ? { [loadout.weaponGroup]: 1 } : {}));
  const occupied = new Set<string>();
  for (const placement of loadout.placements) {
    const slot = slots.find((s) => s.piece === placement.piece && s.kind === placement.slotKind && s.index === placement.slotIndex);
    const jewel = data.decorationsById[placement.decorationId];
    const key = JSON.stringify([placement.piece, placement.slotKind, placement.slotIndex]);
    if (!slot || !jewel || occupied.has(key) || jewel.kind.toLowerCase() !== slot.kind ||
        jewel.slotReq > slot.size || placement.slotSizeUsed !== slot.size) return undefined;
    occupied.add(key);
    add(jewel.skills);
  }
  return { armor: { ...current.armor }, charmId: loadout.talisman?.id ?? null, charmKey: charmIdentity(loadout.talisman),
    decorationIds: loadout.placements.map((p) => p.decorationId), skills,
    inventory: current.decorationCounts };
}
