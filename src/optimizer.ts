import { matchesCurrentCharm } from "./charmIdentity";
import { compareSlotOpportunity, compareTypedSlots, isResistance, preferenceValue, remainingSlots, slotOpportunity, validTarget } from "./objectives";
import type {
  ArmorKind,
  ArmorPiece,
  ArmorSetBonusRank,
  BuildResult,
  CharmRank,
  Decoration,
  DecorationPlacement,
  OptimizeWorkerRequest,
  OptimizeWorkerProgress,
  OptimizeWorkerResponse,
  SkillPoints,
  SlotSize,
  WorkerStats,
  WeaponSetBonusPieces,
} from "./types";
import { normalizeWeaponSetBonusPieces } from "./weaponSetBonus";

const ARMOR_ORDER: ArmorKind[] = ["head", "chest", "arms", "waist", "legs"];
const MIN_DECORATION_MEMO_ENTRIES = 20_000;
const BASE_DECORATION_MEMO_ENTRIES = 100_000;
const MIN_SET_BONUS_MEMO_ENTRIES = 6_000;
const BASE_SET_BONUS_MEMO_ENTRIES = 30_000;

type SkillIndexById = Record<number, number>;

type DecorationData = {
  bySkill: Record<number, Decoration[]>;
  byId: Record<number, Decoration>;
};

type DecorationUpperBound = Record<number, [0, number, number, number, number]>;
type DecorationTotalUpperBound = [0, number, number, number, number];
type SlotCountVector = [0, number, number, number, number];

type CharmEvalData = {
  charm: CharmRank;
  requestedLevels: number[];
  slotCounts: SlotCountVector;
  slotCapacity: number;
  weaponSlotCounts: SlotCountVector;
};

type OptimizeProgressPayload = Omit<
  OptimizeWorkerProgress,
  "type" | "workerIndex"
>;

type SetBonusProvider = {
  setId: number;
  thresholds: Array<{ pieces: number; level: number }>;
};

type SetPieceCounts = Record<string, number>;

function resolveDecorationMemoLimit(
  skillCount: number,
  includeNearMissResults: boolean,
): number {
  const pressureScale = includeNearMissResults ? 0.7 : 1;
  const skillScale = Math.min(1, 8 / Math.max(1, skillCount));
  return Math.max(
    MIN_DECORATION_MEMO_ENTRIES,
    Math.floor(BASE_DECORATION_MEMO_ENTRIES * pressureScale * skillScale),
  );
}

function resolveSetBonusMemoLimit(
  skillCount: number,
  includeNearMissResults: boolean,
): number {
  const pressureScale = includeNearMissResults ? 0.8 : 1;
  const skillScale = Math.min(1, 8 / Math.max(1, skillCount));
  return Math.max(
    MIN_SET_BONUS_MEMO_ENTRIES,
    Math.floor(BASE_SET_BONUS_MEMO_ENTRIES * pressureScale * skillScale),
  );
}

export function memoSetWithCap<T>(
  memo: Map<string, T>,
  key: string,
  value: T,
  maxEntries: number,
): void {
  if (maxEntries > 0) {
    while (memo.size >= maxEntries) {
      const oldestKey = memo.keys().next().value;
      if (oldestKey === undefined) {
        break;
      }
      memo.delete(oldestKey);
    }
  }
  memo.set(key, value);
}

function buildDecorationUpperBounds(
  decorationData: DecorationData,
  requestedSkillIds: number[],
): DecorationUpperBound {
  const bySkill: DecorationUpperBound = {};
  for (const skillId of requestedSkillIds) {
    const maxGainBySlot: [0, number, number, number, number] = [0, 0, 0, 0, 0];
    const candidates = decorationData.bySkill[skillId] ?? [];
    for (const decoration of candidates) {
      const gain = decoration.skills[skillId] ?? 0;
      if (gain <= 0) {
        continue;
      }
      for (let slotSize = decoration.slotReq; slotSize <= 4; slotSize += 1) {
        if (gain > maxGainBySlot[slotSize as SlotSize]) {
          maxGainBySlot[slotSize as SlotSize] = gain;
        }
      }
    }
    bySkill[skillId] = maxGainBySlot;
  }
  return bySkill;
}

function buildDecorationTotalUpperBound(
  decorationData: DecorationData,
  requestedSkillIds: number[],
): DecorationTotalUpperBound {
  const maxTotalGainBySlot: DecorationTotalUpperBound = [0, 0, 0, 0, 0];
  const seenDecorationIds = new Set<number>();

  for (const skillId of requestedSkillIds) {
    for (const decoration of decorationData.bySkill[skillId] ?? []) {
      if (seenDecorationIds.has(decoration.id)) {
        continue;
      }
      seenDecorationIds.add(decoration.id);
      let totalRequestedGain = 0;
      for (const requestedSkillId of requestedSkillIds) {
        const gain = decoration.skills[requestedSkillId] ?? 0;
        if (gain > 0) {
          totalRequestedGain += gain;
        }
      }
      if (totalRequestedGain <= 0) {
        continue;
      }
      for (let slotSize = decoration.slotReq; slotSize <= 4; slotSize += 1) {
        const slot = slotSize as SlotSize;
        if (totalRequestedGain > maxTotalGainBySlot[slot]) {
          maxTotalGainBySlot[slot] = totalRequestedGain;
        }
      }
    }
  }

  return maxTotalGainBySlot;
}

function nowMs(): number {
  if (typeof performance !== "undefined") {
    return performance.now();
  }
  return Date.now();
}

function addSkillPoints(target: SkillPoints, source: SkillPoints): void {
  for (const key in source) {
    const skillId = Number(key);
    const value = source[skillId] ?? 0;
    if (value === 0) {
      continue;
    }
    target[skillId] = (target[skillId] ?? 0) + value;
  }
}

function cloneSkillPoints(points: SkillPoints): SkillPoints {
  return { ...points };
}

function hasRequestedIntersection(
  skills: SkillPoints,
  requestedSkillIds: number[],
): boolean {
  for (const skillId of requestedSkillIds) {
    if ((skills[skillId] ?? 0) > 0) {
      return true;
    }
  }
  return false;
}

function armorAllowed(
  piece: ArmorPiece,
  allowAlpha: boolean,
  allowGamma: boolean,
): boolean {
  if (piece.isAlpha && !allowAlpha) {
    return false;
  }
  if (piece.isGamma && !allowGamma) {
    return false;
  }
  return true;
}

function sortedSlotsDesc(slots: number[]): number[] {
  return [...slots].sort((a, b) => b - a);
}

function slotsAtLeast(a: number[], b: number[]): boolean {
  if (a.length < b.length) {
    return false;
  }
  const sortedA = sortedSlotsDesc(a);
  const sortedB = sortedSlotsDesc(b);
  for (let i = 0; i < sortedB.length; i += 1) {
    if ((sortedA[i] ?? 0) < (sortedB[i] ?? 0)) {
      return false;
    }
  }
  return true;
}

function slotsStrictlyBetter(a: number[], b: number[]): boolean {
  const sortedA = sortedSlotsDesc(a);
  const sortedB = sortedSlotsDesc(b);
  if (sortedA.length > sortedB.length) {
    return true;
  }
  for (let i = 0; i < sortedB.length; i += 1) {
    const valueA = sortedA[i] ?? 0;
    const valueB = sortedB[i] ?? 0;
    if (valueA > valueB) {
      return true;
    }
  }
  return false;
}

function dominatesArmor(
  a: ArmorPiece,
  b: ArmorPiece,
  requestedSkillIds: number[],
  relevantSetIds: Set<number>,
): boolean {
  const aRelevant = a.armorSetId !== null && relevantSetIds.has(a.armorSetId);
  const bRelevant = b.armorSetId !== null && relevantSetIds.has(b.armorSetId);
  if ((aRelevant || bRelevant) && a.armorSetId !== b.armorSetId) {
    return false;
  }

  let strictlyBetter = false;
  if (
    a.defenseBase < b.defenseBase ||
    Object.keys(a.resist).some(
      (k) =>
        a.resist[k as keyof typeof a.resist] <
        b.resist[k as keyof typeof b.resist],
    )
  )
    return false;

  if (a.defenseMax < b.defenseMax) {
    return false;
  }
  if (a.defenseMax > b.defenseMax) {
    strictlyBetter = true;
  }

  if (!slotsAtLeast(a.slots, b.slots)) {
    return false;
  }
  if (slotsStrictlyBetter(a.slots, b.slots)) {
    strictlyBetter = true;
  }

  for (const skillId of requestedSkillIds) {
    const aSkill = a.skills[skillId] ?? 0;
    const bSkill = b.skills[skillId] ?? 0;
    // Extra requested points are penalized; unequal totals are not dominance.
    if (aSkill !== bSkill) {
      return false;
    }
    if (aSkill > bSkill) {
      strictlyBetter = true;
    }
  }

  return strictlyBetter;
}

function pruneDominatedArmor(
  pieces: ArmorPiece[],
  requestedSkillIds: number[],
  relevantSetIds: Set<number>,
): ArmorPiece[] {
  if (pieces.length <= 1) {
    return pieces;
  }
  const kept: ArmorPiece[] = [];
  for (let i = 0; i < pieces.length; i += 1) {
    const candidate = pieces[i];
    let dominated = false;
    for (let j = 0; j < pieces.length; j += 1) {
      if (i === j) {
        continue;
      }
      if (
        dominatesArmor(pieces[j], candidate, requestedSkillIds, relevantSetIds)
      ) {
        dominated = true;
        break;
      }
    }
    if (!dominated) {
      kept.push(candidate);
    }
  }
  kept.sort((a, b) => a.id - b.id);
  return kept;
}

function collectSetAndGroupBonusSkillIds(
  armorSetsById: OptimizeWorkerRequest["data"]["armorSetsById"],
): Set<number> {
  const skillIds = new Set<number>();
  for (const key in armorSetsById) {
    const armorSet = armorSetsById[Number(key)];
    const ranks = [...armorSet.bonusRanks, ...armorSet.groupBonusRanks];
    for (const rank of ranks) {
      for (const skillKey in rank.skills) {
        const skillId = Number(skillKey);
        if ((rank.skills[skillId] ?? 0) > 0) {
          skillIds.add(skillId);
        }
      }
    }
  }
  return skillIds;
}

function collectRelevantSetIdsForRequestedSkills(
  armorSetsById: OptimizeWorkerRequest["data"]["armorSetsById"],
  requestedSkillIds: number[],
): Set<number> {
  const requested = new Set(requestedSkillIds);
  const setIds = new Set<number>();
  for (const key in armorSetsById) {
    const setId = Number(key);
    const armorSet = armorSetsById[setId];
    const ranks = [...armorSet.bonusRanks, ...armorSet.groupBonusRanks];
    let matches = false;
    for (const rank of ranks) {
      for (const skillKey in rank.skills) {
        const skillId = Number(skillKey);
        if (requested.has(skillId) && (rank.skills[skillId] ?? 0) > 0) {
          matches = true;
          break;
        }
      }
      if (matches) {
        break;
      }
    }
    if (matches) {
      setIds.add(setId);
    }
  }
  return setIds;
}

