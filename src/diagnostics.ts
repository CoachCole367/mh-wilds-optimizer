import { prepareSearchData } from "./optimizer";
import type { ArmorKind, OptimizeWorkerRequest } from "./types";

export type DiagnosticTrial = {
  label: string;
  request: OptimizeWorkerRequest;
  change: { kind: "target"; id: number; level: number } |
    { kind: "quantity"; id: number; copies: number } |
    { kind: "unlock"; slot: ArmorKind } |
    { kind: "missing"; points: number };
};

export function diagnose(request: OptimizeWorkerRequest): { facts: string[]; trials: DiagnosticTrial[] } {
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
  const jewelTrials = new Set<number>();
  for (const target of request.desiredSkills.filter((d) => !d.optional)) {
    const skill = request.data.skillsById[target.skillId];
    const matching = candidates.filter((d) => d.skills[target.skillId] > 0);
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
