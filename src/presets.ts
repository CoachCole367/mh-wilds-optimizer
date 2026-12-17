import type { DesiredSkill, NormalizedData } from "./types";

export const weaponTypes = [
  "Great Sword", "Long Sword", "Sword & Shield", "Dual Blades", "Hammer", "Hunting Horn",
  "Lance", "Gunlance", "Switch Axe", "Charge Blade", "Insect Glaive", "Light Bowgun",
  "Heavy Bowgun", "Bow",
] as const;

type Style = "damage" | "balanced" | "comfort";

const weaponFocus: Record<(typeof weaponTypes)[number], [number, number, string]> = {
  "Great Sword": [60, 2, "Faster charge buildup"],
  "Long Sword": [104, 1, "Longer powered states"],
  "Sword & Shield": [117, 1, "Sharpness upkeep"],
  "Dual Blades": [14, 2, "Stamina management"],
  "Hammer": [60, 2, "Faster charge buildup"],
  "Hunting Horn": [29, 2, "Melody support"],
  "Lance": [59, 2, "Guard stability"],
  "Gunlance": [47, 3, "Shelling-oriented damage"],
  "Switch Axe": [104, 2, "Longer powered states"],
  "Charge Blade": [104, 2, "Longer powered states"],
  "Insect Glaive": [104, 2, "Longer powered states"],
  "Light Bowgun": [23, 1, "Rapid fire when supported by the chosen ammo and weapon"],
  "Heavy Bowgun": [69, 1, "Special ammo support"],
  "Bow": [14, 2, "Stamina management"],
};

export function weaponPreset(data: NormalizedData, type: string, style: Style): {
  targets: DesiredSkill[];
  explanation: string;
} {
  const focus = weaponFocus[type as keyof typeof weaponFocus];
  const targets: DesiredSkill[] = [];
  if (style !== "damage")
    targets.push({ skillId: 105, level: style === "comfort" ? 3 : 2 }, { skillId: 102, level: 1 });
  if (style !== "comfort")
    targets.push({ skillId: 57, level: style === "damage" ? 5 : 3, optional: true, weight: 2 },
      { skillId: 144, level: style === "damage" ? 5 : 3, optional: true });
  if (focus) targets.push({ skillId: focus[0], level: focus[1], optional: true, weight: 2 });
  return {
    targets: targets.filter((target) => data.skillsById[target.skillId]?.maxLevel >= target.level),
    explanation: [focus?.[2], "Review weapon slots and innate skills. Target template v1 uses preference utility rather than simulated DPS."].filter(Boolean).join(". "),
  };
}
