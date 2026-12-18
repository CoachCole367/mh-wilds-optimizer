export type SkillId = number;
export type SkillPoints = Record<SkillId, number>;

export type SlotSize = 1 | 2 | 3 | 4;
export type Slots = SlotSize[];
export type CharmMode = "off" | "suggest" | "owned";
export type WeaponSetBonusPieces = Record<string, number>;

export type ArmorKind = "head" | "chest" | "arms" | "waist" | "legs";

export type Resistances = {
  fire: number;
  water: number;
  ice: number;
  thunder: number;
  dragon: number;
};

export type ArmorPiece = {
  id: number;
  name: string;
  kind: ArmorKind;
  rarity: number;
  defenseBase: number;
  defenseMax: number;
  resist: Resistances;
  slots: Slots;
  skills: SkillPoints;
  armorSetId: number | null;
  armorSetName: string | null;
  isAlpha: boolean;
  isGamma: boolean;
  rank?: string;
  upgradeState?: "database" | "base" | "custom" | "verified";
  baseArmorId?: number;
  upgradeSource?: { state: "upgraded" | "transcended"; stage: number; minHunterRank: number; title: string; url: string; revision: string };
  /** Database-listed crafting recipe. Quest unlocks are not implied. */
  crafting?: { zenny: number; materials: Array<{ id: number; name: string; quantity: number }> };
};

export type Decoration = {
  id: number;
  name: string;
  slotReq: SlotSize;
  kind: string;
  skills: SkillPoints;
};

export type CharmRank = {
  id: number;
  charmId: number;
  name: string;
  level: number;
  rarity: number;
  skills: SkillPoints;
  slots: Slots;
  weaponSlots?: Slots;
  provenance?: { kind: "reviewed"; title: string; url: string; revision: string };
};

export type ArmorSetBonusRank = {
  pieces: number;
  skills: SkillPoints;
};

export type ArmorSetInfo = {
  id: number;
  name: string;
  bonusId: number | null;
  groupBonusId: number | null;
  bonusRanks: ArmorSetBonusRank[];
  groupBonusRanks: ArmorSetBonusRank[];
};

export type SkillInfo = {
  id: number;
  name: string;
  kind: string;
  maxLevel: number;
  description: string;
  rankDescriptions: Record<number, string>;
};

export type NormalizedData = {
  locale: string;
  craftingSchema?: 1;
  version: string;
  fetchedAt: number;
  skills: SkillInfo[];
  skillsById: Record<number, SkillInfo>;
  armorByKind: Record<ArmorKind, ArmorPiece[]>;
  armorById: Record<number, ArmorPiece>;
  armorSetsById: Record<number, ArmorSetInfo>;
  decorations: Decoration[];
  decorationsById: Record<number, Decoration>;
  charmRanks: CharmRank[];
  charmRankById: Record<number, CharmRank>;
};

export type DesiredSkill = {
  skillId: SkillId;
  level: number;
  optional?: boolean;
  weight?: number;
  /** Nonnegative marginal utility awarded at each successive level. */
  breakpoints?: number[];
};

export type Charm = {
  id: string;
  name: string;
  rarity?: number;
  skills: Record<string, number>;
  slots: [number, number, number];
  weaponSlot?: number;
};

export type CharmSuggestion = {
  charm: Charm;
  score: number;
  explains: string[];
};

export type DecorationPlacement = {
  slotSizeUsed: SlotSize;
  decorationId: number;
  slotKind?: "armor" | "weapon";
  piece?: ArmorKind | "charm" | "weapon";
  slotIndex?: number;
};

