import type { BuildResult, DesiredSkill, OptimizeWorkerRequest, SlotSize, Decoration, DecorationPlacement } from "./types";

export function preferenceValue(target: DesiredSkill, effectiveLevel: number): number {
  const level = Math.max(0, Math.min(Math.floor(effectiveLevel), target.level));
  const base = target.breakpoints
    ? target.breakpoints.slice(0, level).reduce((sum, points) => sum + points, 0)
    : level;
  return base * (target.weight ?? 1);
}

export function validTarget(target: DesiredSkill): boolean {
  return Number.isSafeInteger(target.skillId) && target.skillId > 0 &&
    Number.isInteger(target.level) && target.level >= 1 && target.level <= 99 &&
    (target.optional === undefined || typeof target.optional === "boolean") &&
    (target.weight === undefined ||
      (Number.isInteger(target.weight) && target.weight >= 1 && target.weight <= 10)) &&
    (target.breakpoints === undefined || (Array.isArray(target.breakpoints) &&
      target.breakpoints.length <= 99 &&
      target.breakpoints.every((n) => Number.isInteger(n) && n >= 0 && n <= 100)));
}

export function compareTypedSlots(a: number[], b: number[]): number {
  // Compare remaining counts by level, highest first. Within a level, the
  // total comes first and armor breaks ties with weapon.
  for (let size = 4; size >= 1; size--) {
    const armor = (b[size] ?? 0) - (a[size] ?? 0);
    const weapon = (b[size + 4] ?? 0) - (a[size + 4] ?? 0);
    if (armor + weapon) return armor + weapon;
    if (armor) return armor;
  }
  return 0;
}

export function remainingSlots(
  available: number[],
  placements: BuildResult["placements"],
): number[] {
  const remaining = available.slice();
  for (const p of placements)
    remaining[p.slotSizeUsed + (p.slotKind === "weapon" ? 4 : 0)]--;
  return remaining;
}

export function formatTypedSlots(counts: number[] | undefined): string {
  if (!counts) return "Typed distribution unavailable";
  return ([["Armor", 0], ["Weapon", 4]] as const).map(([kind, offset]) => {
    const sizes: SlotSize[] = [4, 3, 2, 1];
    const text = sizes.filter((n) => counts[offset + n])
      .map((n) => `${counts[offset + n]} × [${n}]`).join(", ");
    return `${kind} ${text || "none"}`;
  }).join(" · ");
}

export type DiscoveryMode = NonNullable<OptimizeWorkerRequest["discovery"]>;
const resistance = ["fire", "water", "ice", "thunder", "dragon"] as const;
export const isResistance = (value: string): value is typeof resistance[number] =>
  resistance.some((key) => key === value);

export type SlotOpportunity = { supportedSkills: number; compatibleTypes: number };

/** Counts distinct still-needed skills and jewel types that fit at least one free socket.
 * This measures individual options, without claiming all options fit simultaneously. */
export function slotOpportunity(
  free: number[], needed: Set<number>, jewels: Decoration[], placements: DecorationPlacement[],
  stock?: (id: number) => number,
): SlotOpportunity {
  if (!needed.size) return { supportedSkills: 0, compatibleTypes: 0 };
  const used = new Map<number, number>();
  for (const p of placements) used.set(p.decorationId, (used.get(p.decorationId) ?? 0) + 1);
  const skills = new Set<number>();
  let compatibleTypes = 0;
  for (const jewel of jewels) {
    if (stock && stock(jewel.id) <= (used.get(jewel.id) ?? 0)) continue;
    const offset = jewel.kind.toLowerCase() === "weapon" ? 4 : 0;
    let fits = false;
    for (let size = jewel.slotReq; size <= 4; size++) if ((free[offset + size] ?? 0) > 0) fits = true;
    if (!fits) continue;
    const supported = Object.keys(jewel.skills).map(Number).filter((id) => needed.has(id) && jewel.skills[id] > 0);
    if (!supported.length) continue;
    compatibleTypes++;
    for (const id of supported) skills.add(id);
  }
  return { supportedSkills: skills.size, compatibleTypes };
}

export function compareSlotOpportunity(a?: SlotOpportunity, b?: SlotOpportunity): number {
  return (b?.supportedSkills ?? 0) - (a?.supportedSkills ?? 0) ||
    (b?.compatibleTypes ?? 0) - (a?.compatibleTypes ?? 0);
}
