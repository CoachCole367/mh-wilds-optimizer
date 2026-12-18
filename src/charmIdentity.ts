import type { CharmRank } from "./types";

/** Imported inventory ranks historically use list positions as IDs. Compare their
 * recorded attributes so reordering the library cannot change a saved loadout. */
export function charmIdentity(charm: CharmRank | undefined): string | null {
  if (!charm || charm.id === 0) return null;
  if (charm.id > 0) return `database:${charm.id}`;
  const skills = Object.entries(charm.skills).sort(([a], [b]) => Number(a) - Number(b));
  return `owned:${JSON.stringify([charm.rarity, skills, [...charm.slots].sort(), [...(charm.weaponSlots ?? [])].sort()])}`;
}

export function matchesCurrentCharm(charm: CharmRank, current: { charmId: number | null; charmKey?: string | null }): boolean {
  return current.charmKey !== undefined ? charmIdentity(charm) === current.charmKey : (charm.id || null) === current.charmId;
}