export type BuildResult = {
  armor: Record<ArmorKind, number>;
  charmRankId: number;
  charmName: string;
  charmSlots: Slots;
  placements: DecorationPlacement[];
  skillTotals: SkillPoints;
  defenseBase: number;
  defenseMax: number;
  resist: Resistances;
  leftoverSlotCapacity: number;
  freeSlots?: number[];
  slotOpportunity?: { supportedSkills: number; compatibleTypes: number };
  armorReplacements?: number;
  equipmentReplacements?: number;
  talismanReplacements?: number;
  newDecorations?: number;
  unownedArmor?: number;
  category?: string;
  bonusSignature?: string;
  wastedRequestedPoints: number;
  missingRequestedPoints?: number;
  tieKey: string;
  equippedCharm?: CharmRank;
  optionalSkillPoints?: number;
  weaponGroupBonusId?: number;
  weaponSlots?: Slots;
  weaponSkills?: SkillPoints;
  armorPieces?: Record<ArmorKind, ArmorPiece>;
  suggestedCharms?: CharmSuggestion[];
  charmSuggestions?: CharmSuggestion[];
  bestSuggestedCharm?: CharmSuggestion | null;
  charmBonusScore?: number;
  totalScoreWithCharm?: number;
  charmRequirementSummary?: string;
  meetsTargetsBase?: boolean;
  meetsTargetsWithBestCharm?: boolean;
  charmDependence?: "NONE" | "LOW" | "MED" | "HIGH";
  baseScore?: number;
  charmDeficitPoints?: number;
  charmCoveredPoints?: number;
  requiresWeaponSetBonusRoll?: boolean;
  requiredWeaponSetBonusSetId?: string;
};

export type OptimizeWorkerRequest = {
  data: NormalizedData;
  desiredSkills: DesiredSkill[];
  allowAlpha: boolean;
  allowGamma: boolean;
  useAllDecorations: boolean;
  allowedDecorationIds: number[];
  maxResults: number;
  includeNearMissResults?: boolean;
  maxMissingPoints?: number;
  allowedHeadIds: number[];
  weaponSetBonusPieces?: WeaponSetBonusPieces;
  weaponGroupBonusPieces?: Record<string, number>;
  weaponSlots?: Slots;
  weaponSkills?: SkillPoints;
  charmPool?: CharmRank[];
  decorationCounts?: Record<number, number>;
  armorConstraints?: Partial<Record<ArmorKind, number[]>>;
  maxRarity?: number;
  armorRank?: string;
  armorUpgradeMode?: "base" | "database";
  prepared?: boolean;
  /** A proven global rank-K cutoff, supplied only to compatible strict tasks. */
  incumbent?: BuildResult;
  discovery?: "strict" | "diverse" | "talisman";
  currentArmor?: Partial<Record<ArmorKind, number>>;
  currentLoadout?: { charmId: number | null; charmKey?: string | null; decorationIds: number[] };
  maxEquipmentReplacements?: number;
  ownedArmorIds?: number[];
  maxReplacements?: number;
  onlyOwnedArmor?: boolean;
  availableArmorIds?: number[];
  /** Base IDs explicitly attested as released in a reviewed source. */
  releasedArmorIds?: number[];
  craftingBudget?: { ownedArmor: number[]; materials: Record<number, number>; zenny: number };
  sortMode?:
    | "defense"
    | "slots"
    | "replacements"
    | "ownership"
    | "fire"
    | "water"
    | "ice"
    | "thunder"
    | "dragon";
};

export type WorkerStats = {
  branchesVisited: number;
  prunedByBound: number;
  completedArmorCombos: number;
  feasibleBuilds: number;
  durationMs: number;
  memoHits?: number;
  memoMisses?: number;
  memoEvictions?: number;
  truncatedHeads?: number;
};

export type OptimizeWorkerResponse = {
  workerIndex: number;
  results: BuildResult[];
  candidates?: BuildResult[];
  stats: WorkerStats;
  error?: string;
};

export type OptimizeWorkerProgress = {
  type: "progress";
  workerIndex: number;
  completedArmorCombos: number;
  totalArmorCombos: number;
  evaluatedCandidates: number;
  totalCandidates: number;
  feasibleBuilds: number;
  branchesVisited: number;
  prunedByBound: number;
  elapsedMs: number;
  results?: BuildResult[];
  candidates?: BuildResult[];
};

export type OptimizeWorkerDone = OptimizeWorkerResponse & {
  type: "done";
};

export type OptimizeWorkerMessage = OptimizeWorkerProgress | OptimizeWorkerDone;

export type LoadDataSource = "network" | "cache" | "cache-fallback" | "bundled-fallback";

export type LoadDataResult = {
  data: NormalizedData;
  source: LoadDataSource;
};

export type SearchWorkerTask =
  | { protocol: 1; type: "initialize"; request: OptimizeWorkerRequest; workerIndex: number }
  | { protocol: 1; type: "task"; taskId: number; allowedHeadIds: number[]; incumbent?: BuildResult };
