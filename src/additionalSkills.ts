import type { BuildResult, DecorationPlacement, NormalizedData, SkillPoints, SlotSize } from "./types";

export type DisplaySlot = {
  piece: NonNullable<DecorationPlacement["piece"]>;
  name: string;
  kind: NonNullable<DecorationPlacement["slotKind"]>;
  index: number;
  size: SlotSize;
};

export function pieceSlots(build: BuildResult, data: NormalizedData): DisplaySlot[] {
  const armorKinds = ["head", "chest", "arms", "waist", "legs"] as const;
  const slots: DisplaySlot[] = [];
  const add = (piece: DisplaySlot["piece"], kind: DisplaySlot["kind"], name: string, sizes: SlotSize[] = []) =>
    sizes.forEach((size, index) => slots.push({ piece, kind, name, index, size }));
  for (const kind of armorKinds) {
    const item = build.armorPieces?.[kind] ?? data.armorById[build.armor[kind]];
    if (item) add(kind, "armor", item.name, item.slots);
  }
  add("charm", "armor", build.charmName, build.charmSlots);
  add("charm", "weapon", build.charmName, build.equippedCharm?.weaponSlots);
  add("weapon", "weapon", "Equipped weapon", build.weaponSlots);
  return slots;
}

export function placementAt(placements: DecorationPlacement[], slot: DisplaySlot) {
  return placements.find((p) => p.piece === slot.piece && p.slotKind === slot.kind && p.slotIndex === slot.index);
}

export type AdditionalOutcome = { gains: SkillPoints; placements: DecorationPlacement[] };

export function findAdditionalSkills(
  build: BuildResult, data: NormalizedData, allowed: Set<number>,
  quantities?: Record<number, number>, budget = 12_000,
): { outcomes: AdditionalOutcome[]; exhaustive: boolean } {
  const slots = pieceSlots(build, data).filter((slot) => !placementAt(build.placements, slot));
  const stock = quantities && { ...quantities };
  if (stock) for (const p of build.placements) {
    stock[p.decorationId] = (stock[p.decorationId] ?? 0) - 1;
    if (stock[p.decorationId] < 0) return { outcomes: [], exhaustive: true };
  }
  const current: SkillPoints = {};
  const placements: DecorationPlacement[] = [];
  const retained = new Map<string, AdditionalOutcome>();
  const options = slots.map((slot) => data.decorations.filter((deco) =>
    allowed.has(deco.id) && deco.kind === slot.kind && deco.slotReq <= slot.size &&
    (!stock || stock[deco.id] > 0)).sort((a, b) => a.id - b.id));
  let visits = 0;
  let incomplete = false;
  const score = (gains: SkillPoints) => Object.values(gains).reduce((sum, n) => sum + n, 0);
  function record(): void {
    const gains = Object.fromEntries(Object.entries(current).flatMap(([id, count]) => {
      const skillId = Number(id);
      const n = Math.min(count, (data.skillsById[skillId]?.maxLevel ?? 0) - (build.skillTotals[skillId] ?? 0));
      return n > 0 ? [[skillId, n]] : [];
    }));
    const points = score(gains);
    if (!points) return;
    for (const key of ["combo", ...Object.keys(gains)]) {
      const held = retained.get(key);
      const better = !held || (key !== "combo" && gains[Number(key)] > held.gains[Number(key)]) ||
        ((key === "combo" || gains[Number(key)] === held.gains[Number(key)]) &&
          (points > score(held.gains) || (points === score(held.gains) && placements.length < held.placements.length)));
      if (better) retained.set(key, { gains, placements: placements.slice() });
    }
  }
  function search(index: number): void {
    if (visits++ >= budget) {
      incomplete = true;
      return;
    }
    if (index === slots.length) {
      record();
      return;
    }
    search(index + 1);
    if (incomplete) return;
    const slot = slots[index];
    for (const deco of options[index]) {
      if (stock && stock[deco.id] <= 0) continue;
      if (!Object.entries(deco.skills).some(([id, amount]) => amount > 0 &&
        (build.skillTotals[Number(id)] ?? 0) + (current[Number(id)] ?? 0) < (data.skillsById[Number(id)]?.maxLevel ?? 0))) continue;
      for (const [id, amount] of Object.entries(deco.skills))
        current[Number(id)] = (current[Number(id)] ?? 0) + amount;
      if (stock) stock[deco.id]--;
      placements.push({ decorationId: deco.id, piece: slot.piece, slotKind: slot.kind, slotIndex: slot.index, slotSizeUsed: slot.size });
      search(index + 1);
      placements.pop();
      if (stock) stock[deco.id]++;
      for (const [id, amount] of Object.entries(deco.skills)) current[Number(id)] -= amount;
      if (incomplete) break;
    }
  }
  // Seed one legal jewel at a time so bounded searches still cover both slot types.
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i];
    for (const deco of options[i]) {
      Object.assign(current, deco.skills);
      placements.push({ decorationId: deco.id, piece: slot.piece, slotKind: slot.kind, slotIndex: slot.index, slotSizeUsed: slot.size });
      record();
      placements.pop();
      for (const id of Object.keys(deco.skills)) delete current[Number(id)];
    }
  }
  search(0);
  const outcomes = [...new Set(retained.values())].filter((outcome, index, all) =>
    all.findIndex((other) => JSON.stringify(other.placements) === JSON.stringify(outcome.placements)) === index);
  return { outcomes, exhaustive: !incomplete };
}