function dominatesCharm(
  a: CharmRank,
  b: CharmRank,
  requestedSkillIds: number[],
): boolean {
  if (!slotsAtLeast(a.weaponSlots ?? [], b.weaponSlots ?? [])) return false;
  let strictlyBetter = false;
  for (const skillId of requestedSkillIds) {
    const aSkill = a.skills[skillId] ?? 0;
    const bSkill = b.skills[skillId] ?? 0;
    if (aSkill !== bSkill) {
      return false;
    }
    if (aSkill > bSkill) {
      strictlyBetter = true;
    }
  }

  if (!slotsAtLeast(a.slots, b.slots)) {
    return false;
  }
  if (slotsStrictlyBetter(a.slots, b.slots)) {
    strictlyBetter = true;
  }

  return strictlyBetter;
}

function pruneDominatedCharms(
  charms: CharmRank[],
  requestedSkillIds: number[],
): CharmRank[] {
  if (charms.length <= 1) {
    return charms;
  }
  const kept: CharmRank[] = [];
  for (let i = 0; i < charms.length; i += 1) {
    const candidate = charms[i];
    let dominated = false;
    for (let j = 0; j < charms.length; j += 1) {
      if (i === j) {
        continue;
      }
      if (dominatesCharm(charms[j], candidate, requestedSkillIds)) {
        dominated = true;
        break;
      }
    }
    if (!dominated) {
      kept.push(candidate);
    }
  }
  kept.sort((a, b) => a.id - b.id);
  return kept;
}

function buildSkillIndexById(skillIds: number[]): SkillIndexById {
  const indexById: SkillIndexById = {};
  for (let i = 0; i < skillIds.length; i += 1) {
    indexById[skillIds[i]] = i;
  }
  return indexById;
}

function mapRequestedSkillLevels(
  skillIds: number[],
  points: SkillPoints,
): number[] {
  return skillIds.map((skillId) => points[skillId] ?? 0);
}

function slotCountsFromSlots(slots: number[]): SlotCountVector {
  const slotCounts: SlotCountVector = [0, 0, 0, 0, 0];
  for (const slot of slots) {
    if (slot >= 1 && slot <= 4) {
      slotCounts[slot] += 1;
    }
  }
  return slotCounts;
}

function sumDeficits(deficits: number[]): number {
  let total = 0;
  for (const value of deficits) {
    if (value > 0) {
      total += value;
    }
  }
  return total;
}

function mostUrgentSkillIndex(
  deficits: number[],
  skillIds: number[],
  decorationData: DecorationData,
): number {
  let bestIndex = -1;
  let bestCandidateCount = Number.POSITIVE_INFINITY;
  let bestDeficit = 0;
  for (let i = 0; i < deficits.length; i += 1) {
    const deficit = deficits[i];
    if (deficit <= 0) {
      continue;
    }
    const candidates = decorationData.bySkill[skillIds[i]] ?? [];
    const candidateCount = candidates.length;
    if (
      candidateCount < bestCandidateCount ||
      (candidateCount === bestCandidateCount && deficit > bestDeficit)
    ) {
      bestCandidateCount = candidateCount;
      bestDeficit = deficit;
      bestIndex = i;
    }
  }
  return bestIndex;
}

function buildDecorationData(
  allDecorations: Decoration[],
  requestedSkillIds: number[],
  useAllDecorations: boolean,
  allowedDecorationIds: number[],
): DecorationData {
  const requestedSkillSet = new Set(requestedSkillIds);
  const allowedSet = new Set(allowedDecorationIds);
  const bySkill: Record<number, Decoration[]> = {};
  const byId: Record<number, Decoration> = {};
  const coverageByDecorationId: Record<number, number> = {};

  for (const skillId of requestedSkillIds) {
    bySkill[skillId] = [];
  }

  for (const decoration of allDecorations) {
    if (!["armor", "weapon"].includes(decoration.kind.toLowerCase())) continue;
    if (!useAllDecorations && !allowedSet.has(decoration.id)) {
      continue;
    }
    if (!hasRequestedIntersection(decoration.skills, requestedSkillIds)) {
      continue;
    }
    byId[decoration.id] = decoration;
    let coverage = 0;
    for (const skillId of requestedSkillSet) {
      if ((decoration.skills[skillId] ?? 0) > 0) {
        bySkill[skillId].push(decoration);
        coverage += 1;
      }
    }
    coverageByDecorationId[decoration.id] = coverage;
  }

  for (const skillId of requestedSkillIds) {
    bySkill[skillId].sort((a, b) => {
      const gainA = a.skills[skillId] ?? 0;
      const gainB = b.skills[skillId] ?? 0;
      if (gainA !== gainB) {
        return gainB - gainA;
      }
      const coverageA = coverageByDecorationId[a.id] ?? 0;
      const coverageB = coverageByDecorationId[b.id] ?? 0;
      if (coverageA !== coverageB) {
        return coverageB - coverageA;
      }
      if (a.slotReq !== b.slotReq) {
        return a.slotReq - b.slotReq;
      }
      return a.id - b.id;
    });
  }

  return { bySkill, byId };
}

function findSmallestFittingSlot(
  slotCounts: number[],
  slotReq: SlotSize,
): SlotSize | null {
  for (let slot = slotReq; slot <= 4; slot += 1) {
    const slotSize = slot as SlotSize;
    if (slotCounts[slotSize] > 0) {
      return slotSize;
    }
  }
  return null;
}

function assignDecorations(
  skillIds: number[],
  deficits: number[],
  slotCounts: number[],
  maxRemainingMissing: number,
  decorationData: DecorationData,
  decorationTotalUpperBound: number[],
  memo: Map<string, DecorationPlacement[] | null>,
  memoMaxEntries: number,
  inventory: number[] | undefined,
  preferred: number[],
  preferences: (OptimizeWorkerRequest["desiredSkills"][number] | undefined)[],
  decorationIndices: Map<number, number>,
  stats: WorkerStats,
  typedSlots: boolean,
  reusable?: number[],
  replacementBudget?: number,
  preferReuse = false,
): DecorationPlacement[] | null {
  if (replacementBudget !== undefined && replacementBudget < 0) return null;
  const totalDeficit = sumDeficits(deficits);
  if (totalDeficit === 0 && !preferred.some((n) => n > 0)) return [];
  const stockKey = inventory?.join(",") ?? "";
  const key =
    maxRemainingMissing +
    "|" +
    deficits.join(",") + "|" + slotCounts.join(",") +
    "|" +
    stockKey +
    "|" +
    preferred.join(",") + "|" + (reusable?.join(",") ?? "") + "|" + (replacementBudget ?? "") + "|" + Number(preferReuse);
  if (memo.has(key)) {
    stats.memoHits!++;
    return memo.get(key) ?? null;
  }
  stats.memoMisses!++;
  const remember = (value: DecorationPlacement[] | null) => {
    if (memo.size >= memoMaxEntries) stats.memoEvictions!++;
    memoSetWithCap(memo, key, value, memoMaxEntries);
  };
  let optimistic = 0;
  for (let slot = 1; slot <= 8; slot++)
    optimistic += slotCounts[slot] * decorationTotalUpperBound[slot];
  if (optimistic + maxRemainingMissing < totalDeficit) {
    remember(null);
    return null;
  }
  const requiredUrgent = mostUrgentSkillIndex(
    deficits,
    skillIds,
    decorationData,
  );
  const urgent =
    requiredUrgent >= 0
      ? requiredUrgent
      : mostUrgentSkillIndex(
          preferred.map((n) => Math.max(0, n)),
          skillIds,
          decorationData,
        );
  if (urgent < 0) return [];
  let best: DecorationPlacement[] | null =
    totalDeficit <= maxRemainingMissing ? [] : null;
  // Missing points can be allocated to any target, including an unfillable skill.
  if (requiredUrgent < 0 || deficits[urgent] <= maxRemainingMissing) {
    const next = deficits.slice(),
      nextPreferred = preferred.slice();
    if (requiredUrgent < 0) nextPreferred[urgent] = 0;
    else next[urgent] = 0;
    best = assignDecorations(
      skillIds,
      next,
      slotCounts,
      maxRemainingMissing - (requiredUrgent < 0 ? 0 : deficits[urgent]),
      decorationData,
      decorationTotalUpperBound,
      memo,
      memoMaxEntries,
      inventory,
      nextPreferred,
      preferences,
      decorationIndices,
      stats,
      typedSlots,
      reusable,
      replacementBudget,
      preferReuse,
    );
  }
  function cost(
    items: DecorationPlacement[],
  ): [number, number, number, number, number, string] {
    const gained = skillIds.map(() => 0);
    let used = 0;
    for (const item of items) {
      used += item.slotSizeUsed;
      const deco = decorationData.byId[item.decorationId];
      skillIds.forEach((id, i) => (gained[i] += deco.skills[id] ?? 0));
    }
    let newCopies = 0;
    if (preferReuse && reusable) {
      const usedCopies = new Map<number, number>();
      for (const item of items) {
        const index = decorationIndices.get(item.decorationId)!;
        const used = (usedCopies.get(index) ?? 0) + 1;
        usedCopies.set(index, used);
        if (used > reusable[index]) newCopies++;
      }
    }
    return [
      deficits.reduce((sum, n, i) => sum + Math.max(0, n - gained[i]), 0),
      -preferred.reduce(
        (sum, n, i) => {
          const target = preferences[i];
          if (n <= 0 || !target) return sum;
          return sum + preferenceValue(target, target.level - n + gained[i]) -
            preferenceValue(target, target.level - n);
        },
        0,
      ),
      preferReuse ? newCopies : 0,
      used,
      deficits.reduce(
        (sum, n, i) =>
          sum + (preferred[i] < 0 ? Math.max(0, gained[i] - n) : 0),
        0,
      ),
      items
        .map((p) => p.decorationId + ":" + p.slotSizeUsed + ":" + p.slotKind)
        .sort()
        .join(","),
    ];
  }
  function opportunity(items: DecorationPlacement[]) {
    const needed = new Set<number>();
    for (let i = 0; i < skillIds.length; i++) {
      const gained = items.reduce((n, p) => n + (decorationData.byId[p.decorationId].skills[skillIds[i]] ?? 0), 0);
      if (Math.max(deficits[i], preferred[i]) > gained) needed.add(skillIds[i]);
    }
    if (!needed.size) return undefined;
    return slotOpportunity(remainingSlots(slotCounts, items), needed, Object.values(decorationData.byId), items,
      inventory ? (id) => inventory[decorationIndices.get(id)!] : undefined);
  }
  function better(a: DecorationPlacement[], b: DecorationPlacement[]): boolean {
    const x = cost(a),
      y = cost(b);
    for (let i = 0; i < 5; i++) {
      if (i === 3 && typedSlots) {
        const opportunityDifference = compareSlotOpportunity(opportunity(a), opportunity(b));
        if (opportunityDifference) return opportunityDifference < 0;
        const difference = compareTypedSlots(remainingSlots(slotCounts, a), remainingSlots(slotCounts, b));
        if (difference) return difference < 0;
      }
      if (x[i] !== y[i]) return (x[i] as number) < (y[i] as number);
    }
    return x[5] < y[5];
  }
  for (const deco of decorationData.bySkill[skillIds[urgent]] ?? []) {
    const index = decorationIndices.get(deco.id)!;
    if (inventory && inventory[index] <= 0) continue;
    const offset = deco.kind.toLowerCase() === "weapon" ? 4 : 0;
    const slot = findSmallestFittingSlot(
      offset ? [0, ...slotCounts.slice(5, 9)] : slotCounts,
      deco.slotReq,
    );
    if (slot === null) continue;
    const next = deficits.map((n, i) =>
      Math.max(0, n - (deco.skills[skillIds[i]] ?? 0)),
    );
    const nextSlots = slotCounts.slice();
    nextSlots[slot + offset] -= 1;
    if (inventory) inventory[index]--;
    const reused = !!reusable && reusable[index] > 0;
    if (reused) reusable![index]--;
    const sub = assignDecorations(
      skillIds,
      next,
      nextSlots,
      maxRemainingMissing,
      decorationData,
      decorationTotalUpperBound,
      memo,
      memoMaxEntries,
      inventory,
      preferred.map((n, i) =>
        n < 0 ? -1 : Math.max(0, n - (deco.skills[skillIds[i]] ?? 0)),
      ),
      preferences,
      decorationIndices,
      stats,
      typedSlots,
      reusable,
      replacementBudget === undefined ? undefined : replacementBudget - Number(!reused),
      preferReuse,
    );
    if (inventory) inventory[index]++;
    if (reused) reusable![index]++;
    if (sub !== null) {
      const candidate = [
        {
          decorationId: deco.id,
          slotSizeUsed: slot,
          slotKind: offset ? ("weapon" as const) : ("armor" as const),
        },
        ...sub,
      ];
      if (best === null || better(candidate, best)) best = candidate;
    }
  }
  remember(best);
  return best;
}

