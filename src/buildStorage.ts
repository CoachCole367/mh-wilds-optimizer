import { validTarget } from "./objectives";
import type { BuildResult, DesiredSkill, NormalizedData } from "./types";

export type BuildContext = {
  schema: 1;
  targets: DesiredSkill[];
  settings: Record<string, string>;
  skillNames: Record<number, string>;
  jewelNames: Record<number, string>;
  provisional: boolean;
  restrictedInventory?: boolean;
};

export function captureBuildContext(data: NormalizedData, targets: DesiredSkill[], settings: Record<string, string>): BuildContext {
  const { favorites: _favorites, ...searchSettings } = settings;
  return {
    schema: 1,
    targets: structuredClone(targets),
    settings: searchSettings,
    skillNames: Object.fromEntries(data.skills.map((s) => [s.id, s.name])),
    jewelNames: Object.fromEntries(data.decorations.map((d) => [d.id, d.name])),
    provisional: false,
  };
}

export function compactBuildContext(context: BuildContext, build: BuildResult, sharing = false): BuildContext {
  const skillIds = new Set([...Object.keys(build.skillTotals).map(Number), ...context.targets.map((s) => s.skillId)]);
  const jewels: Record<number, number> = {};
  for (const p of build.placements) jewels[p.decorationId] = (jewels[p.decorationId] ?? 0) + 1;
  return {
    ...context,
    skillNames: Object.fromEntries([...skillIds].flatMap((id) => context.skillNames[id] ? [[id, context.skillNames[id]]] : [])),
    jewelNames: Object.fromEntries(Object.keys(jewels).flatMap((id) => context.jewelNames[Number(id)] ? [[id, context.jewelNames[Number(id)]]] : [])),
    ...(sharing ? {
      settings: { ...context.settings, decos: Object.keys(jewels).join(","), dc: JSON.stringify(jewels), od: "1", oa: "", ca: "" },
      restrictedInventory: true,
    } : {}),
  };
}

