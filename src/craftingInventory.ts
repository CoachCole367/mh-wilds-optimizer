import type { ArmorPiece } from "./types";

export type CraftingInventory = {
  ownedArmor: number[];
  materials?: Record<number, number>;
  zenny?: number;
};

export function craftingAvailability(piece: ArmorPiece, inventory: CraftingInventory): "owned" | "materials-ready" | "short" | "unknown" {
  if (inventory.ownedArmor.includes(piece.baseArmorId ?? piece.id)) return "owned";
  const recipe = piece.crafting;
  if (!recipe || inventory.materials === undefined || inventory.zenny === undefined) return "unknown";
  const quantities = new Map<number, number>();
  for (const material of recipe.materials) quantities.set(material.id, (quantities.get(material.id) ?? 0) + material.quantity);
  return inventory.zenny >= recipe.zenny && [...quantities].every(([id, n]) => (inventory.materials![id] ?? 0) >= n)
    ? "materials-ready" : "short";
}

export function craftingRequirements(pieces: ArmorPiece[], inventory: CraftingInventory) {
  const owned = new Set(inventory.ownedArmor);
  const materials = new Map<number, { id: number; name: string; quantity: number }>();
  let zenny = 0, unknown = 0;
  for (const piece of pieces) {
    if (owned.has(piece.baseArmorId ?? piece.id)) continue;
    if (!piece.crafting) { unknown++; continue; }
    zenny += piece.crafting.zenny;
    for (const item of piece.crafting.materials) {
      const prior = materials.get(item.id);
      materials.set(item.id, { ...item, quantity: (prior?.quantity ?? 0) + item.quantity });
    }
  }
  return { zenny, unknown, zennyShort: inventory.zenny === undefined ? undefined : Math.max(0, zenny - inventory.zenny),
    materials: [...materials.values()].map((m) => ({ ...m,
      short: inventory.materials === undefined ? undefined : Math.max(0, m.quantity - (inventory.materials[m.id] ?? 0)) })) };
}