function buildArmorSetPieceCounts(armorPieces: ArmorPiece[]): SetPieceCounts {
  const counts: SetPieceCounts = {};
  for (const piece of armorPieces) {
    if (piece.armorSetId === null) {
      continue;
    }
    const setId = String(piece.armorSetId);
    counts[setId] = (counts[setId] ?? 0) + 1;
  }
  return counts;
}

function mergeArmorAndWeaponSetPieceCounts(
  armorSetCounts: SetPieceCounts,
  weaponSetBonusPieces: WeaponSetBonusPieces,
): SetPieceCounts {
  const merged: SetPieceCounts = { ...armorSetCounts };
  for (const [setId, rawCount] of Object.entries(weaponSetBonusPieces)) {
    const count = Math.floor(Number(rawCount));
    if (!setId || !Number.isFinite(count) || count <= 0) {
      continue;
    }
    merged[setId] = (merged[setId] ?? 0) + count;
  }
  return merged;
}

function accumulateBonusRanks(
  target: SkillPoints,
  ranks: ArmorSetBonusRank[],
  pieceCount: number,
): void {
  const bestBySkill: SkillPoints = {};
  for (const rank of ranks) {
    if (pieceCount < rank.pieces) {
      continue;
    }
    for (const key in rank.skills) {
      const skillId = Number(key);
      const level = rank.skills[skillId] ?? 0;
      if (level <= 0) {
        continue;
      }
      if ((bestBySkill[skillId] ?? 0) < level) {
        bestBySkill[skillId] = level;
      }
    }
  }
  addSkillPoints(target, bestBySkill);
}

export function computeSetAndGroupBonusSkills(
  armorPieces: ArmorPiece[],
  armorSetsById: OptimizeWorkerRequest["data"]["armorSetsById"],
  weaponSetBonusPieces: WeaponSetBonusPieces,
  weaponGroups?: Record<string, number>,
): SkillPoints {
  const setCounts = mergeArmorAndWeaponSetPieceCounts(
    buildArmorSetPieceCounts(armorPieces),
    weaponSetBonusPieces,
  );
  const groupCounts: Record<number, number> = {};
  const groupRanksById: Record<number, ArmorSetBonusRank[]> = {};

  // A weapon set roll never contributes to its associated group roll.
  const groupSourceCounts = buildArmorSetPieceCounts(armorPieces);
  for (const key in groupSourceCounts) {
    const setId = Number(key);
    const armorSet = armorSetsById[setId];
    if (!armorSet || armorSet.groupBonusId === null) {
      continue;
    }
    const groupId = armorSet.groupBonusId;
    groupCounts[groupId] =
      (groupCounts[groupId] ?? 0) + (groupSourceCounts[key] ?? 0);
    const existingRanks = groupRanksById[groupId];
    if (
      !existingRanks ||
      existingRanks.length < armorSet.groupBonusRanks.length
    ) {
      groupRanksById[groupId] = armorSet.groupBonusRanks;
    }
  }

  for (const [id, n] of Object.entries(weaponGroups ?? {})) {
    const groupId = Number(id);
    const provider = Object.values(armorSetsById).find(
      (s) => s.groupBonusId === groupId,
    );
    if (provider && n > 0) {
      groupCounts[groupId] = (groupCounts[groupId] ?? 0) + Math.min(1, n);
      groupRanksById[groupId] = provider.groupBonusRanks;
    }
  }
  const bonusSkills: SkillPoints = {};
  const bonusCounts = new Map<string, number>();
  const bonusRanks = new Map<string, ArmorSetBonusRank[]>();
  for (const key in setCounts) {
    const armorSet = armorSetsById[Number(key)];
    if (!armorSet || !armorSet.bonusRanks.length) continue;
    // Alpha, beta and gamma variants can share the same set bonus ID.
    const id = armorSet.bonusId === null ? `set:${key}` : `bonus:${armorSet.bonusId}`;
    bonusCounts.set(id, (bonusCounts.get(id) ?? 0) + setCounts[key]);
    bonusRanks.set(id, [...(bonusRanks.get(id) ?? []), ...armorSet.bonusRanks]);
  }
  for (const [id, count] of bonusCounts)
    accumulateBonusRanks(bonusSkills, bonusRanks.get(id) ?? [], count);

  for (const key in groupCounts) {
    const groupId = Number(key);
    const ranks = groupRanksById[groupId] ?? [];
    accumulateBonusRanks(bonusSkills, ranks, groupCounts[groupId]);
  }

  return bonusSkills;
}

function computeRequestedSetBonusUpperBound(
  skillIds: number[],
  armorSetsById: OptimizeWorkerRequest["data"]["armorSetsById"],
): number[] {
  const contributionBuckets: number[][] = skillIds.map(() => []);

  for (const key in armorSetsById) {
    const armorSet = armorSetsById[Number(key)];
    const ranks = [...armorSet.bonusRanks, ...armorSet.groupBonusRanks];
    for (const rank of ranks) {
      for (let i = 0; i < skillIds.length; i += 1) {
        const amount = rank.skills[skillIds[i]] ?? 0;
        if (amount > 0) {
          contributionBuckets[i].push(amount);
        }
      }
    }
  }

  return contributionBuckets.map((bucket) => {
    return bucket.reduce((sum, value) => sum + value, 0);
  });
}

export function buildTieKey(
  armor: Record<ArmorKind, number>,
  charmRankId: number,
  placements: DecorationPlacement[],
): string {
  const placementBits = placements
    .map((placement) => `${placement.slotSizeUsed}-${placement.decorationId}`)
    .sort()
    .join(",");
  return `${armor.head}|${armor.chest}|${armor.arms}|${armor.waist}|${armor.legs}|${charmRankId}|${placementBits}`;
}

export function compareBuildResults(a: BuildResult, b: BuildResult): number {
  const aMissing = a.missingRequestedPoints ?? 0;
  const bMissing = b.missingRequestedPoints ?? 0;
  if (aMissing !== bMissing) {
    return aMissing - bMissing;
  }
  if ((a.optionalSkillPoints ?? 0) !== (b.optionalSkillPoints ?? 0))
    return (b.optionalSkillPoints ?? 0) - (a.optionalSkillPoints ?? 0);
  if (a.defenseMax !== b.defenseMax) {
    return b.defenseMax - a.defenseMax;
  }
  if (a.leftoverSlotCapacity !== b.leftoverSlotCapacity) {
    return b.leftoverSlotCapacity - a.leftoverSlotCapacity;
  }
  if (a.wastedRequestedPoints !== b.wastedRequestedPoints) {
    return a.wastedRequestedPoints - b.wastedRequestedPoints;
  }
  if (a.defenseBase !== b.defenseBase) {
    return b.defenseBase - a.defenseBase;
  }
  return a.tieKey.localeCompare(b.tieKey);
}

export function compareForMode(
  a: BuildResult,
  b: BuildResult,
  mode: OptimizeWorkerRequest["sortMode"] = "defense",
): number {
  const missing =
    (a.missingRequestedPoints ?? 0) - (b.missingRequestedPoints ?? 0);
  if (missing) return missing;
  const preferred = (b.optionalSkillPoints ?? 0) - (a.optionalSkillPoints ?? 0);
  if (preferred) return preferred;
  if (mode === "slots") {
    const opportunity = compareSlotOpportunity(a.slotOpportunity, b.slotOpportunity);
    if (opportunity) return opportunity;
  }
  if (mode === "slots" && a.freeSlots && b.freeSlots) {
    const difference = compareTypedSlots(a.freeSlots, b.freeSlots);
    if (difference) return difference;
  }
  if (mode === "slots" && a.leftoverSlotCapacity !== b.leftoverSlotCapacity)
    return b.leftoverSlotCapacity - a.leftoverSlotCapacity;
  if (mode === "replacements") {
    const difference = (a.equipmentReplacements ?? a.armorReplacements ?? 0) - (b.equipmentReplacements ?? b.armorReplacements ?? 0);
    if (difference) return difference;
  }
  if (mode === "ownership" && a.unownedArmor !== b.unownedArmor)
    return (a.unownedArmor ?? 0) - (b.unownedArmor ?? 0);
  if (
    mode && isResistance(mode) &&
    a.resist[mode] !== b.resist[mode]
  )
    return b.resist[mode] - a.resist[mode];
  return compareBuildResults(a, b);
}

