import { prepareSearchData } from "./optimizer";
import type { ArmorKind, OptimizeWorkerRequest, Slots } from "./types";

export type DiagnosticTrial = {
  label: string;
  request: OptimizeWorkerRequest;
  change: { kind: "target"; id: number; level: number } |
    { kind: "quantity"; id: number; copies: number } |
    { kind: "unlock"; slot: ArmorKind } |
    { kind: "armor"; slot: ArmorKind; id: number } |
    { kind: "include"; id: number } |
    { kind: "rarity"; value: number } |
    { kind: "rank"; value: string } |
    { kind: "weapon"; slots: Slots; set: string; group: string } |
    { kind: "missing"; points: number };
};

export function diagnose(request: OptimizeWorkerRequest, excluded: number[] = []): { facts: string[]; trials: DiagnosticTrial[] } {
  const prepared = prepareSearchData(request);
  const enforced = request.decorationCounts;
  const candidates = request.data.decorations.filter((d) =>
    request.useAllDecorations || request.allowedDecorationIds.includes(d.id));
  const facts: string[] = [];
  const trials: DiagnosticTrial[] = [];
  for (const key of Object.keys(prepared.armorByKind) as ArmorKind[]) {
    if (!prepared.armorByKind[key].length) facts.push(`No ${key} pieces pass the active equipment filters.`);
    if (request.armorConstraints?.[key]) {
      const armorConstraints = { ...request.armorConstraints };
      delete armorConstraints[key];
      trials.push({ label: `Unlock ${key}`, request: { ...request, armorConstraints }, change: { kind: "unlock", slot: key } });
    }
  }
  if (request.maxRarity && request.maxRarity < 12) {
    const value = request.maxRarity + 1;
    trials.unshift({ label: `Allow rarity ${value} armor`, request: { ...request, maxRarity: value },
      change: { kind: "rarity", value } });
  }
  if (request.armorRank && request.armorRank !== "all")
    trials.push({ label: "Allow all armor ranks", request: { ...request, armorRank: "all" },
      change: { kind: "rank", value: "all" } });
  for (const slot of Object.keys(request.armorConstraints ?? {}) as ArmorKind[]) {
    const locked = new Set(request.armorConstraints?.[slot] ?? []);
    const choices = new Map<number, typeof request.data.armorByKind[typeof slot][number]>();
    for (const piece of request.data.armorByKind[slot]) {
      const id = piece.baseArmorId ?? piece.id;
      if (locked.has(id) || locked.has(piece.id) || (!request.allowAlpha && piece.isAlpha) ||
          (!request.allowGamma && piece.isGamma) || (request.maxRarity && piece.rarity > request.maxRarity) ||
          (request.armorRank && request.armorRank !== "all" && piece.rank !== request.armorRank) ||
          (request.onlyOwnedArmor && !request.ownedArmorIds?.includes(id))) continue;
      if (!choices.has(id)) choices.set(id, piece);
    }
    const relevance = (piece: (typeof choices extends Map<number, infer P> ? P : never)) =>
      request.desiredSkills.reduce((n, t) => n + Math.min(t.level, piece.skills[t.skillId] ?? 0), 0);
    const ranked = [...choices].sort((a, b) => relevance(b[1]) - relevance(a[1]) ||
      b[1].defenseMax - a[1].defenseMax || a[0] - b[0]).slice(0, 2);
    for (const [id, piece] of ranked)
      trials.push({ label: `Lock ${piece.name} in ${slot}`,
        request: { ...request, armorConstraints: { ...request.armorConstraints, [slot]: [id] } },
        change: { kind: "armor", slot, id } });
  }
  for (const id of excluded.slice(0, 3)) {
    const piece = request.data.armorById[id];
    if (!piece) continue;
    const variants = Object.values(request.data.armorById).filter((p) => (p.baseArmorId ?? p.id) === id);
    const kind = piece.kind;
    const data = { ...request.data, armorByKind: { ...request.data.armorByKind,
      [kind]: [...request.data.armorByKind[kind], ...variants] } };
    trials.push({ label: `Include ${piece.name}`, request: { ...request, data,
      allowedHeadIds: kind === "head" ? [...request.allowedHeadIds, ...variants.map((p) => p.id)] : request.allowedHeadIds },
      change: { kind: "include", id } });
  }
  const jewelTrials = new Set<number>();
  for (const target of request.desiredSkills.filter((d) => !d.optional)) {
    const skill = request.data.skillsById[target.skillId];
    if (!skill) { facts.push(`Unknown skill #${target.skillId}.`); continue; }
    if (target.level > skill.maxLevel) facts.push(`${skill.name} exceeds its level cap of ${skill.maxLevel}.`);
    const matching = candidates.filter((d) => d.skills[target.skillId] > 0);
    if (enforced && matching.length && matching.every((d) => !(enforced[d.id] > 0)))
      facts.push(`No selected owned jewel copies provide ${skill.name}.`);
    const hasProvider = (request.weaponSkills?.[target.skillId] ?? 0) > 0 ||
      (request.charmPool ?? request.data.charmRanks).some((c) => c.skills[target.skillId] > 0) ||
      Object.values(prepared.armorByKind).some((pieces) => pieces.some((p) => p.skills[target.skillId] > 0)) ||
      Object.values(request.data.armorSetsById).some((set) =>
        [...set.bonusRanks, ...set.groupBonusRanks].some((rank) => rank.skills[target.skillId] > 0));
    if (!hasProvider && !matching.some((d) => !enforced || (enforced[d.id] ?? 0) > 0))
      facts.push(`${skill.name} has no provider among eligible innate skills, bonuses, or available jewels.`);
    if (skill.kind === "weapon" && matching.length && !request.weaponSlots?.length &&
      !(request.charmPool ?? request.data.charmRanks).some((c) => c.weaponSlots?.length))
      facts.push(`${skill.name} cannot use jewels without weapon-type sockets.`);
    if (target.level === 1 && request.desiredSkills.length > 1)
      trials.push({ label: `Remove ${skill.name} requirement`,
        request: { ...request, desiredSkills: request.desiredSkills.filter((d) => d.skillId !== target.skillId) },
        change: { kind: "target", id: target.skillId, level: 0 } });
    if (target.level > 1)
      trials.push({ label: `${skill.name} to level ${target.level - 1}`,
        request: { ...request, desiredSkills: request.desiredSkills.map((d) => d.skillId === target.skillId ? { ...d, level: d.level - 1 } : d) },
        change: { kind: "target", id: target.skillId, level: target.level - 1 } });
    if (enforced) for (const jewel of matching) {
      const copies = (enforced[jewel.id] ?? 0) + 1;
      if (copies > 99 || jewelTrials.has(jewel.id)) continue;
      jewelTrials.add(jewel.id);
      trials.push({ label: `Record one more ${jewel.name}`,
        request: { ...request, decorationCounts: { ...enforced, [jewel.id]: copies } },
        change: { kind: "quantity", id: jewel.id, copies } });
    }
  }
  const points = (request.maxMissingPoints ?? 0) + 1;
  if (points <= 12) trials.unshift({ label: `Allow ${points} missing required level(s)`,
    request: { ...request, includeNearMissResults: true, maxMissingPoints: points },
    change: { kind: "missing", points } });
  return { facts, trials };
}