export type SavedBuild = {
  id: string;
  name: string;
  version: string;
  locale: string;
  build: BuildResult;
  context?: BuildContext;
  notes?: string;
};
const KEY = "mh-wilds-optimizer:saved-builds:v1";
export function isSavedBuild(value: unknown): value is SavedBuild {
  if (!value || typeof value !== "object") return false;
  const saved = value as SavedBuild,
    b = saved.build;
  const record = (v: unknown) =>
    !!v && typeof v === "object" && !Array.isArray(v);
  const points = (v: unknown) =>
    record(v) &&
    Object.values(v as object).every(
      (n) => Number.isInteger(n) && Number(n) >= 0,
    );
  const slots = (v: unknown) =>
    Array.isArray(v) &&
    v.length <= 3 &&
    v.every((n) => Number.isInteger(n) && n >= 1 && n <= 4);
  if (
    typeof saved.name !== "string" ||
    typeof saved.version !== "string" ||
    !record(b) ||
    typeof b.charmName !== "string" ||
    typeof b.tieKey !== "string" ||
    !record(b.armor) ||
    !["head", "chest", "arms", "waist", "legs"].every((k) =>
      Number.isInteger(b.armor[k as keyof typeof b.armor]),
    ) ||
    !points(b.skillTotals) ||
    !record(b.resist) ||
    !["fire", "water", "ice", "thunder", "dragon"].every((k) =>
      Number.isFinite(b.resist[k as keyof typeof b.resist]),
    ) ||
    ![
      b.defenseBase,
      b.defenseMax,
      b.leftoverSlotCapacity,
      b.wastedRequestedPoints,
    ].every(Number.isFinite) ||
    !slots(b.charmSlots) ||
    (b.weaponSlots !== undefined && !slots(b.weaponSlots)) ||
    !Array.isArray(b.placements) || b.placements.length > 24 ||
    !b.placements.every(
      (p) =>
        p &&
        Number.isInteger(p.decorationId) &&
        Number.isInteger(p.slotSizeUsed) && p.slotSizeUsed >= 1 && p.slotSizeUsed <= 4 &&
        (p.slotKind === undefined || ["armor", "weapon"].includes(p.slotKind)) &&
        (p.piece === undefined || ["head", "chest", "arms", "waist", "legs", "charm", "weapon"].includes(p.piece)) &&
        (p.slotIndex === undefined || (Number.isInteger(p.slotIndex) && p.slotIndex >= 0 && p.slotIndex < 3)),
    )
  )
    return false;
  if (
    b.equippedCharm &&
    (!slots(b.equippedCharm.slots) ||
      !points(b.equippedCharm.skills) ||
      (b.equippedCharm.provenance !== undefined && (!record(b.equippedCharm.provenance) ||
        b.equippedCharm.provenance.kind !== "reviewed" || typeof b.equippedCharm.provenance.title !== "string" ||
        typeof b.equippedCharm.provenance.url !== "string" || typeof b.equippedCharm.provenance.revision !== "string")) ||
      (b.equippedCharm.weaponSlots !== undefined &&
        !slots(b.equippedCharm.weaponSlots)))
  )
    return false;
  const kinds = ["head", "chest", "arms", "waist", "legs"] as const;
  if (b.armorPieces && (!record(b.armorPieces) || !kinds.every((kind) => {
    const p = b.armorPieces?.[kind];
    return p && p.id === b.armor[kind] && p.kind === kind && typeof p.name === "string" &&
      slots(p.slots) && points(p.skills) && Number.isFinite(p.defenseBase) &&
      Number.isFinite(p.defenseMax) &&
      (p.baseArmorId === undefined || (Number.isSafeInteger(p.baseArmorId) && p.baseArmorId > 0)) &&
      (p.crafting === undefined || (record(p.crafting) && Number.isSafeInteger(p.crafting.zenny) &&
        p.crafting.zenny >= 0 && Array.isArray(p.crafting.materials) &&
        p.crafting.materials.every((m) => record(m) && Number.isSafeInteger(m.id) && m.id > 0 &&
          typeof m.name === "string" && Number.isSafeInteger(m.quantity) && m.quantity > 0))) &&
      (p.upgradeSource === undefined || (record(p.upgradeSource) &&
        ["upgraded", "transcended"].includes(p.upgradeSource.state) &&
        Number.isSafeInteger(p.upgradeSource.stage) && p.upgradeSource.stage >= 1 && p.upgradeSource.stage <= 99 &&
        Number.isSafeInteger(p.upgradeSource.minHunterRank) && p.upgradeSource.minHunterRank >= 1 &&
        typeof p.upgradeSource.title === "string" && typeof p.upgradeSource.url === "string" &&
        typeof p.upgradeSource.revision === "string")) && record(p.resist) &&
      ["fire", "water", "ice", "thunder", "dragon"].every((k) =>
        Number.isFinite(p.resist[k as keyof typeof p.resist]));
  }))) return false;
  if (b.freeSlots !== undefined && (!Array.isArray(b.freeSlots) || b.freeSlots.length !== 9 ||
    !b.freeSlots.every((n) => Number.isSafeInteger(n) && n >= 0 && n <= 24))) return false;
  if (b.slotOpportunity !== undefined && (!record(b.slotOpportunity) ||
    !Number.isSafeInteger(b.slotOpportunity.supportedSkills) || b.slotOpportunity.supportedSkills < 0 ||
    !Number.isSafeInteger(b.slotOpportunity.compatibleTypes) || b.slotOpportunity.compatibleTypes < 0)) return false;
  if ([b.optionalSkillPoints, b.missingRequestedPoints, b.armorReplacements, b.equipmentReplacements, b.talismanReplacements, b.newDecorations, b.unownedArmor]
    .some((n) => n !== undefined && (!Number.isFinite(n) || n < 0))) return false;
  const valuesAreStrings = (v: unknown) =>
    record(v) && Object.values(v as object).every((entry) => typeof entry === "string");
  const context = saved.context;
  if (context !== undefined && (!context || context.schema !== 1 || typeof context.provisional !== "boolean" ||
    !Array.isArray(context.targets) || context.targets.length > 200 ||
    !context.targets.every((target) => target && validTarget(target)) ||
    !valuesAreStrings(context.settings) || !valuesAreStrings(context.skillNames) || !valuesAreStrings(context.jewelNames)))
    return false;
  if (saved.notes !== undefined && typeof saved.notes !== "string") return false;
  return true;
}
export function readSavedBuilds(): SavedBuild[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter(isSavedBuild) : [];
  } catch {
    return [];
  }
}
export function writeSavedBuilds(builds: SavedBuild[]): boolean {
  try {
    const previous = localStorage.getItem(KEY);
    if (previous) {
      const raw: unknown = JSON.parse(previous);
      if (!Array.isArray(raw) || raw.some((entry) => !isSavedBuild(entry))) {
        localStorage.setItem(KEY + ":legacy-backup", previous);
      }
    }
    localStorage.setItem(KEY, JSON.stringify(builds));
    return true;
  } catch {
    return false;
  }
}
export function buildChecklist(
  build: BuildResult,
  data: NormalizedData,
  saved?: Pick<SavedBuild, "locale" | "version" | "context">,
): string {
  const lines = [
    "MH Wilds build",
    `Database: ${saved?.version ?? data.version}`,
    `Locale: ${saved?.locale ?? data.locale}`,
    `Equipment defense: ${build.defenseBase} base / ${build.defenseMax} database maximum`,
  ];
  if (saved?.context?.provisional) lines.push("Provisional result from an incomplete search.");
  if (!saved?.context) lines.push("Original search targets unavailable.");
  else {
    lines.push("Original targets:");
    for (const target of saved.context.targets) {
      const name = saved.context.skillNames[target.skillId] ?? target.skillId;
      const effective = build.skillTotals[target.skillId] ?? 0;
      lines.push(`${name}: ${effective}/${target.level} (${target.optional ? "preferred" : "required"})`);
    }
  }
  for (const [kind, id] of Object.entries(build.armor))
    lines.push(
      `${kind}: ${build.armorPieces?.[kind as keyof typeof build.armor]?.name ?? data.armorById[id]?.name ?? `Unknown #${id}`}`,
    );
  lines.push(`Talisman: ${build.charmName}`);
  for (const p of build.placements)
    lines.push(
      `${p.piece ?? "equipment"} ${p.slotKind ?? "armor"} slot ${(p.slotIndex ?? 0) + 1} [${p.slotSizeUsed}]: ${saved?.context?.jewelNames[p.decorationId] ?? data.decorationsById[p.decorationId]?.name ?? p.decorationId}`,
    );
  lines.push(
    "Skills:",
    ...Object.entries(build.skillTotals).map(
      ([id, n]) => `${saved?.context?.skillNames[Number(id)] ?? data.skillsById[Number(id)]?.name ?? id}: ${n}`,
    ),
  );
  lines.push(
    "Stats exclude food, defensive-skill effects and conditional effects.",
  );
  return lines.join("\n");
}
export function downloadText(
  name: string,
  text: string,
  mime = "application/json",
): void {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