function filterArmor(
  request: OptimizeWorkerRequest,
  kind: ArmorKind,
): ArmorPiece[] {
  const ids = request.armorConstraints?.[kind];
  const owned = request.onlyOwnedArmor ? new Set(request.ownedArmorIds ?? []) : null;
  return request.data.armorByKind[kind]
    .filter(
      (p) =>
        (p.rank === "low" || p.rank === "high" || request.releasedArmorIds?.includes(p.baseArmorId ?? p.id)) &&
        armorAllowed(p, request.allowAlpha, request.allowGamma) &&
        (!ids || ids.includes(p.id) || (p.baseArmorId !== undefined && ids.includes(p.baseArmorId))) &&
        (!owned || owned.has(p.baseArmorId ?? p.id)) &&
        (!request.availableArmorIds || request.availableArmorIds.includes(p.id) || (p.baseArmorId !== undefined && request.availableArmorIds.includes(p.baseArmorId))) &&
        (!request.maxRarity || p.rarity <= request.maxRarity) &&
        (!request.armorRank ||
          request.armorRank === "all" ||
          p.rank === request.armorRank),
    )
    .map((p) =>
      request.armorUpgradeMode === "base"
        ? { ...p, defenseMax: p.defenseBase, upgradeState: "base" as const }
        : p,
    );
}

/** Prepare globally before sharding, so worker count cannot change the candidate pool. */
export function prepareSearchData(
  request: OptimizeWorkerRequest,
): NormalizedSearchData {
  const requestedIds = request.desiredSkills.map((s) => s.skillId);
  const relevant = collectRelevantSetIdsForRequestedSkills(
    request.data.armorSetsById,
    requestedIds,
  );
  const armorByKind = { ...request.data.armorByKind };
  const armorById = { ...request.data.armorById };
  for (const kind of ARMOR_ORDER) {
    const filtered = filterArmor(request, kind);
    armorByKind[kind] = (preserveArmorVariants(request) ? filtered :
      pruneDominatedArmor(filtered, requestedIds, relevant)).sort(
      (a, b) =>
        b.defenseMax - a.defenseMax ||
        b.slots.reduce((n, s) => n + s, 0) -
          a.slots.reduce((n, s) => n + s, 0) ||
        a.id - b.id,
    );
    for (const piece of armorByKind[kind]) armorById[piece.id] = piece;
  }
  return { ...request.data, armorByKind, armorById };
}
/** Keep only searchable armor and solver-relevant skill metadata in worker messages.
 * The full display dataset remains on the main thread.
 */
export function projectWorkerData(data: NormalizedSearchData): NormalizedSearchData {
  const armorById = Object.fromEntries(ARMOR_ORDER.flatMap((kind) =>
    data.armorByKind[kind].map((piece) => [piece.id, piece])));
  const skills = data.skills.map((skill) => ({ ...skill, description: "", rankDescriptions: {} }));
  const skillsById = Object.fromEntries(Object.entries(data.skillsById).map(([id, skill]) =>
    [id, { ...skill, description: "", rankDescriptions: {} }]));
  return { ...data, armorById, skills, skillsById };
}

function preserveArmorVariants(request: OptimizeWorkerRequest): boolean {
  return !!request.currentArmor || !!request.ownedArmorIds || !!request.craftingBudget ||
    request.maxReplacements !== undefined || request.discovery === "diverse";
}

type NormalizedSearchData = OptimizeWorkerRequest["data"];

function locatePlacements(result: BuildResult, pieces: ArmorPiece[]): void {
  const slots: Array<{
    piece: ArmorKind | "charm" | "weapon";
    slotIndex: number;
    size: SlotSize;
    kind: "armor" | "weapon";
    used: boolean;
  }> = pieces.flatMap((p) =>
    p.slots.map((size, slotIndex) => ({
      piece: p.kind,
      slotIndex,
      size,
      kind: "armor" as const,
      used: false,
    })),
  );
  result.charmSlots.forEach((size, slotIndex) =>
    slots.push({ piece: "charm", slotIndex, size, kind: "armor", used: false }),
  );
  result.equippedCharm?.weaponSlots?.forEach((size, slotIndex) =>
    slots.push({
      piece: "charm",
      slotIndex,
      size,
      kind: "weapon",
      used: false,
    }),
  );
  result.weaponSlots?.forEach((size, slotIndex) =>
    slots.push({
      piece: "weapon",
      slotIndex,
      size,
      kind: "weapon",
      used: false,
    }),
  );
  for (const placement of result.placements) {
    const slot = slots.find(
      (s) =>
        !s.used &&
        s.size === placement.slotSizeUsed &&
        s.kind === (placement.slotKind ?? "armor"),
    );
    if (!slot) throw new Error("Invalid decoration assignment.");
    slot.used = true;
    placement.piece = slot.piece;
    placement.slotIndex = slot.slotIndex;
  }
}

function tryInsertResult(
  results: BuildResult[],
  candidate: BuildResult,
  maxResults: number,
  compare = compareBuildResults,
): void {
  if (maxResults <= 0) return;
  let low = 0,
    high = results.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (compare(candidate, results[mid]) < 0) high = mid;
    else low = mid + 1;
  }
  if (low >= maxResults) return;
  results.splice(low, 0, candidate);
  if (results.length > maxResults) results.pop();
}
type ObjectiveComparator = (a: BuildResult, b: BuildResult) => number;

/** Retain representatives during enumeration. Top representative per key
 * can be merged from any partition using the same comparator. */
export class CandidateGroups {
  private readonly categories: {
    name: string;
    compare: ObjectiveComparator;
    best?: BuildResult;
  }[] = [];
  private readonly charms = new Map<number, BuildResult>();
  private readonly bonuses = new Map<string, BuildResult>();
  private readonly gear = new Map<string, BuildResult>();

  private gearKey(build: BuildResult): string {
    return ARMOR_ORDER.map((kind) => build.armor[kind]).join("|");
  }

  private readonly request: OptimizeWorkerRequest;
  private readonly compare: ObjectiveComparator;

  constructor(request: OptimizeWorkerRequest, compare: ObjectiveComparator) {
    this.request = request;
    this.compare = compare;
    if (request.discovery !== "diverse") return;
    const missing = (a: BuildResult, b: BuildResult) =>
      (a.missingRequestedPoints ?? 0) - (b.missingRequestedPoints ?? 0);
    const category = (name: string, metric: ObjectiveComparator) => ({
      name,
      compare: (a: BuildResult, b: BuildResult) => missing(a, b) || metric(a, b) || compare(a, b),
    });
    this.categories = [
      category("Highest equipment defense", (a, b) => b.defenseMax - a.defenseMax),
      category("Most flexible fitted build", (a, b) => compareSlotOpportunity(a.slotOpportunity, b.slotOpportunity) || compareTypedSlots(a.freeSlots ?? [], b.freeSlots ?? [])),
      category("Best preference score", (a, b) => (b.optionalSkillPoints ?? 0) - (a.optionalSkillPoints ?? 0)),
    ];
    const sort = request.sortMode;
    if (sort && isResistance(sort))
      this.categories.push(category(`Highest ${sort} resistance`, (a, b) => b.resist[sort] - a.resist[sort]));
    if (request.currentArmor)
      this.categories.push(category("Fewest equipment replacements", (a, b) => (a.equipmentReplacements ?? a.armorReplacements ?? 0) - (b.equipmentReplacements ?? b.armorReplacements ?? 0)));
    if (request.ownedArmorIds)
      this.categories.push(category("Most owned armor pieces", (a, b) => (a.unownedArmor ?? 0) - (b.unownedArmor ?? 0)));
  }

  bestForCharm(id: number): BuildResult | undefined {
    return this.charms.get(id);
  }

  consider(candidate: BuildResult): boolean {
    if (!this.request.discovery || this.request.discovery === "strict") return false;
    let retained = this.retain(this.charms, candidate.charmRankId, candidate,
      this.request.discovery === "talisman" ? this.request.charmPool?.length ?? this.request.maxResults : this.request.maxResults);
    if (this.request.discovery === "diverse") {
      retained = this.retain(this.gear, this.gearKey(candidate), candidate, this.request.maxResults) || retained;
      if (candidate.bonusSignature)
        retained = this.retain(this.bonuses, candidate.bonusSignature, candidate, this.request.maxResults) || retained;
    }
    for (const category of this.categories) {
      if (category.best && category.compare(candidate, category.best) >= 0) continue;
      category.best = candidate;
      retained = true;
    }
    return retained;
  }

  private retain<Key>(group: Map<Key, BuildResult>, key: Key, candidate: BuildResult, limit: number): boolean {
    const existing = group.get(key);
    if (existing && this.compare(candidate, existing) >= 0) return false;
    if (!existing && group.size >= limit) {
      let worst: [Key, BuildResult] | undefined;
      for (const entry of group)
        if (!worst || this.compare(entry[1], worst[1]) > 0) worst = entry;
      if (!worst || this.compare(candidate, worst[1]) >= 0) return false;
      group.delete(worst[0]);
    }
    group.set(key, candidate);
    return true;
  }

  candidates(): BuildResult[] {
    return [...this.charms.values(), ...this.bonuses.values(), ...this.gear.values(),
      ...this.categories.flatMap((category) => category.best ? [category.best] : [])];
  }

  results(ranked: BuildResult[]): BuildResult[] {
    if (this.request.discovery === "talisman")
      return [...this.charms.values()].sort(this.compare)
        .map((build) => ({ ...build, category: "Best retained build for this talisman" }));
    const result = new Map<string, BuildResult>();
    const add = (build: BuildResult | undefined, category: string) => {
      if (build && result.size < this.request.maxResults && !result.has(build.tieKey))
        result.set(build.tieKey, { ...build, category });
    };
    add(ranked[0], "Best fit");
    this.categories.forEach((category) => add(category.best, category.name));
    const charms = [...this.charms.values()].sort(this.compare);
    const bonuses = [...this.bonuses.values()].sort(this.compare);
    const gear = [...this.gear.values()].sort(this.compare);
    for (let i = 0; i < Math.max(charms.length, bonuses.length, gear.length); i++) {
      add(gear[i], "Alternative armor set");
      add(charms[i], "Alternative talisman");
      add(bonuses[i], "Alternative active bonuses");
    }
    // Equivalent skill and slot outcomes can differ only in jewel placement.
    const signature = (b: BuildResult) => JSON.stringify([this.gearKey(b), b.charmRankId,
      Object.entries(b.skillTotals).sort(([a], [c]) => Number(a) - Number(c)), b.freeSlots ?? []]);
    const seen = new Set([...result.values()].map(signature));
    ranked.forEach((build) => {
      const key = signature(build);
      if (!seen.has(key)) { add(build, "Ranked variant"); seen.add(key); }
    });
    return [...result.values()];
  }
}

function wouldInsertResult(
  results: BuildResult[],
  candidate: BuildResult,
  maxResults: number,
  compare = compareBuildResults,
): boolean {
  return (
    maxResults > 0 &&
    (results.length < maxResults ||
      compare(candidate, results[results.length - 1]) < 0)
  );
}

