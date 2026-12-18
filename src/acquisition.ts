import { baseArmorId } from "./upgradeTables";
import type { ArmorPiece } from "./types";
import type { ReviewedMechanics } from "./reviewedMechanics";
import type { CraftingInventory } from "./craftingInventory";

export function acquisitionSteps(pieces: ArmorPiece[], inventory: CraftingInventory,
  mechanics: ReviewedMechanics | undefined, hunterRank: number | undefined, unlocked: string[]) {
  const missing = new Map(pieces.filter((p) => !inventory.ownedArmor.includes(baseArmorId(p)))
    .map((p) => [baseArmorId(p), p.name]));
  const quests = (mechanics?.quests ?? []).flatMap((quest) => {
    const armor = [...new Set(quest.armorIds)].filter((id) => missing.has(id));
    if (!armor.length) return [];
    const access = hunterRank === undefined ? "rank unknown" : hunterRank < quest.minHunterRank
      ? "rank required" : unlocked.includes(quest.id) ? "recorded unlocked" : "unlock unknown";
    return [{ quest, armor: armor.map((id) => missing.get(id)!), access }];
  }).sort((a, b) => Number(b.access === "recorded unlocked") - Number(a.access === "recorded unlocked") ||
    b.armor.length - a.armor.length || a.quest.minHunterRank - b.quest.minHunterRank || a.quest.id.localeCompare(b.quest.id));
  return { missing: [...missing.values()], quests };
}