function toRequestedTargets(
  desiredSkills: OptimizeWorkerRequest["desiredSkills"],
  skillIds: number[],
): number[] {
  const byId: Record<number, number> = {};
  for (const desired of desiredSkills) {
    if (desired.level > 0 && !desired.optional) {
      byId[desired.skillId] = desired.level;
    }
  }
  return skillIds.map((skillId) => byId[skillId] ?? 0);
}

function buildMaxSkillByKind(
  armorByKind: Record<ArmorKind, ArmorPiece[]>,
  skillIds: number[],
): Record<ArmorKind, number[]> {
  const maxByKind: Record<ArmorKind, number[]> = {
    head: skillIds.map(() => 0),
    chest: skillIds.map(() => 0),
    arms: skillIds.map(() => 0),
    waist: skillIds.map(() => 0),
    legs: skillIds.map(() => 0),
  };
  for (const kind of ARMOR_ORDER) {
    for (const piece of armorByKind[kind]) {
      for (let i = 0; i < skillIds.length; i += 1) {
        const value = piece.skills[skillIds[i]] ?? 0;
        if (value > maxByKind[kind][i]) {
          maxByKind[kind][i] = value;
        }
      }
    }
  }
  return maxByKind;
}

function buildMaxCharmContribution(
  charms: CharmRank[],
  skillIds: number[],
): number[] {
  const maxBySkill = skillIds.map(() => 0);
  for (const charm of charms) {
    for (let i = 0; i < skillIds.length; i += 1) {
      const value = charm.skills[skillIds[i]] ?? 0;
      if (value > maxBySkill[i]) {
        maxBySkill[i] = value;
      }
    }
  }
  return maxBySkill;
}

function buildRemainingSkillUpperBounds(
  maxByKind: Record<ArmorKind, number[]>,
  skillIds: number[],
): number[][] {
  const upperBounds: number[][] = [];
  for (let i = 0; i <= ARMOR_ORDER.length; i += 1) {
    upperBounds.push(skillIds.map(() => 0));
  }
  for (let i = ARMOR_ORDER.length - 1; i >= 0; i -= 1) {
    const kind = ARMOR_ORDER[i];
    for (let s = 0; s < skillIds.length; s += 1) {
      upperBounds[i][s] = upperBounds[i + 1][s] + maxByKind[kind][s];
    }
  }
  return upperBounds;
}

function buildSetBonusProvidersBySkill(
  armorSetsById: OptimizeWorkerRequest["data"]["armorSetsById"],
  requestedSkillIds: number[],
): Record<number, SetBonusProvider[]> {
  const requested = new Set(requestedSkillIds);
  const providersBySkill: Record<number, SetBonusProvider[]> = {};

  for (const skillId of requestedSkillIds) {
    providersBySkill[skillId] = [];
  }

  for (const key in armorSetsById) {
    const setId = Number(key);
    const armorSet = armorSetsById[setId];
    if (armorSet.bonusRanks.length === 0) {
      continue;
    }

    const thresholdsBySkill: Record<
      number,
      Array<{ pieces: number; level: number }>
    > = {};
    for (const rank of armorSet.bonusRanks) {
      for (const skillKey in rank.skills) {
        const skillId = Number(skillKey);
        if (!requested.has(skillId)) {
          continue;
        }
        const level = rank.skills[skillId] ?? 0;
        if (level <= 0) {
          continue;
        }
        if (!thresholdsBySkill[skillId]) {
          thresholdsBySkill[skillId] = [];
        }
        thresholdsBySkill[skillId].push({ pieces: rank.pieces, level });
      }
    }

    for (const skillIdKey in thresholdsBySkill) {
      const skillId = Number(skillIdKey);
      const thresholds = thresholdsBySkill[skillId].sort(
        (a, b) => a.pieces - b.pieces,
      );
      providersBySkill[skillId].push({ setId, thresholds });
    }
  }

  return providersBySkill;
}

export function optimizeBuilds(
  request: OptimizeWorkerRequest,
  workerIndex = 0,
  onProgress?: (progress: OptimizeProgressPayload) => void,
): OptimizeWorkerResponse {
  if (request.maxEquipmentReplacements !== undefined &&
      (!request.currentLoadout || ARMOR_ORDER.some((kind) => request.currentArmor?.[kind] === undefined)))
    throw new Error("Equipment replacement limits require a complete recorded loadout.");
  const startedAt = nowMs();
  const stats: WorkerStats = {
    branchesVisited: 0,
    prunedByBound: 0,
    completedArmorCombos: 0,
    feasibleBuilds: 0,
    durationMs: 0,
    memoHits: 0,
    memoMisses: 0,
    memoEvictions: 0,
  };

  const desiredById = new Map<number, number>();
  const includeNearMissResults = request.includeNearMissResults === true;
  const maxMissingPoints = includeNearMissResults
    ? Math.max(1, Math.min(12, Math.floor(request.maxMissingPoints ?? 2)))
    : 0;
  for (const desired of request.desiredSkills) {
    if (desired.level > 0 && !desired.optional) {
      desiredById.set(desired.skillId, desired.level);
    }
  }
  const requestedSkillIds = [
    ...new Set([
      ...desiredById.keys(),
      ...request.desiredSkills.filter((s) => s.optional).map((s) => s.skillId),
    ]),
  ].sort((a, b) => a - b);
  const compare = (a: BuildResult, b: BuildResult) =>
    compareForMode(a, b, request.sortMode);
  if (requestedSkillIds.length === 0 || request.desiredSkills.some((target) =>
    !validTarget(target) || !request.data.skillsById[target.skillId] ||
    target.level > request.data.skillsById[target.skillId].maxLevel)) {
    stats.durationMs = nowMs() - startedAt;
    return {
      workerIndex,
      results: [],
      stats,
      error: "Choose at least one valid target within its skill level cap.",
    };
  }
  const requestedWeaponSetBonusPieces = normalizeWeaponSetBonusPieces(
    request.weaponSetBonusPieces,
  );
  const weaponSetBonusSetIds = Object.keys(
    requestedWeaponSetBonusPieces,
  ).filter((setId) => !!setId);
  const weaponSetBonusCandidateSetIdSet = new Set<string>(weaponSetBonusSetIds);
  const hasWeaponSetBonusPieces = weaponSetBonusSetIds.length > 0;
  const groupRolls = Object.entries(request.weaponGroupBonusPieces ?? {}).filter(([, n]) => n > 0);
  if (weaponSetBonusSetIds.length > 1 || Object.values(requestedWeaponSetBonusPieces).some(n => n !== 1) ||
      groupRolls.length > 1 || groupRolls.some(([, n]) => n !== 1) ||
      weaponSetBonusSetIds.some(id => !request.data.armorSetsById[Number(id)]) ||
      groupRolls.some(([id]) => !Object.values(request.data.armorSetsById).some(set => set.groupBonusId === Number(id)))) {
    stats.durationMs = nowMs() - startedAt;
    return { workerIndex, results: [], stats, error: "Choose at most one valid set roll and one valid group roll." };
  }
  const weaponSetBonusOptions = [{
    setId: weaponSetBonusSetIds[0] ?? "",
    pieces: requestedWeaponSetBonusPieces,
  }];

  const allowedHeadSet = new Set<number>(request.allowedHeadIds);
  const setAndGroupBonusSkillIds = collectSetAndGroupBonusSkillIds(
    request.data.armorSetsById,
  );
  const requestedHasSetOrGroupBonusSkill = requestedSkillIds.some((skillId) =>
    setAndGroupBonusSkillIds.has(skillId),
  );
  const relevantSetIds = requestedHasSetOrGroupBonusSkill
    ? collectRelevantSetIdsForRequestedSkills(
        request.data.armorSetsById,
        requestedSkillIds,
      )
    : new Set<number>();

  const filteredByKind: Record<ArmorKind, ArmorPiece[]> = {
    head: [],
    chest: [],
    arms: [],
    waist: [],
    legs: [],
  };

  for (const kind of ARMOR_ORDER) {
    const allowed = filterArmor(request, kind);
    if (kind === "head") {
      // Prune against the full allowed head pool first, then shard.
      // This keeps dominance pruning quality stable regardless of worker chunking.
      const globallyPrunedHeads = (request.prepared || preserveArmorVariants(request))
        ? allowed
        : pruneDominatedArmor(allowed, requestedSkillIds, relevantSetIds);
      filteredByKind.head = globallyPrunedHeads.filter((piece) =>
        allowedHeadSet.has(piece.id),
      );
    } else {
      filteredByKind[kind] = (request.prepared || preserveArmorVariants(request))
        ? allowed
        : pruneDominatedArmor(allowed, requestedSkillIds, relevantSetIds);
    }
    if (filteredByKind[kind].length === 0) {
      stats.durationMs = nowMs() - startedAt;
      return {
        workerIndex,
        results: [],
        stats,
      };
    }
    filteredByKind[kind].sort(
      (a, b) =>
        b.defenseMax - a.defenseMax ||
        b.slots.reduce((n, s) => n + s, 0) -
          a.slots.reduce((n, s) => n + s, 0) ||
        a.id - b.id,
    );
  }

  const charms = request.charmPool ?? request.data.charmRanks;
  const prunedCharms = (request.discovery && request.discovery !== "strict") || (request.currentLoadout && (request.sortMode === "replacements" || request.maxEquipmentReplacements !== undefined))
    ? charms : pruneDominatedCharms(charms, requestedSkillIds);
  if (prunedCharms.length === 0) {
    stats.durationMs = nowMs() - startedAt;
    return {
      workerIndex,
      results: [],
      stats,
    };
  }
  const charmEvalData: CharmEvalData[] = prunedCharms.map((charm) => ({
    charm,
    requestedLevels: requestedSkillIds.map(
      (skillId) => charm.skills[skillId] ?? 0,
    ),
    slotCounts: slotCountsFromSlots(charm.slots),
    weaponSlotCounts: slotCountsFromSlots(charm.weaponSlots ?? []),
    slotCapacity: [...charm.slots, ...(charm.weaponSlots ?? [])].reduce(
      (sum, value) => sum + value,
      0,
    ),
  }));

  const totalArmorCombos =
    filteredByKind.head.length *
    filteredByKind.chest.length *
    filteredByKind.arms.length *
    filteredByKind.waist.length *
    filteredByKind.legs.length;
  const totalCandidates = totalArmorCombos * charmEvalData.length;
  let lastProgressSentAt = startedAt;

  function emitProgress(force = false): void {
    if (!onProgress) {
      return;
    }
    const currentTime = nowMs();
    if (!force) {
      const dueToTime = currentTime - lastProgressSentAt >= 120;
      if (!dueToTime) {
        return;
      }
    }
    lastProgressSentAt = currentTime;
    onProgress({
      completedArmorCombos: stats.completedArmorCombos,
      totalArmorCombos,
      evaluatedCandidates: stats.completedArmorCombos * charmEvalData.length,
      totalCandidates,
      feasibleBuilds: stats.feasibleBuilds,
      branchesVisited: stats.branchesVisited,
      prunedByBound: stats.prunedByBound,
      elapsedMs: currentTime - startedAt,
      results: topResults,
      candidates: discovery === "strict" ? undefined : alternatives.candidates(),
    });
  }

  const targets = toRequestedTargets(request.desiredSkills, requestedSkillIds);
  const skillIndexById = buildSkillIndexById(requestedSkillIds);
  const preferredTargets = request.desiredSkills.filter((s) => s.optional);
  const emptyPreferences = requestedSkillIds.map(() => -1);
  const preferenceByIndex = requestedSkillIds.map((id) => preferredTargets.find((s) => s.skillId === id));
  const weaponSlotCounts = slotCountsFromSlots(request.weaponSlots ?? []);
  const weaponCapacity = (request.weaponSlots ?? []).reduce((sum, size) => sum + size, 0);
  const ownedArmor = new Set(request.ownedArmorIds);

  const maxByKind = buildMaxSkillByKind(filteredByKind, requestedSkillIds);
  const maxCharm = buildMaxCharmContribution(prunedCharms, requestedSkillIds);
  const maxSetBonus = computeRequestedSetBonusUpperBound(
    requestedSkillIds,
    request.data.armorSetsById,
  );
  const setBonusProvidersBySkill = buildSetBonusProvidersBySkill(
    request.data.armorSetsById,
    requestedSkillIds,
  );
  const sharedBonusSkills = new Set<number>();
  const seenBonusIds = new Map<number, number>();
  for (const set of Object.values(request.data.armorSetsById)) {
    if (set.bonusId === null || !set.bonusRanks.length) continue;
    if (seenBonusIds.has(set.bonusId)) {
      for (const rank of set.bonusRanks) for (const id of Object.keys(rank.skills)) sharedBonusSkills.add(Number(id));
      const first = request.data.armorSetsById[seenBonusIds.get(set.bonusId)!];
      for (const rank of first.bonusRanks) for (const id of Object.keys(rank.skills)) sharedBonusSkills.add(Number(id));
    } else seenBonusIds.set(set.bonusId, set.id);
  }
  const remainingUpperBounds = buildRemainingSkillUpperBounds(
    maxByKind,
    requestedSkillIds,
  );

  const decorationData = buildDecorationData(
    request.decorationCounts ? request.data.decorations.filter((d) => (request.decorationCounts![d.id] ?? 0) > 0) : request.data.decorations,
    requestedSkillIds,
    request.useAllDecorations,
    request.allowedDecorationIds,
  );

  const decorationIds = Object.keys(decorationData.byId).map(Number);
  const jewelRequested = Object.fromEntries(decorationIds.map((id) =>
    [id, requestedSkillIds.map((skillId) => decorationData.byId[id].skills[skillId] ?? 0)]));

  const decorationIndices = new Map(decorationIds.map((id, index) => [id, index]));
  const stock = request.decorationCounts && decorationIds.map((id) => request.decorationCounts![id] ?? 0);
  const reusable = request.currentLoadout && (request.sortMode === "replacements" || request.maxEquipmentReplacements !== undefined)
    ? decorationIds.map((id) => request.currentLoadout!.decorationIds.filter((value) => value === id).length) : undefined;
  for (const skillId of requestedSkillIds) {
    const innate = request.weaponSkills?.[skillId] ?? 0;
    const hasCoverage = (decorationData.bySkill[skillId]?.length ?? 0) > 0;
    const canMeetWithoutDeco =
      innate + maxCharm[skillIndexById[skillId]] +
        maxSetBonus[skillIndexById[skillId]] +
        remainingUpperBounds[0][skillIndexById[skillId]] >=
      targets[skillIndexById[skillId]];
    if (
      !hasCoverage &&
      !canMeetWithoutDeco &&
      innate + maxCharm[skillIndexById[skillId]] +
        maxSetBonus[skillIndexById[skillId]] +
        remainingUpperBounds[0][skillIndexById[skillId]] +
        maxMissingPoints <
        targets[skillIndexById[skillId]]
    ) {
      stats.durationMs = nowMs() - startedAt;
      return {
        workerIndex,
        results: [],
        stats,
      };
    }
  }

  const decorationMemo = new Map<string, DecorationPlacement[] | null>();
  const decorationMemoLimit = resolveDecorationMemoLimit(
    requestedSkillIds.length,
    includeNearMissResults,
  );
  function typedDecorations(kind: "armor" | "weapon"): DecorationData {
    return {
      byId: decorationData.byId,
      bySkill: Object.fromEntries(requestedSkillIds.map((id) => [
        id, (decorationData.bySkill[id] ?? []).filter((d) => d.kind === kind),
      ])),
    };
  }
  const armorDecos = typedDecorations("armor");
  const weaponDecos = typedDecorations("weapon");
  const requiredIds = requestedSkillIds.filter((_, index) => targets[index] > 0);
  const armorTotal = buildDecorationTotalUpperBound(armorDecos, requiredIds);
  const weaponTotal = buildDecorationTotalUpperBound(weaponDecos, requiredIds);
  const decorationTotalUpperBound = [...armorTotal, ...weaponTotal.slice(1)];
  const armorGains = buildDecorationUpperBounds(armorDecos, requestedSkillIds);
  const weaponGains = buildDecorationUpperBounds(weaponDecos, requestedSkillIds);
  const groupSkillIds = new Set(Object.values(request.data.armorSetsById)
    .flatMap((set) => set.groupBonusRanks.flatMap((rank) => Object.keys(rank.skills).map(Number))));
  const slotGain = (slots: SlotSize[], table: DecorationUpperBound, id: number) =>
    slots.reduce((n, size) => n + table[id][size], 0);
  const charmDecoUpper = requestedSkillIds.map((id) =>
    slotGain(request.weaponSlots ?? [], weaponGains, id) + prunedCharms.reduce((best, charm) =>
      Math.max(best, slotGain(charm.slots, armorGains, id) +
        slotGain(charm.weaponSlots ?? [], weaponGains, id)), 0));
  const projectedArmor = new Map(ARMOR_ORDER.flatMap((kind) => filteredByKind[kind].map((piece) =>
    [piece.id, requestedSkillIds.map((id) => slotGain(piece.slots, armorGains, id))] as const)));
  const remainingDecoUpper = buildRemainingSkillUpperBounds(Object.fromEntries(
    ARMOR_ORDER.map((kind) => [kind, requestedSkillIds.map((_, i) =>
      filteredByKind[kind].reduce((max, piece) => Math.max(max, projectedArmor.get(piece.id)![i]), 0))]),
  ) as Record<ArmorKind, number[]>, requestedSkillIds);
  const jointDecoGain = (slots: SlotSize[], table: DecorationTotalUpperBound) =>
    slots.reduce((sum, size) => sum + table[size], 0);
  const jointProjectedArmor = new Map(ARMOR_ORDER.flatMap((kind) => filteredByKind[kind].map((piece) =>
    [piece.id, jointDecoGain(piece.slots, armorTotal)] as const)));
  const jointUpper = [0, 0, 0, 0, 0, 0];
  jointUpper[5] = jointDecoGain(request.weaponSlots ?? [], weaponTotal) + prunedCharms.reduce((max, charm) =>
    Math.max(max, jointDecoGain(charm.slots, armorTotal) + jointDecoGain(charm.weaponSlots ?? [], weaponTotal)), 0);
  for (let i = ARMOR_ORDER.length - 1; i >= 0; i--)
    jointUpper[i] = jointUpper[i + 1] + filteredByKind[ARMOR_ORDER[i]].reduce((max, piece) =>
      Math.max(max, jointProjectedArmor.get(piece.id)!), 0);
  let jointCurrent = 0;
  const currentDecoUpper = requestedSkillIds.map(() => 0);
  const maxSlotsByKind = ARMOR_ORDER.map((kind) =>
    Math.max(
      ...filteredByKind[kind].map((p) =>
        p.slots.reduce((sum, n) => sum + n, 0),
      ),
      0,
    ),
  );
  const maxCharmSlots =
    (request.weaponSlots ?? []).reduce((n, s) => n + s, 0) +
    Math.max(
      ...prunedCharms.map((c) =>
        [...c.slots, ...(c.weaponSlots ?? [])].reduce((sum, n) => sum + n, 0),
      ),
      0,
    );
  const suffixDefense = [0, 0, 0, 0, 0, 0];
  const suffixCapacity = suffixDefense.slice();
  for (let i = ARMOR_ORDER.length - 1; i >= 0; i--) {
    suffixDefense[i] = suffixDefense[i + 1] + filteredByKind[ARMOR_ORDER[i]]
      .reduce((max, piece) => Math.max(max, piece.defenseMax), 0);
    suffixCapacity[i] = suffixCapacity[i + 1] + maxSlotsByKind[i];
  }
  let currentDefense = 0;
  let currentCapacity = 0;
  let currentReplacements = 0;
  const budget = request.craftingBudget;
  const budgetOwned = new Set(budget?.ownedArmor ?? []);
  const remainingMaterials = { ...(budget?.materials ?? {}) };
  let remainingZenny = budget?.zenny ?? 0;
  const discovery = request.discovery ?? "strict";
  const branchLimit = discovery === "diverse" ? 4500 : Infinity;
  let branchesInHead = 0;
  const topResults: BuildResult[] = [];
  const alternatives = new CandidateGroups(request, compare);
  const externalCutoff = discovery === "strict" ? request.incumbent : undefined;
  function rankCutoff(): BuildResult | undefined {
    if (discovery !== "strict") return undefined;
    const local = topResults.length >= request.maxResults ? topResults.at(-1) : undefined;
    if (!local) return externalCutoff;
    return !externalCutoff || compare(local, externalCutoff) < 0 ? local : externalCutoff;
  }
  function outputResults(): BuildResult[] {
    return discovery === "strict" ? topResults : alternatives.results(topResults);
  }
  const selected: Partial<Record<ArmorKind, ArmorPiece>> = {};
  const currentRequested = requestedSkillIds.map(() => 0);
  const baseSelectedSetCounts: Record<string, number> = {};
  const selectedSetCounts: Record<string, number> = {};
  const setBonusUpperMemo = new Map<string, number>();
  const setBonusMemoLimit = resolveSetBonusMemoLimit(
    requestedSkillIds.length,
    includeNearMissResults,
  );
  emitProgress(true);

  function maxSetBonusFromCurrentCounts(
    skillId: number,
    remainingPieces: number,
  ): number {
    const providers = setBonusProvidersBySkill[skillId];
    if (!providers || providers.length === 0) {
      return 0;
    }

    const countsKey = providers
      .map((provider) => selectedSetCounts[String(provider.setId)] ?? 0)
      .join(",");
    const memoKey = `${skillId}|${remainingPieces}|${countsKey}`;
    const cached = setBonusUpperMemo.get(memoKey);
    if (cached !== undefined) {
      return cached;
    }

    let dp = new Array(remainingPieces + 1).fill(Number.NEGATIVE_INFINITY);
    dp[0] = 0;

    for (const provider of providers) {
      const next = new Array(remainingPieces + 1).fill(
        Number.NEGATIVE_INFINITY,
      );
      for (let used = 0; used <= remainingPieces; used += 1) {
        if (!Number.isFinite(dp[used])) {
          continue;
        }
        for (let add = 0; used + add <= remainingPieces; add += 1) {
          const providerSetId = String(provider.setId);
          const weaponBonus = weaponSetBonusCandidateSetIdSet.has(providerSetId)
            ? 1
            : 0;
          const pieceCount =
            (selectedSetCounts[providerSetId] ?? 0) + add + weaponBonus;
          let level = 0;
          for (const threshold of provider.thresholds) {
            if (pieceCount >= threshold.pieces && threshold.level > level) {
              level = threshold.level;
            }
          }
          const value = dp[used] + level;
          if (value > next[used + add]) {
            next[used + add] = value;
          }
        }
      }
      dp = next;
    }

    let best = 0;
    for (const value of dp) {
      if (Number.isFinite(value) && value > best) {
        best = value;
      }
    }
    memoSetWithCap(setBonusUpperMemo, memoKey, best, setBonusMemoLimit);
    return best;
  }

  function canStillHitTargets(kindIndex: number): boolean {
    const remainingPieces = ARMOR_ORDER.length - kindIndex;
    if (request.maxReplacements !== undefined && currentReplacements > request.maxReplacements)
      return false;
    if (request.maxEquipmentReplacements !== undefined && currentReplacements > request.maxEquipmentReplacements) return false;
    const incumbent = rankCutoff();
    const missingLimit = Math.min(includeNearMissResults ? maxMissingPoints : 0,
      incumbent?.missingRequestedPoints ?? Infinity);
    let missingLower = 0;
    let unfilledBeforeJewels = 0;
    let preferredUpper = 0;
    for (let i = 0; i < requestedSkillIds.length; i++) {
      const skillId = requestedSkillIds[i];
      const setBonusUpper =
        !groupSkillIds.has(skillId) && !sharedBonusSkills.has(skillId) && (setBonusProvidersBySkill[skillId]?.length ?? 0) > 0
          ? maxSetBonusFromCurrentCounts(skillId, remainingPieces)
          : maxSetBonus[i];
      const innateUpper =
        (request.weaponSkills?.[skillId] ?? 0) +
        currentRequested[i] + remainingUpperBounds[kindIndex][i] +
        maxCharm[i] + setBonusUpper;
      const upper = innateUpper + currentDecoUpper[i] + remainingDecoUpper[kindIndex][i] + charmDecoUpper[i];
      missingLower += Math.max(0, targets[i] - upper);
      unfilledBeforeJewels += Math.max(0, targets[i] - innateUpper);
      if (missingLower > missingLimit) return false;
      const preference = preferenceByIndex[i];
      if (preference) preferredUpper += preferenceValue(preference, upper);
    }

    missingLower = Math.max(missingLower, unfilledBeforeJewels - jointCurrent - jointUpper[kindIndex]);
    if (missingLower > missingLimit) return false;
    if (incumbent && missingLower === (incumbent.missingRequestedPoints ?? 0)) {
      const needed = incumbent.optionalSkillPoints ?? 0;
      if (preferredUpper < needed) return false;
      if (preferredUpper === needed && (request.sortMode ?? "defense") === "defense") {
        const defenseUpper = currentDefense + suffixDefense[kindIndex];
        if (defenseUpper < incumbent.defenseMax) return false;
        if (defenseUpper === incumbent.defenseMax &&
            currentCapacity + suffixCapacity[kindIndex] + maxCharmSlots < incumbent.leftoverSlotCapacity)
          return false;
      }
    }
    return true;
  }

  function evaluateCompleteArmorSet(): void {
    stats.completedArmorCombos += 1;
    const head = selected.head;
    const chest = selected.chest;
    const arms = selected.arms;
    const waist = selected.waist;
    const legs = selected.legs;
    if (!head || !chest || !arms || !waist || !legs) {
      return;
    }
    const armorPieces: ArmorPiece[] = [head, chest, arms, waist, legs];

    const armorOnlySkills: SkillPoints = {};
    const baseSlotCounts: SlotCountVector = [0, 0, 0, 0, 0];
    let baseSlotCapacity = 0;
    const armorIds: Record<ArmorKind, number> = {
      head: head.id,
      chest: chest.id,
      arms: arms.id,
      waist: waist.id,
      legs: legs.id,
    };
    const resist = {
      fire: 0,
      water: 0,
      ice: 0,
      thunder: 0,
      dragon: 0,
    };
    let defenseBase = 0;
    let defenseMax = 0;

    for (const piece of armorPieces) {
      addSkillPoints(armorOnlySkills, piece.skills);
      for (const slot of piece.slots) {
        if (slot >= 1 && slot <= 4) {
          baseSlotCounts[slot] += 1;
          baseSlotCapacity += slot;
        }
      }
      defenseBase += piece.defenseBase;
      defenseMax += piece.defenseMax;
      resist.fire += piece.resist.fire;
      resist.water += piece.resist.water;
      resist.ice += piece.resist.ice;
      resist.thunder += piece.resist.thunder;
      resist.dragon += piece.resist.dragon;
    }

    const allowedMissing = includeNearMissResults ? maxMissingPoints : 0;
    const baseSkillOptions = weaponSetBonusOptions.map((option) => {
      const setBonusSkills = computeSetAndGroupBonusSkills(
        armorPieces,
        request.data.armorSetsById,
        option.pieces,
        request.weaponGroupBonusPieces,
      );
      const baseSkills = cloneSkillPoints(armorOnlySkills);
      addSkillPoints(baseSkills, request.weaponSkills ?? {});
      addSkillPoints(baseSkills, setBonusSkills);
      return {
        setId: option.setId,
        baseSkills,
        requestedBase: mapRequestedSkillLevels(requestedSkillIds, baseSkills),
      };
    });
    const noWeaponSkills = cloneSkillPoints(armorOnlySkills);
    addSkillPoints(noWeaponSkills, request.weaponSkills ?? {});
    addSkillPoints(noWeaponSkills, computeSetAndGroupBonusSkills(
      armorPieces, request.data.armorSetsById, {}, request.weaponGroupBonusPieces));
    const noWeaponBaseOption = {
      setId: "", baseSkills: noWeaponSkills,
      requestedBase: mapRequestedSkillLevels(requestedSkillIds, noWeaponSkills),
    };

    const evaluateCharmAgainstBase = (
      requestedBaseForEval: number[],
      charmData: CharmEvalData,
      missingLimit: number,
    ): {
      placement: DecorationPlacement[];
      score: number;
      combinedSlots: number[];
      missingRequestedPoints: number;
      wastedRequestedPoints: number;
      leftoverSlotCapacity: number;

    } | null => {
      const deficits = new Array<number>(requestedSkillIds.length);
      let totalDeficit = 0;
      for (let i = 0; i < requestedSkillIds.length; i += 1) {
        const deficit =
          targets[i] - (requestedBaseForEval[i] + charmData.requestedLevels[i]);
        const normalizedDeficit = deficit > 0 ? deficit : 0;
        deficits[i] = normalizedDeficit;
        totalDeficit += normalizedDeficit;
      }

      const preferred = !preferredTargets.length ? emptyPreferences : preferenceByIndex.map((desired, i) => {
        return desired
          ? Math.max(
              0,
              desired.level -
                (requestedBaseForEval[i] + charmData.requestedLevels[i]),
            )
          : -1;
      });
      const combinedSlotCounts = [
        0,
        baseSlotCounts[1] + charmData.slotCounts[1],
        baseSlotCounts[2] + charmData.slotCounts[2],
        baseSlotCounts[3] + charmData.slotCounts[3],
        baseSlotCounts[4] + charmData.slotCounts[4],
        weaponSlotCounts[1] + charmData.weaponSlotCounts[1],
        weaponSlotCounts[2] + charmData.weaponSlotCounts[2],
        weaponSlotCounts[3] + charmData.weaponSlotCounts[3],
        weaponSlotCounts[4] + charmData.weaponSlotCounts[4],
      ];
      const replacementBudget = request.maxEquipmentReplacements === undefined ? undefined :
        request.maxEquipmentReplacements - currentReplacements - Number(request.currentLoadout ? !matchesCurrentCharm(charmData.charm, request.currentLoadout) : !!charmData.charm.id);
      if (replacementBudget !== undefined && replacementBudget < 0) return null;
      let placement: DecorationPlacement[] | null;
      if (totalDeficit === 0 && !preferred.some((n) => n > 0)) {
        placement = [];
      } else {
        placement = assignDecorations(
          requestedSkillIds,
          deficits,
          combinedSlotCounts,
          missingLimit,
          decorationData,
          decorationTotalUpperBound,
          decorationMemo,
          decorationMemoLimit,
          stock,
          preferred,
          preferenceByIndex,
          decorationIndices,
          stats,
          request.sortMode === "slots",
          reusable,
          replacementBudget,
          request.sortMode === "replacements",
        );
        if (placement === null) {
          return null;
        }
      }

      let usedSlotCapacity = 0;
      for (const item of placement) usedSlotCapacity += item.slotSizeUsed;
      let missingRequestedPoints = 0;
      let wastedRequestedPoints = 0;
      let score = 0;
      for (let i = 0; i < requestedSkillIds.length; i++) {
        let total = requestedBaseForEval[i] + charmData.requestedLevels[i];
        for (const jewel of placement) total += jewelRequested[jewel.decorationId][i];
        const preference = preferenceByIndex[i];
        if (preference) score += preferenceValue(preference, total);
        const target = targets[i];
        if (!target) continue;
        if (total < target) missingRequestedPoints += target - total;
        else wastedRequestedPoints += total - target;
      }
      const nearMissAccepted =
        includeNearMissResults &&
        missingRequestedPoints > 0 &&
        missingRequestedPoints <= missingLimit;
      if (missingRequestedPoints > 0 && !nearMissAccepted) {
        return null;
      }

      const totalSlotCapacity =
        baseSlotCapacity +
        charmData.slotCapacity +
        weaponCapacity;
      const leftoverSlotCapacity = totalSlotCapacity - usedSlotCapacity;

      return {
        placement,
        score,
        combinedSlots: combinedSlotCounts,
        missingRequestedPoints,
        wastedRequestedPoints,
        leftoverSlotCapacity,

      };
    };

    for (const charmData of charmEvalData) {
      const sameCharm = discovery === "talisman" ? alternatives.bestForCharm(charmData.charm.id) : undefined;
      if (sameCharm && !preferredTargets.length && (request.sortMode ?? "defense") === "defense" &&
          (sameCharm.missingRequestedPoints ?? 0) === 0 && defenseMax < sameCharm.defenseMax)
        continue;
      const worst = rankCutoff();
      const effectiveMissingLimit = Math.min(allowedMissing, worst?.missingRequestedPoints ?? Infinity);

      let bestCandidate: {
        result: BuildResult;
        optionSetId: string;
        baseSkills: SkillPoints;
        combinedSlots: number[];
      } | null = null;

      for (const option of baseSkillOptions) {
        const evaluation = evaluateCharmAgainstBase(
          option.requestedBase,
          charmData,
          effectiveMissingLimit,
        );
        if (!evaluation) {
          continue;
        }

        if (worst) {
          const delta = evaluation.missingRequestedPoints - (worst.missingRequestedPoints ?? 0) ||
            (worst.optionalSkillPoints ?? 0) - evaluation.score;
          const mode = request.sortMode ?? "defense";
          if (delta > 0 || (delta === 0 && mode === "defense" &&
            (defenseMax < worst.defenseMax ||
              (defenseMax === worst.defenseMax && evaluation.leftoverSlotCapacity < worst.leftoverSlotCapacity)))) {
            // It still counts as feasible even though retention cannot use it.
            if (baseSkillOptions.length === 1) stats.feasibleBuilds++;
            continue;
          }
        }
        const talismanReplacements = request.currentLoadout
          ? Number(!matchesCurrentCharm(charmData.charm, request.currentLoadout)) : undefined;
        const available = new Map<number, number>();
        for (const id of request.currentLoadout?.decorationIds ?? []) available.set(id, (available.get(id) ?? 0) + 1);
        let newDecorations = 0;
        if (request.currentLoadout) for (const p of evaluation.placement) {
          const count = available.get(p.decorationId) ?? 0;
          if (count) available.set(p.decorationId, count - 1); else newDecorations++;
        }
        const equipmentReplacements = request.currentLoadout ? currentReplacements + talismanReplacements! + newDecorations : undefined;
        if (request.maxEquipmentReplacements !== undefined && (equipmentReplacements ?? currentReplacements) > request.maxEquipmentReplacements) continue;
        const tieKey = buildTieKey(armorIds, charmData.charm.id, evaluation.placement);
        const freeSlots = request.sortMode === "slots" || discovery === "diverse"
          ? remainingSlots(evaluation.combinedSlots, evaluation.placement) : undefined;
        let opportunities: BuildResult["slotOpportunity"];
        if (freeSlots) {
          const needed = new Set<number>();
          for (let i = 0; i < requestedSkillIds.length; i++) {
            const level = option.requestedBase[i] + charmData.requestedLevels[i] +
              evaluation.placement.reduce((n, p) => n + jewelRequested[p.decorationId][i], 0);
            if (Math.max(targets[i], preferenceByIndex[i]?.level ?? 0) > level) needed.add(requestedSkillIds[i]);
          }
          if (needed.size) opportunities = slotOpportunity(freeSlots, needed, Object.values(decorationData.byId),
            evaluation.placement, request.decorationCounts ? (id) => request.decorationCounts![id] ?? 0 : undefined);
        }
        const candidate: BuildResult = {
          armor: armorIds,
          armorPieces: { head, chest, arms, waist, legs },
          charmRankId: charmData.charm.id,
          charmName: charmData.charm.name,
          charmSlots: charmData.charm.slots,
          equippedCharm: charmData.charm,
          optionalSkillPoints: evaluation.score,
          freeSlots,
          slotOpportunity: opportunities,
          bonusSignature: discovery === "diverse" ? Object.entries(option.baseSkills)
            .filter(([id]) => setAndGroupBonusSkillIds.has(Number(id)))
            .map(([id, level]) => `${id}:${level}`).join(",") : undefined,
          armorReplacements: currentReplacements,
          equipmentReplacements, talismanReplacements,
          newDecorations: request.currentLoadout ? newDecorations : undefined,
          unownedArmor: request.ownedArmorIds ? armorPieces.filter((p) => !ownedArmor.has(p.baseArmorId ?? p.id)).length : undefined,
          weaponGroupBonusId:
            Number(Object.keys(request.weaponGroupBonusPieces ?? {})[0]) ||
            undefined,
          placements: evaluation.placement,
          weaponSlots: request.weaponSlots,
          weaponSkills: request.weaponSkills,
          skillTotals: {},
          defenseBase,
          defenseMax,
          resist,
          leftoverSlotCapacity: evaluation.leftoverSlotCapacity,
          wastedRequestedPoints: evaluation.wastedRequestedPoints,
          missingRequestedPoints: evaluation.missingRequestedPoints,
          tieKey,
        };

        if (!bestCandidate) {
          bestCandidate = { result: candidate, optionSetId: option.setId, baseSkills: option.baseSkills, combinedSlots: evaluation.combinedSlots };
          continue;
        }

        const delta = compare(candidate, bestCandidate.result);
        if (
          delta < 0 ||
          (delta === 0 &&
            option.setId === "" &&
            bestCandidate.optionSetId !== "")
        ) {
          bestCandidate = { result: candidate, optionSetId: option.setId, baseSkills: option.baseSkills, combinedSlots: evaluation.combinedSlots };
        }
      }

      if (!bestCandidate) {
        continue;
      }
      const result = bestCandidate.result;

      stats.feasibleBuilds += 1;
      const retainRank = wouldInsertResult(topResults, result, request.maxResults, compare);
      const retainAlternative = discovery !== "strict" && alternatives.consider(result);
      if (!retainRank && !retainAlternative) {
        continue;
      }
      if (
        hasWeaponSetBonusPieces &&
        bestCandidate.optionSetId &&
        noWeaponBaseOption
      ) {
        // Dependency badge should reflect strict target viability without weapon assist,
        // independent of near-miss tolerance used for search expansion.
        const noWeaponResult = evaluateCharmAgainstBase(
          noWeaponBaseOption.requestedBase,
          charmData,
          0,
        );
        if (noWeaponResult === null) {
          result.requiresWeaponSetBonusRoll = true;
          result.requiredWeaponSetBonusSetId = bestCandidate.optionSetId;
        }
      }
      result.skillTotals = cloneSkillPoints(bestCandidate.baseSkills);
      addSkillPoints(result.skillTotals, charmData.charm.skills);
      for (const jewel of result.placements)
        addSkillPoints(result.skillTotals, decorationData.byId[jewel.decorationId].skills);
      result.freeSlots ??= remainingSlots(bestCandidate.combinedSlots, result.placements);
      result.placements = result.placements.map((p) => ({ ...p }));
      locatePlacements(result, armorPieces);
      if (retainRank) tryInsertResult(topResults, result, request.maxResults, compare);
    }

    emitProgress();
  }

  function dfs(kindIndex: number): void {
    if (kindIndex > 0 && branchesInHead++ >= branchLimit) return;
    stats.branchesVisited += 1;
    if ((stats.branchesVisited & 1023) === 0) emitProgress();
    if (!canStillHitTargets(kindIndex)) {
      stats.prunedByBound += 1;
      return;
    }
    if (kindIndex >= ARMOR_ORDER.length) {
      evaluateCompleteArmorSet();
      return;
    }

    const kind = ARMOR_ORDER[kindIndex];
    for (const piece of filteredByKind[kind]) {
      if (kindIndex === 0) branchesInHead = 0;
      if (kindIndex > 0 && branchesInHead > branchLimit) break;
      const baseId = piece.baseArmorId ?? piece.id;
      const recipe = budget && !budgetOwned.has(baseId) ? piece.crafting : undefined;
      if (budget && !budgetOwned.has(baseId) && !recipe) continue;
      if (recipe) {
        const needed = new Map<number, number>();
        for (const m of recipe.materials) needed.set(m.id, (needed.get(m.id) ?? 0) + m.quantity);
        if (remainingZenny < recipe.zenny || [...needed].some(([id, n]) => (remainingMaterials[id] ?? 0) < n)) continue;
        remainingZenny -= recipe.zenny;
        for (const [id, n] of needed) remainingMaterials[id] = (remainingMaterials[id] ?? 0) - n;
      }
      selected[kind] = piece;
      const replacement = request.currentArmor?.[kind] !== undefined && request.currentArmor[kind] !== baseId ? 1 : 0;
      const capacity = piece.slots.reduce((sum, size) => sum + size, 0);
      const projected = projectedArmor.get(piece.id)!;
      currentDefense += piece.defenseMax;
      currentCapacity += capacity;
      currentReplacements += replacement;
      jointCurrent += jointProjectedArmor.get(piece.id)!;
      if (piece.armorSetId !== null) {
        const setId = String(piece.armorSetId);
        selectedSetCounts[setId] = (selectedSetCounts[setId] ?? 0) + 1;
      }
      for (let i = 0; i < requestedSkillIds.length; i += 1) {
        currentRequested[i] += piece.skills[requestedSkillIds[i]] ?? 0;
        currentDecoUpper[i] += projected[i];
      }
      dfs(kindIndex + 1);
      if (recipe) {
        remainingZenny += recipe.zenny;
        for (const m of recipe.materials) remainingMaterials[m.id] = (remainingMaterials[m.id] ?? 0) + m.quantity;
      }
      if (kindIndex === 0 && branchesInHead > branchLimit)
        stats.truncatedHeads = (stats.truncatedHeads ?? 0) + 1;
      jointCurrent -= jointProjectedArmor.get(piece.id)!;
      currentDefense -= piece.defenseMax;
      currentCapacity -= capacity;
      currentReplacements -= replacement;
      for (let i = 0; i < requestedSkillIds.length; i += 1) {
        currentRequested[i] -= piece.skills[requestedSkillIds[i]] ?? 0;
        currentDecoUpper[i] -= projected[i];
      }
      if (piece.armorSetId !== null) {
        const setId = String(piece.armorSetId);
        const baseCount = baseSelectedSetCounts[setId] ?? 0;
        const nextCount = (selectedSetCounts[setId] ?? 0) - 1;
        if (nextCount <= baseCount) {
          if (baseCount > 0) {
            selectedSetCounts[setId] = baseCount;
          } else {
            delete selectedSetCounts[setId];
          }
        } else {
          selectedSetCounts[setId] = nextCount;
        }
      }
    }
  }

  dfs(0);

  topResults.sort(compare);
  stats.durationMs = nowMs() - startedAt;
  emitProgress(true);
  return {
    workerIndex,
    results: outputResults(),
    candidates: discovery === "strict" ? undefined : [...topResults, ...alternatives.candidates()],
    stats,
  };
}
