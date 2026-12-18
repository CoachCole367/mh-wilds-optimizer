import { readMechanics, writeMechanics, validMechanics, reviewedTalismans, reviewedRollAllowed, questArmorIds, type ReviewedMechanics } from "./reviewedMechanics";
import { charmIdentity } from "./charmIdentity";
import { baseArmorId, readUpgradeTable, upgradeVariants, validUpgradeTable, writeUpgradeTable, type UpgradeTable } from "./upgradeTables";
import { craftingAvailability } from "./craftingInventory";
import { currentComparison } from "./currentComparison";
import { interfaceMarkup } from "./interfaceMarkup";
import "./style.css";
import { loadOptimizerData } from "./mhdbApi";
import { escapeAttr as attr, escapeText as esc } from "./html";
import { decodeShareStateV2, encodeShareStateV2 } from "./shareState";
import { preferenceValue, remainingSlots, validTarget } from "./objectives";
import { findAdditionalSkills, pieceSlots as slotsFor, placementAt, type AdditionalOutcome, type DisplaySlot } from "./additionalSkills";
import { jewelName, skillName, viewResults } from "./resultView";
import { suggestFlexDecorations, type FlexPresetMode } from "./flexSuggestions";
import { diagnose, type DiagnosticTrial } from "./diagnostics";
import { weaponTypes, weaponPreset } from "./presets";
import { readCurrent, readCurrentBackup, readPresets, validCurrent, writeCurrent, writePresets, type CurrentEquipment, type CurrentLoadout } from "./playerEquipment";
import { startSearch } from "./searchCoordinator";
import { buildTieKey } from "./optimizer";
import {
  readInventory,
  saveInventory,
  normalizeInventory,
  restoreInventory,
  STORAGE_KEY,
} from "../public/charm-inventory.js";
import {
  readSavedBuilds,
  isSavedBuild,
  writeSavedBuilds,
  downloadText,
  buildChecklist,
  type SavedBuild,
  type BuildContext,
  captureBuildContext,
  compactBuildContext,
} from "./buildStorage";
import { suggestCharmsForBuild } from "./charmSuggestions";
import type {
  ArmorKind,
  BuildResult,
  Charm,
  CharmRank,
  DesiredSkill,
  NormalizedData,
  OptimizeWorkerRequest,
  SlotSize,
  SkillPoints,
} from "./types";

const KINDS: ArmorKind[] = ["head", "chest", "arms", "waist", "legs"];
const LOCALES = [
  "en",
  "ja",
  "ko",
  "fr",
  "de",
  "es",
  "it",
  "pl",
  "pt-BR",
  "ru",
  "zh-Hans",
  "zh-Hant",
  "ar",
];
const SETTINGS_KEY = "mh-wilds-optimizer:settings:v3";
const ALIASES: Record<number, string> = {
  57: "wex weakness exploit",
  102: "ee evade extender",
  22: "cb critical boost",
  3: "ce critical eye",
  144: "agi agitator",
  14: "con constitution",
  105: "sr stun resistance",
  122: "db divine blessing",
};
const root = document.querySelector<HTMLDivElement>("#app")!;
root.innerHTML = interfaceMarkup(LOCALES);
document.querySelector("#weapon-type")!.innerHTML = '<option value="">No/custom weapon</option>' +
  weaponTypes.map((type) => `<option value="${attr(type)}">${esc(type)}</option>`).join("");

const $ = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const value = (id: string) => $<HTMLInputElement>(id).value;
const checked = (id: string) => $<HTMLInputElement>(id).checked;
const integer = (id: string, min: number, max: number) =>
  Math.min(max, Math.max(min, Math.floor(Number(value(id)) || min)));
type Override = { defense: number; slots: SlotSize[]; state: string };
let data: NormalizedData | null = null,
  resultData: NormalizedData | null = null;
let desired: DesiredSkill[] = [],
  owned: Charm[] = readInventory(),
  selected = new Set<number>(),
  counts: Record<number, number> = {},
  favorites = new Set<number>();
let locks: Partial<Record<ArmorKind, number>> = {},
  exclusions = new Set<number>(),
  overrides: Record<number, Override> = {},
  weaponSkills: SkillPoints = {};
let results: BuildResult[] = [],
  saved = readSavedBuilds(),
  pins: BuildResult[] = [],
  visibleSkills = 20,
  visibleResults = 10,
  runId = 0;
let active: ReturnType<typeof startSearch> | null = null,
  loading = false,
  stale = false,
  linkedBuild: SavedBuild | null = null;
let dataLoadId = 0;
let linkedCharm: Charm | undefined;
let displayedSave: SavedBuild | null = null;
let resultContext: BuildContext | undefined;
let selectedBuildKey: string | undefined;
let manuallySelectedBuild = false;
let runState: "idle" | "running" | "complete" | "empty" | "cancelled" | "failed" = "idle";
let loadedRolls: { set: string; group: string } | undefined;
let lastEquipmentDraft: { locks: typeof locks; exclusions: Set<number> } | undefined;
let current = readCurrent();
let upgradeTable = readUpgradeTable();
let mechanicsTable = readMechanics();
let mechanicsCache: { table?: ReviewedMechanics; data?: NormalizedData; valid?: ReviewedMechanics } = {};
let materialDraft: Record<number, number> | undefined;
let zennyDraft: string | undefined;
let presets = readPresets();
let diagnosticCancel: (() => void) | undefined;
let pendingGear = new Map<number, "lock" | "exclude">();
const resultTargets = () => resultContext?.targets ?? [];

function status(text: string): void {
  $("run-status").textContent = text;
}
function parseJson<T>(text: string | null | undefined, fallback: T): T {
  try {
    return text ? (JSON.parse(text) as T) : fallback;
  } catch {
    return fallback;
  }
}
function slots(text: string): SlotSize[] {
  if (!text.trim()) return [];
  const values = text
    .split(/[,\s-]+/)
    .filter(Boolean)
    .map(Number);
  if (
    values.length > 3 ||
    values.some((n) => !Number.isInteger(n) || n < 0 || n > 3)
  )
    throw new Error("Enter up to three slot sizes 0–3, such as 3,2,1.");
  return values.filter((n) => n > 0) as SlotSize[];
}
function inventoryRanks(charms: Charm[]): CharmRank[] {
  return charms.map((c, i) => ({
    id: -(i + 1),
    charmId: -(i + 1),
    name: c.name,
    level: 0,
    rarity: c.rarity ?? 0,
    skills: Object.fromEntries(
      Object.entries(c.skills).map(([id, n]) => [Number(id), n]),
    ),
    slots: c.slots.filter((n) => n > 0) as SlotSize[],
    weaponSlots: c.weaponSlot ? [c.weaponSlot as SlotSize] : [],
  }));
}
function settings(): Record<string, string> {
  return {
    loc: value("locale"),
    cm: value("mode"),
    ds: desired
      .map((s) => `${s.skillId}:${s.level}${s.optional ? ":optional" : ""}`)
      .join(","),
    du: JSON.stringify(desired.filter((target) => target.weight !== undefined || target.breakpoints !== undefined)
      .map(({ skillId, weight, breakpoints }) => ({ skillId, weight, breakpoints }))),
    dsMode: value("discovery"),
    nc: checked("allow-no-charm") ? "1" : "0",
    wt: value("weapon-type"),
    mr: value("max-replacements"),
    er: value("max-equipment-replacements"),
    av: value("armor-availability"),
    oo: checked("only-owned-armor") ? "1" : "0",
    decos: [...selected].join(","),
    dc: JSON.stringify(counts),
    od: checked("owned-decos") ? "1" : "0",
    aa: checked("alpha") ? "1" : "0",
    ag: checked("gamma") ? "1" : "0",
    r: value("result-limit"),
    t: value("workers"),
    nmm: value("missing"),
    sort: value("sort"),
    rank: value("armor-rank"),
    rarity: value("rarity"),
    hr: value("hr"),
    up: value("upgrade"),
    locks: JSON.stringify(locks),
    excluded: JSON.stringify([...exclusions]),
    overrides: JSON.stringify(overrides),
    ws: value("weapon-set"),
    wg: value("weapon-group"),
    wslots: value("weapon-slots"),
    wskills: JSON.stringify(weaponSkills),
    fp: value("flex-preset"),
    favorites: JSON.stringify([...favorites]),
    version: data?.version ?? "unknown",
  };
}
function storeSettings(): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings()));
  } catch {
    /* Session remains usable. */
  }
}
function numericRecord(
  text: string | undefined,
  min: number,
  max: number,
): Record<string, number> {
  const raw = parseJson<unknown>(text, {});
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  return Object.fromEntries(
    Object.entries(raw).filter(
      ([, n]) =>
        typeof n === "number" && Number.isInteger(n) && n >= min && n <= max,
    ),
  );
}
function idList(text: string | undefined): number[] {
  const raw = parseJson<unknown>(text, []);
  return Array.isArray(raw)
    ? raw.filter((n) => Number.isInteger(n) && n > 0)
    : [];
}
function validOverrides(text: string | undefined): Record<number, Override> {
  const raw = parseJson<unknown>(text, {});
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  return Object.fromEntries(
    Object.entries(raw).filter(
      ([id, o]) =>
        Number.isInteger(Number(id)) &&
        o &&
        typeof o.defense === "number" &&
        Number.isInteger(o.defense) &&
        o.defense >= 0 &&
        o.defense <= 999 &&
        Array.isArray(o.slots) &&
        o.slots.length <= 3 &&
        o.slots.every((s: number) => Number.isInteger(s) && s > 0 && s <= 3) &&
        typeof o.state === "string",
    ),
  );
}

function restoreSettings(): void {
  let local: Record<string, string> = {};
  try {
    local = parseJson(localStorage.getItem(SETTINGS_KEY), {});
  } catch {
    /* Storage optional. */
  }
  const shared = decodeShareStateV2(location.hash);
  const query = location.search.length <= 40_000 ? Object.fromEntries(new URLSearchParams(location.search)) : {};
  const input = (shared?.build ? local : shared ?? (location.search ? query : local)) ?? {};

  const fields: Record<string, string> = {
    loc: "locale",
    dsMode: "discovery",
    wt: "weapon-type",
    mr: "max-replacements",
    er: "max-equipment-replacements",
    av: "armor-availability",
    cm: "mode",
    r: "result-limit",
    t: "workers",
    nmm: "missing",
    sort: "sort",
    rank: "armor-rank",
    rarity: "rarity",
    hr: "hr",
    up: "upgrade",
    fp: "flex-preset",
    wslots: "weapon-slots",
  };
  for (const [key, id] of Object.entries(fields))
    if (input[key] !== undefined) $<HTMLInputElement>(id).value = input[key];
  if (!LOCALES.includes(value("locale")))
    $<HTMLSelectElement>("locale").value = "en";
  if (!["off", "owned", "suggest", "reviewed"].includes(value("mode")))
    $<HTMLSelectElement>("mode").value = "off";
  for (const [key, id] of [
    ["aa", "alpha"],
    ["ag", "gamma"],
    ["od", "owned-decos"],
    ["nc", "allow-no-charm"],
    ["oo", "only-owned-armor"],
  ])
    if (input[key] !== undefined)
      $<HTMLInputElement>(id).checked = input[key] === "1";
  desired = (input.ds ?? "")
    .split(",")
    .map((s) => {
      const [id, n, opt] = s.split(":");
      return {
        skillId: Number(id),
        level: Number(n),
        optional: opt === "optional",
      };
    })
    .filter(
      (s) =>
        Number.isInteger(s.skillId) &&
        s.skillId > 0 &&
        Number.isInteger(s.level) &&
        s.level > 0,
    );
  const priority = parseJson<unknown>(input.du, []);
  if (Array.isArray(priority)) desired = desired.map((target) => {
    const scoring = priority.find((p) => p && p.skillId === target.skillId);
    const next = { ...target, weight: scoring?.weight, breakpoints: scoring?.breakpoints };
    return validTarget(next) ? next : target;
  });
  selected = new Set(
    (input.decos ?? "")
      .split(",")
      .map(Number)
      .filter((n) => Number.isInteger(n) && n > 0),
  );
  counts = numericRecord(input.dc, 0, 99);
  locks = Object.fromEntries(
    Object.entries(numericRecord(input.locks, 1, 1000000)).filter(([k]) =>
      KINDS.includes(k as ArmorKind),
    ),
  );
  exclusions = new Set(idList(input.excluded));
  overrides = validOverrides(input.overrides);
  weaponSkills = numericRecord(input.wskills, 1, 99);
  favorites = new Set(idList(input.favorites));
  loadedRolls = { set: input.ws ?? "", group: input.wg ?? "" };
  if (input.charm && !input.build) {
    try {
      // Legacy links can carry a session-only talisman. Persistent inventory
      // always remains the source for library edits and exports.
      linkedCharm = normalizeInventory([JSON.parse(input.charm)])[0];
      $<HTMLSelectElement>("mode").value = "owned";
    } catch {
      status("The shared talisman could not be read.");
    }
  }
  const buildLink = shared?.build ?? input.build;
  if (buildLink) {
    const candidate: unknown = parseJson(buildLink, null);
    if (isSavedBuild(candidate)) linkedBuild = candidate;
    else status("The shared build snapshot is invalid.");
  }
  if (location.hash.includes("s2=") && !shared)
    status("This shared link is invalid or too large.");
  if (input.version) $("data-status").dataset.linkVersion = input.version;
  $("deco-list").dataset.initial =
    (input.decos ?? "all") === "all" ? "all" : "selected";
}
function changed(): void {
  diagnosticCancel?.();
  if (active) {
    const obsolete = active;
    active = null;
    runState = results.length ? "cancelled" : "idle";
    runId++;
    obsolete.cancel();
    $("progress").hidden = true;
    setBusy(false);
  }
  stale = results.length > 0;
  $("diagnostics").replaceChildren();
  status(
    stale
      ? "Settings changed. Find builds again to apply them."
      : "Ready when you are.",
  );
  renderResults();
  renderMode();
  storeSettings();
  updateButtons();
}
function updateButtons(): void {
  $<HTMLSelectElement>("locale").disabled = loading || !!active;
  $<HTMLButtonElement>("optimize").disabled =
    loading || !!active || !data || !desired.length;
  $<HTMLButtonElement>("stop").disabled = !active;
  $("search-availability").textContent = loading ? "Loading equipment data." :
    active ? "" : !data ? "Search requires equipment data." :
    !desired.length ? "Choose at least one required or preferred target." : "";
  $<HTMLButtonElement>("refresh-data").disabled = loading || !!active;
}
function setBusy(busy: boolean): void {
  root
    .querySelectorAll<
      HTMLInputElement | HTMLSelectElement | HTMLButtonElement
    >("input,select,button")
    .forEach((e) => {
      if (e.id === "stop" || !e.closest("#setup")) return;
      e.disabled = busy;
      if (!busy && e.dataset.addSkill)
        e.disabled = desired.some((target) => target.skillId === Number(e.dataset.addSkill));
    });
  $("inventory").toggleAttribute("inert", busy);
  renderSetLevels();
  updateButtons();
}
function renderMode(): void {
  $("mode-help").textContent =
    value("mode") === "owned"
      ? "Equips exactly one talisman from your library, including its weapon slot."
      : value("mode") === "reviewed"
        ? "Uses one user-reviewed talisman roll from the imported table. Ownership and drop probabilities are unknown."
      : value("mode") === "suggest"
        ? "Explores an unverified sample of hypothetical talismans. These are requirement ideas, not guaranteed legal rolls or farming probabilities."
        : "Uses one craftable talisman or no talisman. Decorations are fitted during search.";
  if (value("mode") === "owned") $<HTMLDetailsElement>("inventory").open = true;
  $("inventory-summary").textContent =
    `${owned.length} owned talismans${linkedCharm ? " · one session-only shared talisman" : ""}.`;
  $("equipment-summary").textContent = [
    value("weapon-type") || "No/custom weapon", value("weapon-slots") ? `weapon slots ${value("weapon-slots")}` : "no weapon slots",
    `${Object.keys(locks).length} locks`, `${exclusions.size} excluded`, `${Object.keys(overrides).length} upgrades`,
    value("armor-rank") === "all" ? "all ranks" : `${value("armor-rank")} rank`,
    `rarity ≤ ${value("rarity")}`, !checked("alpha") ? "α excluded" : "", !checked("gamma") ? "γ excluded" : "",
    value("upgrade") === "base" ? "base defense" : "", checked("owned-decos") ? "owned quantities" : "unlimited copies",
    value("weapon-set") ? "actual set roll" : "", value("weapon-group") ? "actual group roll" : "",
  ].filter(Boolean).join(" · ");
}
function renderSkills(): void {
  if (!data) return;
  const q = value("skill-search").normalize("NFKC").toLocaleLowerCase(),
    kind = value("skill-type");
  const matching = data.skills.filter(
    (s) =>
      (kind === "all" ||
        kind === s.kind ||
        (kind === "favorites" && favorites.has(s.id))) &&
      `${s.name.toLocaleLowerCase()} ${ALIASES[s.id] ?? ""}`.includes(q),
  );
  $("skill-options").innerHTML =
    matching
      .slice(0, visibleSkills)
      .map(
        (s) =>
          `<div class="skill-choice"><button data-add-skill="${s.id}" ${desired.some((d) => d.skillId === s.id) ? "disabled" : ""}>${esc(s.name)} <small>${esc(s.kind)} · max ${s.maxLevel}</small></button><button data-favorite="${s.id}" aria-label="${favorites.has(s.id) ? "Unfavorite" : "Favorite"} ${attr(s.name)}" aria-pressed="${favorites.has(s.id)}">${favorites.has(s.id) ? "★" : "☆"}</button></div>`,
      )
      .join("") || "<p>No matching skills.</p>";
  $("more-skills").hidden = matching.length <= visibleSkills;
}
function renderSetTargets(): void {
  if (!data) return;
  const select = $<HTMLSelectElement>("set-target");
  const previous = select.value;
  select.innerHTML = data.skills
    .filter((s) => s.kind === "set" || s.kind === "group")
    .map(
      (s) =>
        `<option value="${s.id}">${esc(s.name)} (${s.kind} bonus)</option>`,
    )
    .join("");
  if (data.skillsById[Number(previous)]) select.value = previous;
  renderSetLevels();
}
function renderSetLevels(): void {
  if (!data) return;
  const id = Number(value("set-target")),
    skill = data.skillsById[id];
  const level = $<HTMLSelectElement>("set-level");
  const previous = level.value;
  level.innerHTML = skill
    ? Array.from(
        { length: skill.maxLevel },
        (_, i) => `<option value="${i + 1}">Level ${i + 1}</option>`,
      ).join("")
    : "";
  if ([...level.options].some((o) => o.value === previous))
    level.value = previous;
  const selectedRoll = skill?.kind === "group" ? value("weapon-group") : value("weapon-set");
  const selectedSet = data.armorSetsById[Number(selectedRoll)];
  const contributesTo = (set: NormalizedData["armorSetsById"][number]) => !!selectedRoll &&
    (skill?.kind === "group" ? String(set.groupBonusId) === selectedRoll :
      !!selectedSet && (set.bonusId !== null ? set.bonusId === selectedSet.bonusId : set.id === selectedSet.id));
  const sets = Object.values(data.armorSetsById);
  const ranks = sets.flatMap((set) =>
    (skill?.kind === "group" ? set.groupBonusRanks : set.bonusRanks)
      .filter((rank) => rank.skills[id])
      .map((rank) => `${rank.pieces} pieces → level ${rank.skills[id]}`));
  const contributes = sets.some((set) => contributesTo(set) &&
    (skill?.kind === "group" ? set.groupBonusRanks : set.bonusRanks).some((rank) => rank.skills[id]));
  $("set-thresholds").textContent =
    ([...new Set(ranks)].join(" · ") || "No bonus thresholds available in this dataset.") +
    (contributes ? " · chosen weapon roll contributes one piece." : "");
  $<HTMLButtonElement>("set-add").disabled = !skill || !!active;
}
function addRequiredTarget(id: number, level = 1): void {
  if (active || !data?.skillsById[id]) return;
  const existing = desired.find((d) => d.skillId === id);
  if (existing) {
    existing.level = level;
    existing.optional = false;
  } else desired.push({ skillId: id, level });
  renderDesired();
  renderSkills();
  renderDecos();
  changed();
}
function renderDesired(): void {
  if (!data) return;
  $("desired-list").innerHTML =
    desired
      .map((d) => {
        const s = data!.skillsById[d.skillId];
        if (!s) return `<article class="target-row">Unavailable skill #${d.skillId} <button data-remove-skill="${d.skillId}">Remove</button></article>`;
        return `<article class="target-row"><strong>${esc(s.name)}</strong><div class="level-picker">${Array.from({ length: s.maxLevel }, (_, i) => `<button data-skill-level="${d.skillId}" data-level="${i + 1}" aria-label="${attr(s.name)} level ${i + 1}" aria-pressed="${d.level === i + 1}" class="level-btn ${d.level === i + 1 ? "active" : ""}">${i + 1}</button>`).join("")}</div><label><input type="checkbox" data-optional="${d.skillId}" ${d.optional ? "checked" : ""}/>Preferred</label>${d.optional ? `<label class="field">Priority for ${esc(s.name)}<input type="number" min="1" max="10" data-weight="${d.skillId}" value="${d.weight ?? 1}"/></label><label class="field">Utility awarded at each level<input data-breakpoints="${d.skillId}" placeholder="e.g. 0,0,4" value="${attr(d.breakpoints?.join(",") ?? "")}"/></label>` : ""}<button data-remove-skill="${d.skillId}" aria-label="Remove ${attr(s.name)}">Remove</button><details><summary>Effects and activation</summary><p>${esc(s.description)}</p>${Object.entries(
          s.rankDescriptions,
        )
          .map(([lv, text]) => `<p>Level ${lv}: ${esc(text)}</p>`)
          .join("")}</details></article>`;
      })
      .join("") ||
    "<p>No targets yet. Add a skill or try the comfort example.</p>";
  updateButtons();
}
function usableDecorations() {
  if (!data) return [];
  let weapon = false;
  try {
    weapon =
      slots(value("weapon-slots")).length > 0 ||
      owned.some((c) => !!c.weaponSlot) ||
      desired.some((d) => data!.skillsById[d.skillId]?.kind === "weapon");
  } catch {
    /* Search validates inputs. */
  }
  return data.decorations
    .filter((d) => d.kind === "armor" || (weapon && d.kind === "weapon"))
    .sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id);
}
function renderDecos(): void {
  if (!data) return;
  const all = usableDecorations(),
    q = value("deco-search").toLocaleLowerCase(),
    visible = all.filter((d) =>
      (value("deco-filter") === "all" || value("deco-filter") === d.kind ||
        (value("deco-filter") === "owned" && counts[d.id] > 0) ||
        (value("deco-filter") === "relevant" && desired.some((target) => d.skills[target.skillId]))) &&
      `${d.name} ${d.kind} ${d.slotReq} ${Object.keys(d.skills)
        .map((id) => data!.skillsById[Number(id)]?.name)
        .join(" ")}`
        .toLocaleLowerCase()
        .includes(q),
    );
  $("deco-list").innerHTML = $<HTMLDetailsElement>("deco-controls").open ? visible
    .map(
      (d) =>
        `<div class="deco-row"><label><input type="checkbox" data-deco="${d.id}" ${selected.has(d.id) ? "checked" : ""}/><span>${esc(d.name)} <small>[${d.slotReq}] ${esc(d.kind)} · ${Object.entries(
          d.skills,
        )
          .map(
            ([id, n]) =>
              `${esc(data!.skillsById[Number(id)]?.name ?? id)} +${n}`,
          )
          .join(
            ", ",
          )}</small></span></label>${checked("owned-decos") ? `<label class="deco-count">Owned<input type="number" min="0" max="99" data-count="${d.id}" value="${counts[d.id] ?? 0}" aria-label="Owned copies of ${attr(d.name)}"/></label>` : ""}</div>`,
    )
    .join("") : "";
  $("deco-summary").textContent =
    `${all.filter((d) => selected.has(d.id)).length}/${all.length} usable types selected; ${visible.length} match your search.`;
}
function currentMechanics(): ReviewedMechanics | undefined {
  if (mechanicsCache.table === mechanicsTable && mechanicsCache.data === data) return mechanicsCache.valid;
  const valid = data && mechanicsTable && validMechanics(mechanicsTable, data) ? mechanicsTable : undefined;
  mechanicsCache = { table: mechanicsTable, data: data ?? undefined, valid };
  return valid;
}
function renderMechanicsStatus(message = ""): void {
  const table = currentMechanics();
  $("mechanics-status").textContent = message || (table
    ? `${table.source.title} · ${table.source.revision} · ${table.quests.length} quests, ${table.weaponRolls.length} weapon tables, ${table.talismans.length} talismans, ${table.presets.length} presets`
    : mechanicsTable ? "Stored table does not match the loaded database." : "No reviewed mechanics table imported.");
  if (table && !message) {
    const link = document.createElement("a");
    link.href = table.source.url; link.target = "_blank"; link.rel = "noopener noreferrer";
    link.textContent = "View reviewed source"; $("mechanics-status").append(" · ", link);
  }
}
$("mechanics-template").addEventListener("click", () => {
  if (!data) { status("Load equipment data first."); return; }
  downloadText("mh-wilds-mechanics-template.json", JSON.stringify({ schema: 1, datasetVersion: data.version,
    source: { title: "", url: "", revision: "", released: true }, quests: [], weaponRolls: [], talismans: [], presets: [] }, null, 2));
});
$("mechanics-file").addEventListener("change", async (event) => {
  const input = event.target as HTMLInputElement, file = input.files?.[0];
  if (!file) return;
  try {
    if (!data || file.size > 5_000_000) throw new Error("Load equipment data and use a table under 5 MB.");
    const parsed: unknown = JSON.parse(await file.text());
    if (!validMechanics(parsed, data)) throw new Error("Invalid mechanics table, source or database version.");
    if (!writeMechanics(parsed)) throw new Error("Could not save the table.");
    mechanicsTable = parsed; renderMechanicsStatus(); renderQuests(); changed();
  } catch (error) { renderMechanicsStatus(error instanceof Error ? error.message : "Import failed."); }
  finally { input.value = ""; }
});
$("mechanics-restore").addEventListener("click", () => {
  const previous = readMechanics(true);
  if (!previous || !data || !validMechanics(previous, data)) { renderMechanicsStatus("No compatible backup table."); return; }
  if (!writeMechanics(previous)) { renderMechanicsStatus("Could not restore the table."); return; }
  mechanicsTable = previous; renderMechanicsStatus(); renderQuests(); changed();
});
function renderQuests(): void {
  const table = currentMechanics();
  if (!table) { $("quest-options").textContent = "Import a reviewed quest table first."; return; }
  const selected = new Set(current.unlockedQuests ?? []);
  const query = value("quest-search").trim().toLocaleLowerCase();
  const quests = table.quests.filter((q) => query ? q.name.toLocaleLowerCase().includes(query) || q.id.toLocaleLowerCase().includes(query) : selected.has(q.id));
  $("quest-options").innerHTML = quests.slice(0, 50).map((q) =>
    `<label class="checkbox-line"><input type="checkbox" data-quest="${attr(q.id)}" ${selected.has(q.id) ? "checked" : ""}/>${esc(q.name)} · ${q.status} · HR ${q.minHunterRank}</label>`).join("") +
    (quests.length > 50 ? "<p>Narrow your quest search to see more.</p>" : "");
}
$("quest-search").addEventListener("input", renderQuests);
$("quest-options").addEventListener("change", (event) => {
  const input = event.target as HTMLInputElement, id = input.dataset.quest;
  if (!id) return;
  const selected = new Set(current.unlockedQuests ?? []);
  if (input.checked) selected.add(id); else selected.delete(id);
  updateCurrent({ ...current, unlockedQuests: [...selected] });
});
function renderUpgradeStatus(message = ""): void {
  const valid = !!(data && upgradeTable && validUpgradeTable(upgradeTable, data));
  $("upgrade-table-status").textContent = message || (valid
    ? `${upgradeTable!.source.title} · ${upgradeTable!.source.revision} · ${upgradeTable!.variants.length} reviewed stages for ${upgradeTable!.datasetVersion}`
    : upgradeTable ? "Stored table does not match the loaded database version." : "No reviewed table imported.");
  if (valid) {
    const link = document.createElement("a");
    link.href = upgradeTable!.source.url; link.target = "_blank"; link.rel = "noopener noreferrer";
    link.textContent = "View reviewed source"; $("upgrade-table-status").append(" · ", link);
  }
}
$("upgrade-template").addEventListener("click", () => {
  if (!data) { status("Load equipment data first."); return; }
  downloadText("mh-wilds-upgrades-template.json", JSON.stringify({ schema: 1, datasetVersion: data.version,
    source: { title: "", url: "", revision: "", released: true }, variants: [] }, null, 2));
});
$("upgrade-table-file").addEventListener("change", async (event) => {
  const input = event.target as HTMLInputElement, file = input.files?.[0];
  if (!file) return;
  try {
    if (!data || file.size > 5_000_000) throw new Error("Load equipment data and use a table under 5 MB.");
    const parsed: unknown = JSON.parse(await file.text());
    if (!validUpgradeTable(parsed, data)) throw new Error("Invalid table, source, rank guard or database version.");
    if (!writeUpgradeTable(parsed)) throw new Error("Could not save the table. Previous data remains available.");
    upgradeTable = parsed; renderUpgradeStatus(); changed();
  } catch (error) { renderUpgradeStatus(error instanceof Error ? error.message : "Import failed."); }
  finally { input.value = ""; }
});
$("upgrade-restore").addEventListener("click", () => {
  const previous = readUpgradeTable(true);
  if (!previous || !data || !validUpgradeTable(previous, data)) { renderUpgradeStatus("No compatible backup table."); return; }
  if (!writeUpgradeTable(previous)) { renderUpgradeStatus("Could not restore the table."); return; }
  upgradeTable = previous; renderUpgradeStatus(); changed();
});
function renderEquipment(): void {
  if (!data) return;
  renderUpgradeStatus();
  renderMechanicsStatus();
  const rollTable = currentMechanics()?.weaponRolls.find((r) => r.weaponType === value("weapon-type"));
  $("roll-provenance").textContent = rollTable
    ? "Reviewed weapon table available. Selected combinations are checked when searching."
    : "No reviewed roll table for this weapon. Entered rolls remain unverified.";
  const armor = Object.values(data.armorById);
  $("availability-help").textContent = `Database recipes available for ${armor.filter((p) => p.crafting).length}/${armor.length} armor pieces. Quest unlocks remain unknown. Material filtering checks the whole set against your recorded inventory.`;
  const searchKey = (name: string) => name.normalize("NFKC").toLocaleLowerCase()
    .replace(/α/g, "alpha").replace(/β/g, "beta").replace(/γ/g, "gamma");
  const matches = (name: string, query: string) => searchKey(name).includes(searchKey(query.trim()));
  const armorQuery = value("armor-search");
  const listArmor = (pieces: Iterable<NormalizedData["armorById"][number]>, selectedId?: number) =>
    Array.from(pieces).filter((p) => p.id === selectedId || matches(p.name, armorQuery))
      .sort((a, b) => a.name.localeCompare(b.name, data!.locale) || a.id - b.id);
  $("armor-locks").innerHTML = KINDS.map(
    (k) =>
      `<label class="field">Lock ${k}<select data-lock="${k}"><option value="">Any ${k} piece</option>${listArmor(data!.armorByKind[k], locks[k]).map((p) => `<option value="${p.id}" ${locks[k] === p.id ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select></label>`,
  ).join("");
  $("excluded").innerHTML = [...exclusions]
    .map(
      (id) =>
        `<button data-include="${id}">Include ${esc(data!.armorById[id]?.name ?? String(id))} again</button>`,
    )
    .join("");
  const override = $<HTMLSelectElement>("override-piece");
  const oldOverride = Number(override.value);
  override.innerHTML = listArmor(Object.values(data.armorById), oldOverride)
    .map((p) => `<option value="${p.id}" ${p.id === oldOverride ? "selected" : ""}>${esc(p.name)}</option>`)
    .join("");
  const sets = Object.values(data.armorSetsById),
    ss = $<HTMLSelectElement>("weapon-set"),
    gs = $<HTMLSelectElement>("weapon-group"),
    oldSet = loadedRolls?.set ?? ss.value,
    oldGroup = loadedRolls?.group ?? gs.value;
  loadedRolls = undefined;
  const weaponQuery = value("weapon-search");
  const bonusMatch = (set: (typeof sets)[number], group: boolean) =>
    matches(set.name + " " + Object.keys((group ? set.groupBonusRanks : set.bonusRanks)[0]?.skills ?? {})
      .map((id) => data?.skillsById[Number(id)]?.name).join(" "), weaponQuery);
  ss.innerHTML =
    '<option value="">No weapon set roll</option>' +
    sets
      .filter((s) => s.bonusId !== null && (String(s.id) === oldSet || bonusMatch(s, false)))
      .map(
        (s) =>
          `<option value="${s.id}">${esc(s.name)} — ${esc(
            Object.keys(s.bonusRanks[0]?.skills ?? {})
              .map((id) => data!.skillsById[Number(id)]?.name)
              .join(", "),
          )}</option>`,
      )
      .join("");
  const groups = [
    ...new Map(
      sets
        .filter((s) => s.groupBonusId !== null)
        .map((s) => [s.groupBonusId, s]),
    ).values(),
  ];
  gs.innerHTML =
    '<option value="">No weapon group roll</option>' +
    groups.filter((s) => String(s.groupBonusId) === oldGroup || bonusMatch(s, true))
      .map(
        (s) =>
          `<option value="${s.groupBonusId}">${esc(
            Object.keys(s.groupBonusRanks[0]?.skills ?? {})
              .map((id) => data!.skillsById[Number(id)]?.name)
              .join(", "),
          )}</option>`,
      )
      .join("");
  ss.value = [...ss.options].some((option) => option.value === oldSet) ? oldSet : "";
  gs.value = [...gs.options].some((option) => option.value === oldGroup) ? oldGroup : "";
  $<HTMLSelectElement>("weapon-skill").innerHTML = data.skills
    .filter((s) => s.kind === "weapon" && matches(s.name, weaponQuery))
    .map((s) => `<option value="${s.id}">${esc(s.name)}</option>`)
    .join("");
  $("weapon-skills").innerHTML = Object.entries(weaponSkills)
    .map(
      ([id, n]) =>
        `<button data-remove-weapon="${id}">${esc(data!.skillsById[Number(id)]?.name ?? id)} ${n} · Remove</button>`,
    )
    .join("");
  $("overrides-summary").textContent = Object.entries(overrides)
    .map(
      ([id, o]) =>
        `${data!.armorById[Number(id)]?.name ?? id}: ${o.state}, DEF ${o.defense}, slots ${o.slots.join("-") || "none"}`,
    )
    .join("; ");
}
let equipmentCache: { source: NormalizedData; table?: UpgradeTable; key: string; data: NormalizedData } | undefined;
function effectiveData(): NormalizedData {
  const key = JSON.stringify([value("upgrade"), [...exclusions], overrides, value("hr")]);
  if (equipmentCache?.source === data && equipmentCache?.table === upgradeTable && equipmentCache?.key === key) return equipmentCache.data;
  const table = value("upgrade") === "verified" && upgradeTable && validUpgradeTable(upgradeTable, data!) ? upgradeTable : undefined;
  const stages = new Map<number, UpgradeTable["variants"]>();
  for (const stage of table?.variants ?? []) {
    const list = stages.get(stage.armorId) ?? [];
    list.push(stage); stages.set(stage.armorId, list);
  }
  const next = { ...data!, armorByKind: { ...data!.armorByKind }, armorById: { ...data!.armorById } };
  for (const kind of KINDS)
    next.armorByKind[kind] = next.armorByKind[kind]
      .flatMap((p) => {
        const entry = overrides[p.id];
        if (table && (!entry || (entry.state === "Transcended" && integer("hr", 1, 999) < 100))) {
          const variants = upgradeVariants(p, table, integer("hr", 1, 999), stages.get(p.id) ?? []);
          for (const variant of variants) next.armorById[variant.id] = variant;
          return variants;
        }
        const o = value("upgrade") === "base" || (entry?.state === "Transcended" && integer("hr", 1, 999) < 100)
          ? undefined : entry,
          piece = o
            ? {
                ...p,
                slots: o.slots,
                defenseMax: o.defense,
                upgradeState: "custom" as const,
              }
            : value("upgrade") === "base" ? { ...p, defenseMax: p.defenseBase, upgradeState: "base" as const } : p;
        next.armorById[p.id] = piece;
        return [piece];
      }).filter((p) => !exclusions.has(baseArmorId(p)));
  equipmentCache = { source: data!, table: upgradeTable, key, data: next };
  return next;
}
function makeRequest(): OptimizeWorkerRequest {
  if (value("upgrade") === "verified" && (!data || !upgradeTable || !validUpgradeTable(upgradeTable, data)))
    throw new Error("Import a reviewed upgrade table matching the loaded database version first.");
  const mechanics = currentMechanics();
  if (value("mode") === "reviewed" && !mechanics?.talismans.length)
    throw new Error("Import a compatible reviewed talisman table first.");
  const setRoll = value("weapon-set") ? Number(value("weapon-set")) : null;
  const groupRoll = value("weapon-group") ? Number(value("weapon-group")) : null;
  if (mechanics && reviewedRollAllowed(mechanics, value("weapon-type"), setRoll, groupRoll) === false)
    throw new Error("The selected weapon bonus combination is absent from the reviewed table for this weapon type.");
  const availability = value("armor-availability");
  if (["unlocked", "permanent", "event", "limited"].includes(availability) && !mechanics?.quests.length)
    throw new Error("Import compatible reviewed quest data before filtering by quests.");
  const next = effectiveData(),
    pool = value("mode") === "owned" ? inventoryRanks(linkedCharm ? [...owned, linkedCharm] : owned) :
      value("mode") === "reviewed" ? reviewedTalismans(mechanics!) : undefined;
  if (value("mode") === "owned" && !pool?.length && !checked("allow-no-charm"))
    throw new Error("Add or import a talisman first.");
  const supported = pool?.filter((c) => Object.entries(c.skills).every(([id, n]) =>
    next.skillsById[Number(id)] && n <= next.skillsById[Number(id)].maxLevel &&
    ["armor", "weapon"].includes(next.skillsById[Number(id)].kind)));
  const skipped = (pool?.length ?? 0) - (supported?.length ?? 0);
  if (skipped > 0) $("inventory-summary").textContent =
    `${skipped} talisman(s) have unknown skills or unsupported levels. They remain in your library.`;
  if (supported && !supported.length && !checked("allow-no-charm"))
    throw new Error("None of the talismans can be verified against the loaded data.");
  if (value("max-equipment-replacements") !== "" && (!current.loadout || KINDS.some((kind) => !current.armor[kind]))) throw new Error("Record all five armor pieces and a current loadout before limiting equipment replacements.");
  if (value("armor-availability") === "craftable" && (current.materials === undefined || current.zenny === undefined))
    throw new Error("Record crafting materials and zenny before filtering by crafting inventory.");
  const request: OptimizeWorkerRequest = {
    data: next,
    desiredSkills: structuredClone(desired),
    allowAlpha: checked("alpha"),
    allowGamma: checked("gamma"),
    useAllDecorations: false,
    allowedDecorationIds: [...selected],
    decorationCounts: checked("owned-decos") ? { ...counts } : undefined,
    maxResults: integer("result-limit", 1, 100),
    allowedHeadIds: next.armorByKind.head.map((p) => p.id),
    charmPool: supported,
    discovery: value("discovery") === "diverse" ? "diverse" : "strict",
    currentArmor: Object.keys(current.armor).length ? { ...current.armor } : undefined,
    currentLoadout: current.loadout ? { charmId: current.loadout.talisman?.id ?? null, charmKey: charmIdentity(current.loadout.talisman), decorationIds: current.loadout.placements.map((p) => p.decorationId) } : undefined,
    maxEquipmentReplacements: value("max-equipment-replacements") !== "" ? integer("max-equipment-replacements", 0, 30) : undefined,
    ownedArmorIds: current.ownedArmor.length || checked("only-owned-armor") ? [...current.ownedArmor] : undefined,
    onlyOwnedArmor: checked("only-owned-armor"),
    craftingBudget: value("armor-availability") === "craftable" ? {
      ownedArmor: [...current.ownedArmor, ...Object.values(current.armor)], materials: { ...current.materials }, zenny: current.zenny!,
    } : undefined,
    availableArmorIds: ["unlocked", "permanent", "event", "limited"].includes(availability)
      ? questArmorIds(mechanics!, availability, integer("hr", 1, 999), current.unlockedQuests ?? [],
          [...current.ownedArmor, ...Object.values(current.armor)])
      : value("armor-availability") === "craftable" ? Object.values(next.armorById)
      .filter((piece) => ["owned", "materials-ready"].includes(craftingAvailability(piece, {
        ...current, ownedArmor: [...current.ownedArmor, ...Object.values(current.armor)],
      }))).map((piece) => piece.id) : undefined,
    maxReplacements: value("max-replacements") !== "" ? integer("max-replacements", 0, 5) : undefined,
    includeNearMissResults: integer("missing", 0, 12) > 0,
    maxMissingPoints: integer("missing", 0, 12),
    armorRank: value("armor-rank"),
    maxRarity: integer("rarity", 1, 12),
    armorUpgradeMode: value("upgrade") === "base" ? "base" : "database",
    armorConstraints: Object.fromEntries(
      Object.entries(locks).map(([k, id]) => [k, [id]]),
    ),
    weaponSlots: slots(value("weapon-slots")),
    weaponSkills: { ...weaponSkills },
    weaponSetBonusPieces: value("weapon-set")
      ? { [value("weapon-set")]: 1 }
      : {},
    weaponGroupBonusPieces: value("weapon-group")
      ? { [value("weapon-group")]: 1 }
      : {},
    sortMode: value("sort") as OptimizeWorkerRequest["sortMode"],
  };
  if (value("mode") === "suggest") {
    const empty: BuildResult = {
      armor: { head: 0, chest: 0, arms: 0, waist: 0, legs: 0 },
      charmRankId: 0,
      charmName: "",
      charmSlots: [],
      placements: [],
      skillTotals: {},
      defenseBase: 0,
      defenseMax: 0,
      resist: { fire: 0, water: 0, ice: 0, thunder: 0, dragon: 0 },
      leftoverSlotCapacity: 0,
      wastedRequestedPoints: 0,
      tieKey: "template",
    };
    const templates = suggestCharmsForBuild({
      build: empty,
      data: next,
      targetConfig: { requiredSkills: desired.filter((s) => !s.optional) },
      options: { suggestCount: 20 },
    });
    request.charmPool = [
      ...next.charmRanks,
      ...inventoryRanks(
        templates.map((t) => ({
          ...t.charm,
          name: `Unverified template: ${Object.entries(t.charm.skills)
            .map(([id, n]) => `${next.skillsById[Number(id)]?.name ?? id} ${n}`)
            .join(" / ")} [${t.charm.slots.join("-")}]`,
        })),
      ),
    ];
  }
  if (!request.charmPool || checked("allow-no-charm")) request.charmPool = [
    { id: 0, charmId: 0, name: "No talisman", level: 0, rarity: 0, skills: {}, slots: [] },
    ...(request.charmPool ?? next.charmRanks),
  ];
  return request;
}
const pieceSlots = (build: BuildResult) => slotsFor(build, resultData ?? data!);
function buildSlotCounts(build: BuildResult): number[] {
  const counts = Array<number>(9).fill(0);
  for (const slot of pieceSlots(build)) counts[slot.size + (slot.kind === "weapon" ? 4 : 0)]++;
  return counts;
}
const resultSkillName = (id: number) => skillName(id, resultData ?? data, resultContext);
const resultJewelName = (id: number) => jewelName(id, resultData ?? data, resultContext);
let additional: AdditionalOutcome[] = [];
let beforeAdditional: BuildResult | undefined;
const jewelUndo = new Map<string, BuildResult>();
const renderedHtml = new WeakMap<HTMLElement, string>();
let renderedDetailKey: string | undefined;

// Keep keyboard focus and expanded sections stable while workers publish updates.
function updateRegion(element: HTMLElement, html: string, preserveDetails = false): void {
  if (renderedHtml.get(element) === html) return;
  const focused = document.activeElement as HTMLElement | null;
  const inside = focused && element.contains(focused);
  const focusId = inside ? focused.id : "";
  const focusKey = inside ? focused.dataset.resultKey : undefined;
  const summaryText = (d: HTMLDetailsElement) => d.querySelector("summary")?.textContent ?? "";
  const open = new Set(preserveDetails ? Array.from(element.querySelectorAll<HTMLDetailsElement>("details[open]"), summaryText) : []);
  const focusedSummary = inside && focused.tagName === "SUMMARY" ? focused.textContent : null;
  const draft = preserveDetails ? ["save-name", "save-notes"].flatMap(id => {
    const field = element.querySelector<HTMLInputElement | HTMLTextAreaElement>("#" + id);
    return field ? [[id, field.value]] : [];
  }) : [];
  element.innerHTML = html;
  renderedHtml.set(element, html);
  if (preserveDetails) element.querySelectorAll("details").forEach(d => { if (open.has(summaryText(d))) d.open = true; });
  for (const [id, value] of draft) {
    const field = element.querySelector<HTMLInputElement | HTMLTextAreaElement>("#" + id);
    if (field) field.value = value;
  }
  const replacement = focusId ? element.querySelector<HTMLElement>(`#${CSS.escape(focusId)}`) :
    focusKey ? Array.from(element.querySelectorAll<HTMLElement>("[data-result-key]")).find(e => e.dataset.resultKey === focusKey) :
    focusedSummary ? Array.from(element.querySelectorAll<HTMLElement>("summary")).find(e => e.textContent === focusedSummary) : undefined;
  replacement?.focus({ preventScroll: true });
}
function renderResults(): void {
  const source = resultData ?? data;
  if (!source) return;
  const index = manuallySelectedBuild ? Math.max(0, results.findIndex((build) => build.tieKey === selectedBuildKey)) : 0;
  selectedBuildKey = results[index]?.tieKey;
  const content = viewResults({ source, context: resultContext, displayedSave, pendingGear,
    pins, results, stale, active: !!active, beforeAdditional: !!beforeAdditional,
    visibleResults, runState, mechanics: currentMechanics(), unlockedQuests: current.unlockedQuests, craftingInventory: { ownedArmor: [...current.ownedArmor, ...Object.values(current.armor)], materials: current.materials, zenny: current.zenny }, current: data && source.version === data.version && current.loadout
      ? currentComparison(current, data, currentSlots(current.loadout)) : undefined }, index);
  updateRegion($("results"), content.list);
  updateRegion($("result-detail"), content.detail, renderedDetailKey === selectedBuildKey);
  renderedDetailKey = selectedBuildKey;
  $("more-results").hidden = visibleResults >= results.length;
  $("comparison").hidden = !pins.length;
  $("comparison").innerHTML = content.comparison;
}
function renderSaved(): void {
  $("saved-builds").innerHTML =
    saved
      .map(
        (b, i) =>
          `${!JSON.stringify([b.name, b.notes, b.version]).toLocaleLowerCase().includes(value("saved-search").toLocaleLowerCase()) ? "" : `<article><strong>${esc(b.name)}</strong> · data ${esc(b.version)} <button data-open-saved="${i}">View</button><button data-delete-saved="${i}">Delete</button><button data-export-saved="${i}">Export JSON</button></article>`}`,
      )
      .join("") || "<p>No saved builds yet.</p>";
}
async function copy(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    status("Link copied.");
  } catch {
    status(text);
  }
}
function snapshot(build: BuildResult, name: string, notes?: string, sharing = false): SavedBuild {
  const context = resultContext && compactBuildContext(resultContext, build, sharing);
  return {
    id: sharing ? "shared" : crypto.randomUUID(), name, notes,
    locale: displayedSave?.locale ?? resultData!.locale,
    version: displayedSave?.version ?? resultData!.version, build, context,
  };
}
function share(build?: BuildResult): string {
  const exact = build && snapshot(build, displayedSave?.name ?? "Shared build", displayedSave?.notes, true);
  const p: Record<string, string> = build
    ? { ...(exact?.context?.settings ?? {}), build: JSON.stringify(exact) }
    : settings();
  const encoded = encodeShareStateV2(p);
  if (encoded.length > 32000) throw new Error("Link too large. Export JSON instead.");
  return `${location.origin}${location.pathname}#s2=${encoded}`;
}
function showSaved(build: SavedBuild): void {
  if (!data || !isSavedBuild(build)) {
    status("Could not read this saved build.");
    return;
  }
  displayedSave = build;
  resultData = data;
  resultContext = build.context;
  results = [build.build];
  selectedBuildKey = build.build.tieKey;
  jewelUndo.clear();
  pendingGear.clear();
  beforeAdditional = undefined;
  stale = false;
  runState = "complete";
  pins = [];
  renderResults();
  status(`Viewing ${build.name} · dataset ${build.version}.${build.context ? "" : " Original targets and settings are unavailable."}${build.version === data.version ? "" : " Revalidate against current data before relying on it."}`);
}
async function load(force = false): Promise<void> {
  if (active) return;
  const loadId = ++dataLoadId;
  loading = true;
  updateButtons();
  $("data-status").textContent = "Loading equipment…";
  try {
    const loaded = await loadOptimizerData(value("locale") || "en", force);
    if (loadId !== dataLoadId) return;
    data = loaded.data;

    if ($("deco-list").dataset.initial === "all")
      selected = new Set(data.decorations.map((d) => d.id));
    if (loaded.data.locale === value("locale")) $("deco-list").dataset.initial = "selected";
    const source =
      loaded.source === "network"
        ? "Fresh network data"
        : loaded.source === "cache-fallback"
          ? "Cached fallback: refresh failed"
          : loaded.source === "bundled-fallback"
            ? "Bundled English snapshot · network unavailable"
            : "Cached data";
    $("data-status").textContent =
      `${source} · database ${data.version} · fetched ${new Date(data.fetchedAt).toLocaleString()}${$("data-status").dataset.linkVersion && $("data-status").dataset.linkVersion !== data.version ? " · shared link uses different data" : ""}`;
    $("coverage").textContent =
      `${data.locale} equipment text · ${data.skills.length} skills, ${Object.keys(data.armorById).length} pieces, ${data.decorations.length} decorations. Equipment counts do not certify complete patch coverage.`;
    renderEquipment();
    renderMode();
    renderSetTargets();
    renderSkills();
    renderDesired();
    renderDecos();
    renderSaved();
    renderCurrent();
    if (linkedBuild) {
      showSaved(linkedBuild);
      linkedBuild = null;
    } else renderResults();
  } catch (e) {
    if (loadId !== dataLoadId) return;
    $("data-status").textContent =
      `Load failed: ${e instanceof Error ? e.message : e}. Retry Refresh data.`;
    status("Equipment data unavailable. Your inventory was preserved.");
  } finally {
    if (loadId === dataLoadId) {
      loading = false;
      updateButtons();
    }
  }
}
async function search(evaluateTalismans = false, fixed?: BuildResult): Promise<void> {
  if (active || !data || loading) return;
  diagnosticCancel?.();
  let request: OptimizeWorkerRequest;
  try {
    request = makeRequest();
    if (evaluateTalismans) {
      if (value("mode") !== "owned") throw new Error("Choose Use my talismans before running the evaluator.");
      request.discovery = "talisman";
    }
    if (fixed) {
      const equipped = fixed.equippedCharm ?? data.charmRankById[fixed.charmRankId];
      if (!equipped && fixed.charmRankId !== 0)
        throw new Error("This talisman has no usable snapshot in the current dataset.");
      const conflicts = KINDS.filter((kind) => !request.data.armorByKind[kind].some((piece) => piece.id === fixed.armor[kind]) ||
        (locks[kind] !== undefined && fixed.armor[kind] !== locks[kind]));
      if (conflicts.length) throw new Error(`Resolve existing locks or exclusions for ${conflicts.join(", ")} first.`);
      request.armorConstraints = Object.fromEntries(KINDS.map((kind) => [kind, [fixed.armor[kind]]]));
      request.charmPool = [equipped ?? { id: 0, charmId: 0, name: "No talisman", rarity: 0, level: 0, slots: [], skills: {} }];
      request.discovery = "strict";
    }
    if (!desired.length) throw new Error("Add at least one required or preferred skill.");
    const invalid = desired.find((target) => target.level > (data!.skillsById[target.skillId]?.maxLevel ?? 0));
    if (invalid) throw new Error(`Target #${invalid.skillId} is unavailable at level ${invalid.level}.`);
  } catch (e) {
    status(e instanceof Error ? e.message : String(e));
    return;
  }
  const id = ++runId;
  resultData = request.data;
  displayedSave = null;
  const runSettings = settings();
  runSettings.ca = JSON.stringify(request.currentArmor ?? {});
  runSettings.oa = JSON.stringify(request.ownedArmorIds ?? []);
  runSettings.dsMode = request.discovery ?? "strict";
  if (fixed) {
    runSettings.locks = JSON.stringify(fixed.armor);
    runSettings.cm = "fixed talisman";
  }
  resultContext = captureBuildContext(resultData, request.desiredSkills, runSettings);
  resultContext.provisional = true;
  stale = false;
  runState = "running";
  pins = [];
  pendingGear.clear();
  selectedBuildKey = undefined;
  manuallySelectedBuild = false;
  beforeAdditional = undefined;
  jewelUndo.clear();
  visibleResults = 10;
  results = [];
  $("diagnostics").replaceChildren();
  storeSettings();
  $("progress").hidden = false;
  const started = performance.now();
  const run = startSearch(request, integer("workers", 1, 8), (visited, found, provisional) => {
    if (id !== runId) return;
    results = provisional;
    renderResults();
    status(`Searching · ${((performance.now() - started) / 1000).toFixed(1)}s · ${visited.toLocaleString()} branches · ${found.toLocaleString()} feasible candidates · ${results.length} retained`);
  });
  active = run;
  renderResults();
  setBusy(true);
  status("Searching for builds…");
  try {
    const output = await run.promise;
    if (id !== runId) return;
    results = output.results;
    runState = results.length ? "complete" : "empty";
    const bounded = output.stats.some((stat) => (stat.truncatedHeads ?? 0) > 0);
    resultContext.provisional = bounded;
    status(results.length
      ? `${results.length} builds found in ${(output.durationMs / 1000).toFixed(2)}s.${bounded ? " Discovery budget reached. Returned builds are feasible representatives." : ""}${request.discovery === "talisman" ? " One representative per feasible supported talisman." : ""}`
      : bounded ? "Discovery budget reached before finding a build. Try Ranked for a full search." : "No builds satisfy these constraints.");
    if (!results.length && !bounded) renderDiagnostics(request);
  } catch (e) {
    if (id !== runId) return;
    const message = e instanceof Error ? e.message : String(e);
    runState = message.startsWith("Search cancelled") ? "cancelled" : "failed";
    status(message);
  } finally {
    if (id === runId) {
      active = null;
      $("progress").hidden = true;
      setBusy(false);
      renderResults();
    }
  }
}

function renderDiagnostics(request: OptimizeWorkerRequest): void {
  const { facts, trials } = diagnose(request, [...exclusions]);
  const root = $("diagnostics");
  root.innerHTML = `<details open><summary>Why no build?</summary>${facts.length
    ? `<ul>${facts.map((fact) => `<li>${esc(fact)}</li>`).join("")}</ul>`
    : "<p>The current equipment, targets and jewels are incompatible in combination.</p>"}
    <button id="check-relaxations">Test small changes</button><div id="trial-results" role="status"></div></details>`;
  $("check-relaxations").addEventListener("click", async () => {
    diagnosticCancel?.();
    if (active) return;
    const output = $("trial-results");
    const stop = document.createElement("button");
    stop.textContent = "Stop diagnostics";
    const detail = document.createElement("p");
    output.replaceChildren(stop, detail);
    let cancelled = false;
    let run: ReturnType<typeof startSearch> | undefined;
    const cancel = () => {
      cancelled = true;
      run?.cancel();
    };
    diagnosticCancel = cancel;
    stop.addEventListener("click", cancel);
    const deadline = performance.now() + 5000;
    let verified = 0;
    let attempted = 0;
    for (const trial of trials.slice(0, 6)) {
      if (cancelled || performance.now() >= deadline) break;
      attempted++;
      detail.textContent = `Testing ${trial.label}…`;
      run = startSearch({ ...trial.request, discovery: "strict", maxResults: 1 }, 1, () => {});
      const watchdog = window.setTimeout(() => run?.cancel(), Math.max(0, deadline - performance.now()));
      try {
        const { results: found } = await run.promise;
        if (!cancelled && found.length) {
          verified++;
          const apply = document.createElement("button");
          apply.textContent = `Apply: ${trial.label}`;
          apply.addEventListener("click", () => applyTrial(trial.change));
          output.append(apply);
        }
      } catch { /* A timed-out trial provides no evidence. */ }
      finally { window.clearTimeout(watchdog); }
    }
    if (diagnosticCancel === cancel) diagnosticCancel = undefined;
    stop.remove();
    detail.textContent = `${cancelled ? "Stopped. " : ""}${verified} verified changes from ${attempted} attempted trials. This is a bounded check.`;
  });
}
let undoDiagnostic: (() => void) | undefined;
function applyTrial(change: DiagnosticTrial["change"]): void {
  const previous = { desired: structuredClone(desired), counts: { ...counts }, locks: { ...locks }, missing: value("missing"),
    rarity: value("rarity"), rank: value("armor-rank"), exclusions: new Set(exclusions) };
  if (change.kind === "target") desired = change.level === 0
    ? desired.filter((d) => d.skillId !== change.id)
    : desired.map((d) => d.skillId === change.id ? { ...d, level: change.level } : d);
  if (change.kind === "armor") locks[change.slot] = change.id;
  if (change.kind === "include") exclusions.delete(change.id);
  if (change.kind === "rarity") $<HTMLInputElement>("rarity").value = String(change.value);
  if (change.kind === "rank") $<HTMLSelectElement>("armor-rank").value = change.value;
  if (change.kind === "quantity") counts[change.id] = change.copies;
  if (change.kind === "unlock") delete locks[change.slot];
  if (change.kind === "missing") $<HTMLInputElement>("missing").value = String(change.points);
  renderDesired();
  renderDecos();
  renderEquipment();
  changed();
  undoDiagnostic = () => {
    desired = previous.desired;
    counts = previous.counts;
    locks = previous.locks;
    exclusions = previous.exclusions;
    $<HTMLInputElement>("missing").value = previous.missing;
    $<HTMLInputElement>("rarity").value = previous.rarity;
    $<HTMLSelectElement>("armor-rank").value = previous.rank;
    renderDesired();
    renderDecos();
    renderEquipment();
    changed();
  };
  const undo = document.createElement("button");
  undo.textContent = "Undo diagnostic change";
  undo.addEventListener("click", () => undoDiagnostic?.());
  $("diagnostics").append(undo);
}

function updateCurrent(next: CurrentEquipment, withJewelQuantities = false): void {
  if (!writeCurrent(next, withJewelQuantities ? { ...current, decorationCounts: { ...counts } } : undefined)) {
    status("Could not store current equipment. Your previous profile remains saved.");
    return;
  }
  if (next.materials !== current.materials || next.zenny !== current.zenny) { materialDraft = undefined; zennyDraft = undefined; }
  current = next;
  if (withJewelQuantities && next.decorationCounts) counts = { ...next.decorationCounts };
  renderDecos();
  renderCurrent();
  changed();
  status("Current equipment saved on this device.");
}
function saveCurrent(build: SavedBuild): void {
  const b = build.build;
  const weapon = build.context?.settings;
  const loadout: CurrentLoadout = {
    weaponType: weapon?.wt ?? "", weaponSlots: b.weaponSlots ?? [], weaponSkills: b.weaponSkills ?? {},
    weaponSet: weapon?.ws ?? "", weaponGroup: weapon?.wg ?? "",
    talisman: b.equippedCharm ?? data?.charmRankById[b.charmRankId],
    placements: b.placements.filter((p) => p.piece && p.slotKind && p.slotIndex !== undefined),
  };
  const armor = Object.fromEntries(KINDS.map((kind) => [kind, b.armorPieces?.[kind] ? baseArmorId(b.armorPieces[kind]) : b.armor[kind]]));
  updateCurrent({ ...current, loadout, build: structuredClone(build), armor });
}

function currentSlots(loadout: CurrentLoadout): DisplaySlot[] {
  const output: DisplaySlot[] = [];
  const add = (piece: DisplaySlot["piece"], name: string, kind: DisplaySlot["kind"], sizes: SlotSize[]) =>
    sizes.forEach((size, index) => output.push({ piece, name, kind, index, size }));
  for (const kind of KINDS) {
    const id = current.armor[kind];
    if (!id) continue;
    const item = data!.armorById[id];
    const original = current.build?.build.armorPieces?.[kind];
    const recorded = original && baseArmorId(original) === id ? original : item;
    if (recorded) add(kind, recorded.name, "armor", overrides[id]?.slots ?? recorded.slots);
  }
  if (loadout.talisman) {
    add("charm", loadout.talisman.name, "armor", loadout.talisman.slots);
    add("charm", loadout.talisman.name, "weapon", loadout.talisman.weaponSlots ?? []);
  }
  add("weapon", "Weapon", "weapon", loadout.weaponSlots);
  return output;
}

function currentLoadout(): CurrentLoadout {
  return current.loadout ?? { weaponType: "", weaponSlots: [], weaponSkills: {}, weaponSet: "", weaponGroup: "", placements: [] };
}

function currentTalismans(): CharmRank[] {
  return [...data!.charmRanks, ...inventoryRanks(owned)];
}

function renderCurrentLoadout(): void {
  if (!data) return;
  const loadout = currentLoadout();
  const talismans = currentTalismans();
  const currentId = charmIdentity(loadout.talisman);
  const match = talismans.some((c) => charmIdentity(c) === currentId);
  const slots = currentSlots(loadout);
  const unmatched = loadout.placements.filter((p) => !slots.some((slot) => placementAt([p], slot))).length;
  $("current-loadout").innerHTML = `<p>${esc(loadout.weaponType || "No/custom weapon")} · weapon sockets ${loadout.weaponSlots.join("-") || "none"}${unmatched ? ` · ${unmatched} saved jewel entries unavailable in the recorded sockets` : ""}</p>
    <label class="field">Current talisman<select id="current-talisman"><option value="">No talisman</option>
    ${loadout.talisman && !match ? `<option value="snapshot" selected>${esc(loadout.talisman.name)} (saved snapshot)</option>` : ""}
    ${talismans.map((c, i) => `<option value="${i}" ${charmIdentity(c) === currentId && match ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select></label>
    ${slots.map((slot, index) => {
      const active = placementAt(loadout.placements, slot);
      const eligible = data!.decorations.filter((deco) => deco.kind === slot.kind && deco.slotReq <= slot.size);
      return `<label class="field">${esc(slot.name)} · ${slot.kind} socket ${slot.index + 1} [${slot.size}]<select data-current-slot="${index}">
        <option value="">Empty</option>
        ${active && !eligible.some((j) => j.id === active.decorationId) ? `<option value="${active.decorationId}" selected>Unavailable or invalid jewel #${active.decorationId}</option>` : ""}
        ${eligible.map((deco) => `<option value="${deco.id}" ${deco.id === active?.decorationId ? "selected" : ""}>${esc(deco.name)}</option>`).join("")}</select></label>`;
    }).join("")}`;
}
function renderMaterials(): void {
  if (!data) return;
  materialDraft ??= { ...current.materials };
  zennyDraft ??= current.zenny === undefined ? "" : String(current.zenny);
  if (document.activeElement !== $("current-zenny")) $<HTMLInputElement>("current-zenny").value = zennyDraft;
  const query = value("material-search").trim().toLocaleLowerCase();
  const catalog = new Map<number, string>();
  for (const piece of Object.values(data.armorById))
    for (const item of piece.crafting?.materials ?? []) catalog.set(item.id, item.name);
  for (const id of Object.keys(materialDraft).map(Number)) if (!catalog.has(id)) catalog.set(id, `Unknown material #${id}`);
  const list = [...catalog].filter(([id, name]) => query ? name.toLocaleLowerCase().includes(query) : !!materialDraft![id])
    .sort((a, b) => a[1].localeCompare(b[1], data!.locale));
  $("material-options").innerHTML = list.slice(0, 30).map(([id, name]) =>
    `<label class="field">${esc(name)}<input type="number" min="0" max="9999999" data-material="${id}" value="${materialDraft![id] ?? 0}"/></label>`).join("") +
    (list.length > 30 ? "<p>Showing 30 matches. Narrow your search.</p>" : "");
}
$("material-search").addEventListener("input", renderMaterials);
$("current-zenny").addEventListener("input", () => { zennyDraft = value("current-zenny"); });
$("material-options").addEventListener("input", (event) => {
  const input = event.target as HTMLInputElement;
  if (!input.dataset.material || !materialDraft) return;
  const n = Number(input.value);
  if (Number.isSafeInteger(n) && n >= 0 && n <= 9999999) materialDraft[Number(input.dataset.material)] = n;
});
$("record-materials").addEventListener("click", () => {
  const zenny = zennyDraft?.trim() ? Number(zennyDraft) : undefined;
  if (zenny !== undefined && (!Number.isSafeInteger(zenny) || zenny < 0)) {
    status("Enter a nonnegative whole zenny amount."); return;
  }
  updateCurrent({ ...current, materials: { ...materialDraft }, zenny });
});
function renderCurrent(): void {
  if (!data) return;
  $("current-summary").textContent = `${current.ownedArmor.length} recorded armor pieces · ${current.build?.name ?? "No captured weapon, talisman and jewel layout"}`;
  $("current-pieces").innerHTML = KINDS.map((kind) => {
    const chosen = current.armor[kind];
    const pieces = data!.armorByKind[kind].slice().sort((a, b) => a.name.localeCompare(b.name, data!.locale));
    return `<label class="field">Current ${kind}<select data-current-kind="${kind}"><option value="">Unspecified</option>
        ${chosen && !pieces.some((p) => p.id === chosen) ? `<option value="${chosen}" selected>Unavailable #${chosen}</option>` : ""}
        ${pieces.map((p) => `<option value="${p.id}" ${p.id === chosen ? "selected" : ""}>${esc(p.name)}</option>`).join("")}
      </select></label>`;
  }).join("");
  renderOwnedArmor();
  renderMaterials();
  renderQuests();
  if ($<HTMLDetailsElement>("current-loadout-panel")?.open) renderCurrentLoadout();
}
function renderOwnedArmor(): void {
  const query = value("owned-armor-search").trim().toLocaleLowerCase();
  const selectedIds = new Set(current.ownedArmor);
  const ids = new Set([...current.ownedArmor, ...Object.values(current.armor), ...Object.keys(data?.armorById ?? {}).map(Number)]);
  const hasQuery = query.length > 0;
  const pieces = [...ids].map((id) => ({ id, name: data?.armorById[id]?.name ?? `Unavailable #${id}` }))
    .filter((p) => hasQuery ? p.name.toLocaleLowerCase().includes(query) : selectedIds.has(p.id) || Object.values(current.armor).includes(p.id))
    .sort((a, b) => a.name.localeCompare(b.name, data?.locale));
  $("owned-armor-options").innerHTML = pieces.slice(0, 30).map((p) =>
    `<label class="checkbox-line"><input type="checkbox" data-owned-armor="${p.id}" ${selectedIds.has(p.id) ? "checked" : ""}/>${esc(p.name)}</label>`).join("") +
    (pieces.length > 30 ? "<small>First 30 matches. Narrow the name to see other pieces.</small>" : "");
}
function renderPresets(): void {
  $("player-presets").innerHTML = '<option value="">Choose a saved preset</option>' +
    presets.map((preset, index) => `<option value="${index}">${esc(preset.name)} · ${esc(preset.weapon || "Custom")}</option>`).join("");
}
function applyPreset(targets: DesiredSkill[]): void {
  desired = structuredClone(targets);
  renderDesired();
  renderSkills();
  renderDecos();
  changed();
}


restoreSettings();
renderPresets();
$("evaluate-talismans").addEventListener("click", () => void search(true));
$("undo-gear").addEventListener("click", () => {
  if (!lastEquipmentDraft) return;
  locks = lastEquipmentDraft.locks;
  exclusions = lastEquipmentDraft.exclusions;
  lastEquipmentDraft = undefined;
  $("undo-gear").hidden = true;
  renderEquipment();
  changed();
});
$("current-pieces").addEventListener("change", (event) => {
  const select = event.target as HTMLSelectElement;
  const kind = select.dataset.currentKind as ArmorKind;
  const armor = { ...current.armor };
  if (select.value) armor[kind] = Number(select.value);
  else delete armor[kind];
  updateCurrent({ ...current, armor });
});
$("owned-armor-search").addEventListener("input", renderOwnedArmor);
$("owned-armor-options").addEventListener("change", (event) => {
  const input = event.target as HTMLInputElement;
  const ids = new Set(current.ownedArmor);
  if (input.checked) ids.add(Number(input.dataset.ownedArmor));
  else ids.delete(Number(input.dataset.ownedArmor));
  updateCurrent({ ...current, ownedArmor: [...ids] });
});
$("edit-current-context").addEventListener("click", () => {
  const source = current.build?.context?.settings;
  const loadout = current.loadout;
  if (!source && !loadout) {
    status("This current build has no captured weapon settings.");
    return;
  }
  $<HTMLSelectElement>("weapon-type").value = loadout?.weaponType ?? source?.wt ?? "";
  $<HTMLInputElement>("weapon-slots").value = loadout?.weaponSlots.join(",") ?? source?.wslots ?? "";
  weaponSkills = loadout ? { ...loadout.weaponSkills } : numericRecord(source?.wskills, 1, 99);
  loadedRolls = { set: loadout?.weaponSet ?? source?.ws ?? "", group: loadout?.weaponGroup ?? source?.wg ?? "" };
  renderEquipment();
  renderDecos();
  changed();
});
$("record-current-context").addEventListener("click", () => {
  try {
    updateCurrent({ ...current, loadout: { ...currentLoadout(), weaponType: value("weapon-type"),
      weaponSlots: slots(value("weapon-slots")), weaponSkills: { ...weaponSkills },
      weaponSet: value("weapon-set"), weaponGroup: value("weapon-group") } });
  } catch (error) { status(String(error)); }
});
$("current-loadout-panel").addEventListener("toggle", renderCurrentLoadout);
$("current-loadout").addEventListener("change", (event) => {
  const input = event.target as HTMLSelectElement;
  const loadout = currentLoadout();
  if (input.id === "current-talisman") {
    if (input.value === "snapshot") return;
    updateCurrent({ ...current, loadout: { ...loadout,
      talisman: input.value === "" ? undefined : currentTalismans()[Number(input.value)],
      placements: loadout.placements.filter((p) => p.piece !== "charm") } });
    return;
  }
  const slot = currentSlots(loadout)[Number(input.dataset.currentSlot)];
  if (!slot) return;
  const jewel = data?.decorationsById[Number(input.value)];
  if (input.value && (!jewel || jewel.slotReq > slot.size || jewel.kind !== slot.kind)) return;
  const placements = loadout.placements.filter((p) => !placementAt([p], slot));
  if (jewel) placements.push({ piece: slot.piece, slotKind: slot.kind, slotIndex: slot.index, slotSizeUsed: slot.size, decorationId: jewel.id });
  updateCurrent({ ...current, loadout: { ...loadout, placements } });
});
$("export-current").addEventListener("click", () =>
  downloadText("mh-wilds-current.json", JSON.stringify({ ...current, decorationCounts: counts }, null, 2)));
$("restore-current").addEventListener("click", () => {
  const backup = readCurrentBackup();
  if (backup) updateCurrent(backup, !!backup.decorationCounts);
  else status("No previous equipment profile is available.");
});
$("import-current").addEventListener("change", async (event) => {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  try {
    if (file.size > 1_000_000) throw Error("Use an equipment file smaller than 1 MB.");
    const profile: unknown = JSON.parse(await file.text());
    if (!validCurrent(profile)) throw Error("Invalid equipment profile.");
    if (confirm(`Replace the current equipment profile with ${profile.ownedArmor.length} owned armor entries? Matching jewel counts will update. A backup will be kept.`))
      updateCurrent({ ...profile, decorationCounts: { ...counts, ...profile.decorationCounts } }, true);
  } catch (error) {
    status(error instanceof Error ? error.message : String(error));
  } finally { input.value = ""; }
});
$("load-weapon-preset").addEventListener("click", () => {
  if (!data) return;
  const style = value("preset-style") as "comfort" | "balanced" | "damage";
  const reviewed = currentMechanics()?.presets.find((p) => p.weaponType === value("weapon-type") && p.style === style);
  const preset = reviewed ? { targets: structuredClone(reviewed.targets), explanation: "User-reviewed weapon preset." } :
    weaponPreset(data, value("weapon-type"), style);
  if (!preset.targets.length) {
    status("This data snapshot has no matching preset skills.");
    return;
  }
  applyPreset(preset.targets);
  $("preset-help").textContent = preset.explanation;
});
$("save-preset").addEventListener("click", () => {
  const name = value("preset-name").trim();
  if (!name || !desired.length) {
    status("Add targets and enter a preset name first.");
    return;
  }
  const weapon = value("weapon-type");
  const items = [...presets.filter((preset) => preset.name !== name || preset.weapon !== weapon),
    { name, weapon, targets: structuredClone(desired) }];
  if (writePresets(items)) {
    presets = items;
    renderPresets();
    status("Preset saved on this device.");
  } else status("Preset storage failed.");
});
$("load-preset").addEventListener("click", () => {
  if (!value("player-presets")) return;
  const preset = presets[Number(value("player-presets"))];
  if (!preset) return;
  $<HTMLSelectElement>("weapon-type").value = preset.weapon;
  applyPreset(preset.targets);
});
renderMode();
renderSaved();
$("skill-search").addEventListener("input", () => {
  visibleSkills = 20;
  renderSkills();
});
$("set-target").addEventListener("change", renderSetLevels);
$("set-add").addEventListener("click", () =>
  addRequiredTarget(Number(value("set-target")), Number(value("set-level"))),
);
$("skill-type").addEventListener("change", () => {
  visibleSkills = 20;
  renderSkills();
});
$("more-skills").addEventListener("click", () => {
  visibleSkills += 20;
  renderSkills();
});
$("skill-options").addEventListener("click", (event) => {
  const b = (event.target as HTMLElement).closest<HTMLButtonElement>("button");
  if (!b || active) return;
  if (b.dataset.favorite) {
    const id = Number(b.dataset.favorite);
    favorites.has(id) ? favorites.delete(id) : favorites.add(id);
    renderSkills();
    storeSettings();
    return;
  }
  const id = Number(b.dataset.addSkill);
  if (!data?.skillsById[id] || desired.some((d) => d.skillId === id)) return;
  addRequiredTarget(id);
});
$("desired-list").addEventListener("click", (event) => {
  const b = (event.target as HTMLElement).closest<HTMLButtonElement>("button");
  if (!b || active) return;
  if (b.dataset.removeSkill) {
    desired = desired.filter(
      (s) => s.skillId !== Number(b.dataset.removeSkill),
    );
    renderDesired();
    renderSkills();
    $("skill-search").focus();
  } else if (b.dataset.skillLevel) {
    const d = desired.find((s) => s.skillId === Number(b.dataset.skillLevel));
    if (d) d.level = Number(b.dataset.level);
    renderDesired();
  } else return;
  changed();
});
$("desired-list").addEventListener("change", (event) => {
  const i = event.target as HTMLInputElement;
  const target = desired.find((s) => s.skillId === Number(i.dataset.optional ?? i.dataset.weight ?? i.dataset.breakpoints));
  if (!target) return;
  if (i.dataset.optional) target.optional = i.checked;
  if (i.dataset.weight) target.weight = Math.max(1, Math.min(10, Math.round(Number(i.value) || 1)));
  if (i.dataset.breakpoints) {
    const points = i.value.trim() ? i.value.split(",").map((n) => n.trim() ? Number(n) : NaN) : undefined;
    if (points && (points.length > data!.skillsById[target.skillId].maxLevel || points.some((n) => !Number.isInteger(n) || n < 0 || n > 100))) {
      status("Enter comma-separated whole numbers 0–100, up to the skill's maximum level.");
      i.value = target.breakpoints?.join(",") ?? "";
      return;
    }
    target.breakpoints = points;
  }
  renderDesired();
  changed();
});
$("example").addEventListener("click", () => {
  if (!data) return;
  desired = [
    { skillId: 105, level: 3 },
    { skillId: 102, level: 1 },
  ].filter((s) => data!.skillsById[s.skillId]);
  renderDesired();
  renderSkills();
  changed();
});
$("deco-search").addEventListener("input", renderDecos);
$("deco-filter").addEventListener("change", renderDecos);
$("deco-controls").addEventListener("toggle", renderDecos);
$("armor-search").addEventListener("input", renderEquipment);
$("weapon-search").addEventListener("input", renderEquipment);
$("saved-search").addEventListener("input", renderSaved);
$("skill-search").addEventListener("keydown", (event) => {
  if (event.key !== "Enter") return;
  event.preventDefault();
  $("skill-options").querySelector<HTMLButtonElement>("button[data-add-skill]:enabled")?.click();
});
root.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    void search();
  }
});
$("reset-targets").addEventListener("click", () => {
  desired = [];
  renderDesired();
  renderSkills();
  changed();
});
$("reset-settings").addEventListener("click", () => {
  if (!confirm("Reset search targets, equipment options and filters? Inventories and saved builds are kept.")) return;
  desired = [];
  locks = {};
  exclusions.clear();
  overrides = {};
  weaponSkills = {};
  loadedRolls = { set: "", group: "" };
  selected = new Set(data?.decorations.map((d) => d.id));
  for (const [id, next] of Object.entries({ "armor-availability": "all", "max-replacements": "", "max-equipment-replacements": "", mode: "off", sort: "defense", discovery: "strict", missing: "0", "armor-rank": "all", rarity: "12", hr: "100", upgrade: "database", "weapon-slots": "", "weapon-type": "", "result-limit": "25", "flex-preset": "auto" }))
    $<HTMLInputElement>(id).value = next;
  for (const id of ["alpha", "gamma", "owned-decos", "allow-no-charm"])
    $<HTMLInputElement>(id).checked = id === "alpha" || id === "gamma";
  renderEquipment();
  renderDesired();
  renderSkills();
  renderDecos();
  changed();
});
document.querySelectorAll<HTMLAnchorElement>("[data-open-panel]").forEach((link) => link.addEventListener("click", () => {
  document.querySelector<HTMLDetailsElement>(`${link.hash} > details`)?.setAttribute("open", "");
}));
$("theme").addEventListener("click", () => {
  const theme = document.documentElement.dataset.theme === "light" ? "dark" : "light";
  document.documentElement.dataset.theme = theme;
  try { localStorage.setItem("mh-wilds:theme", theme); } catch { /* Session only. */ }
});
try {
  const theme = localStorage.getItem("mh-wilds:theme");
  if (theme === "light" || theme === "dark") document.documentElement.dataset.theme = theme;
} catch { /* Defaults remain available. */ }

$("owned-decos").addEventListener("change", () => {
  renderDecos();
  changed();
});
$("deco-list").addEventListener("change", (event) => {
  const i = event.target as HTMLInputElement;
  if (i.dataset.deco) {
    const id = Number(i.dataset.deco);
    i.checked ? selected.add(id) : selected.delete(id);
  }
  if (i.dataset.count) {
    const id = Number(i.dataset.count);
    counts[id] = Math.max(0, Math.min(99, Math.floor(Number(i.value) || 0)));
    if (counts[id] > 0) selected.add(id);
  }
  renderDecos();
  changed();
});
$("deco-list").addEventListener("input", (event) => {
  const input = event.target as HTMLInputElement;
  if (!input.dataset.count) return;
  const id = Number(input.dataset.count);
  counts[id] = Math.max(0, Math.min(99, Math.floor(Number(input.value) || 0)));
  if (counts[id] > 0) selected.add(id);
  changed();
});
$("deco-all").addEventListener("click", () => {
  usableDecorations().forEach((d) => selected.add(d.id));
  renderDecos();
  changed();
});
$("deco-none").addEventListener("click", () => {
  selected.clear();
  renderDecos();
  changed();
});
$("armor-locks").addEventListener("change", (event) => {
  const e = event.target as HTMLSelectElement,
    k = e.dataset.lock as ArmorKind;
  if (e.value) locks[k] = Number(e.value);
  else delete locks[k];
  changed();
});
$("excluded").addEventListener("click", (event) => {
  const b = (event.target as HTMLElement).closest<HTMLButtonElement>(
    "button[data-include]",
  );
  if (b) {
    exclusions.delete(Number(b.dataset.include));
    renderEquipment();
    changed();
  }
});
$("override-save").addEventListener("click", () => {
  try {
    if (!data) return;
    if (
      value("override-state") === "Transcended" &&
      integer("hr", 1, 999) < 100
    )
      throw new Error("Transcendence requires HR100.");
    overrides[Number(value("override-piece"))] = {
      defense: integer("override-defense", 0, 999),
      slots: slots(value("override-slots")),
      state: value("override-state"),
    };
    renderEquipment();
    changed();
  } catch (e) {
    status(e instanceof Error ? e.message : String(e));
  }
});
$("override-clear").addEventListener("click", () => {
  overrides = {};
  renderEquipment();
  changed();
});
$("weapon-add").addEventListener("click", () => {
  const id = Number(value("weapon-skill"));
  if (!data?.skillsById[id]) return;
  weaponSkills[id] = integer("weapon-level", 1, data.skillsById[id].maxLevel);
  renderEquipment();
  changed();
});
$("weapon-skills").addEventListener("click", (event) => {
  const b = (event.target as HTMLElement).closest<HTMLButtonElement>("button");
  if (b) {
    delete weaponSkills[Number(b.dataset.removeWeapon)];
    renderEquipment();
    changed();
  }
});
$("mode").addEventListener("change", () => {
  renderMode();
  renderDecos();
  changed();
});
for (const id of [
  "alpha",
  "gamma",
  "discovery",
  "weapon-type",
  "allow-no-charm",
  "only-owned-armor",
  "armor-availability",
  "max-replacements",
  "max-equipment-replacements",
  "workers",
  "result-limit",
  "missing",
  "sort",
  "armor-rank",
  "rarity",
  "upgrade",
  "hr",
  "weapon-set",
  "weapon-group",
  "weapon-slots",
  "flex-preset",
])
  $(id).addEventListener("change", () => {
    if (id === "weapon-slots") renderDecos();
    if (id === "weapon-type") renderEquipment();
    if (id === "weapon-set" || id === "weapon-group") renderSetLevels();
    changed();
  });
$("locale").addEventListener("change", () => {
  changed();
  void load();
});
$("refresh-data").addEventListener("click", () => {
  changed();
  void load(true);
});
$("optimize").addEventListener("click", () => void search());
$("stop").addEventListener("click", () => active?.cancel());
$("copy-link").addEventListener("click", () => {
  try {
    void copy(share());
  } catch (e) {
    status(String(e));
  }
});
$("more-results").addEventListener("click", () => {
  visibleResults += 10;
  renderResults();
});
$("results").addEventListener("click", (event) => {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>("button[data-select-build]");
  if (!button) return;
  manuallySelectedBuild = true;
  selectedBuildKey = results[Number(button.dataset.selectBuild)]?.tieKey;
  beforeAdditional = jewelUndo.get(selectedBuildKey ?? "");
  renderResults();
  $("selected-build").focus({ preventScroll: true });
  if (matchMedia("(max-width: 800px)").matches) $("selected-build").scrollIntoView({ block: "start" });
});
$("result-detail").addEventListener("click", (event) => {
  const b = (event.target as HTMLElement).closest<HTMLButtonElement>("button");
  if (!b || active) return;
  const index = results.findIndex((r) => r.tieKey === selectedBuildKey);
  const r = results[index];
  if (!r) return;
  if (b.dataset.lockResult !== undefined || b.dataset.exclude) {
    const kind = b.dataset.kind as ArmorKind;
    const id = b.dataset.exclude ? Number(b.dataset.exclude) : r.armorPieces?.[kind] ? baseArmorId(r.armorPieces[kind]) : r.armor[kind];
    const action = b.dataset.exclude ? "exclude" : "lock";
    if (pendingGear.get(id) === action) pendingGear.delete(id);
    else {
      if (action === "lock") for (const [other, kindOfEdit] of pendingGear) {
        if (kindOfEdit === "lock" && data!.armorById[other]?.kind === kind) pendingGear.delete(other);
      }
      pendingGear.set(id, action);
    }
    renderResults();
    return;
  }
  if (b.id === "clear-gear") {
    pendingGear.clear();
    renderResults();
    return;
  }
  if (b.id === "apply-gear") {
    lastEquipmentDraft = { locks: { ...locks }, exclusions: new Set(exclusions) };
    for (const [item, action] of pendingGear) {
      const kind = data?.armorById[item]?.kind;
      if (!kind) continue;
      if (action === "lock") {
        exclusions.delete(item);
        locks[kind] = item;
      } else {
        if (locks[kind] === item) delete locks[kind];
        exclusions.add(item);
      }
    }
    pendingGear.clear();
    $("undo-gear").hidden = false;
    renderEquipment();
    changed();
    return;
  }
  if (b.dataset.reuseContext !== undefined && resultContext) {
    const original = resultContext;
    desired = structuredClone(original.targets);
    $<HTMLInputElement>("weapon-slots").value = original.settings.wslots ?? "";
    $<HTMLSelectElement>("weapon-type").value = original.settings.wt ?? "";
    $<HTMLSelectElement>("sort").value = original.settings.sort ?? "defense";
    $<HTMLInputElement>("missing").value = original.settings.nmm ?? "0";
    weaponSkills = numericRecord(original.settings.wskills, 1, 99);
    loadedRolls = { set: original.settings.ws ?? "", group: original.settings.wg ?? "" };
    renderEquipment();
    renderDesired();
    renderSkills();
    changed();
    return;
  }
  if (b.dataset.fixedSearch !== undefined) {
    void search(false, r);
    return;
  }
  if (b.dataset.pin !== undefined) {
    pins = pins.some((p) => p.tieKey === r.tieKey) ? pins.filter((p) => p.tieKey !== r.tieKey) : [...pins.slice(-2), r];
    renderResults();
  }
  if (b.dataset.current !== undefined) saveCurrent(snapshot(r, displayedSave?.name ?? "Current build"));
  if (b.dataset.save !== undefined) {
    const name = value("save-name").trim();
    if (!name) {
      status("Enter a name to save a build.");
      $("save-name").focus();
      return;
    }
    const entry = snapshot(r, name, value("save-notes").trim());
    const next = [entry, ...saved];
    if (writeSavedBuilds(next)) {
      saved = next;
      renderSaved();
      status("Build saved on this device.");
    } else status("Could not save. Download its checklist or share a link.");
  }
  if (b.dataset.export !== undefined)
    downloadText("mh-wilds-build.txt", buildChecklist(r, resultData!, snapshot(r, "Checklist")), "text/plain");
  if (b.dataset.share !== undefined) {
    try { void copy(share(r)); } catch (e) { status(String(e)); }
  }
  if (b.dataset.testRequired) {
    const id = Number(b.dataset.testRequired);
    const level = Number(b.dataset.testLevel);
    const target = desired.find((d) => d.skillId === id);
    if (target) {
      target.level = Math.max(target.level, level);
      target.optional = false;
      delete target.weight;
      delete target.breakpoints;
    } else desired.push({ skillId: id, level });
    renderDesired(); renderSkills(); changed();
    status("Required target updated. Find builds to reoptimize.");
    return;
  }
  if (b.dataset.testSkill) {
    const id = Number(b.dataset.testSkill);
    const level = Number(b.dataset.testLevel);
    const target = desired.find((d) => d.skillId === id);
    if (target?.optional) target.level = Math.max(target.level, level);
    else if (!target) desired.push({ skillId: id, level, optional: true });
    renderDesired();
    renderSkills();
    changed();
  }
  if (b.dataset.useAdditional !== undefined) {
    const suggestion = additional[Number(b.dataset.useAdditional)];
    if (!suggestion || !resultContext) return;
    beforeAdditional ??= r;
    const skillTotals = { ...r.skillTotals };
    for (const placement of suggestion.placements)
      for (const [id, n] of Object.entries(resultData!.decorationsById[placement.decorationId].skills))
        skillTotals[Number(id)] = (skillTotals[Number(id)] ?? 0) + n;
    const placements = [...r.placements, ...suggestion.placements];
    const editedKey = buildTieKey(r.armor, r.charmRankId, placements);
    results[index] = { ...r, tieKey: editedKey, placements, skillTotals, category: "Edited jewel loadout",
      wastedRequestedPoints: resultTargets().filter((d) => !d.optional)
        .reduce((sum, d) => sum + Math.max(0, (skillTotals[d.skillId] ?? 0) - d.level), 0),
      optionalSkillPoints: resultTargets().filter((d) => d.optional).reduce((sum, d) => sum + preferenceValue(d, skillTotals[d.skillId] ?? 0), 0),
      leftoverSlotCapacity: r.leftoverSlotCapacity - suggestion.placements.reduce((n, p) => n + p.slotSizeUsed, 0),
      freeSlots: remainingSlots(buildSlotCounts(r), placements) };
    jewelUndo.set(editedKey, beforeAdditional);
    selectedBuildKey = editedKey;
    manuallySelectedBuild = true;
    pins = pins.map((p) => p.tieKey === r.tieKey ? results[index] : p);
    renderResults();
    status("Additional jewels applied to the selected build.");
  }
  if (b.id === "undo-additional" && beforeAdditional) {
    results[index] = beforeAdditional;
    jewelUndo.delete(r.tieKey);
    selectedBuildKey = beforeAdditional.tieKey;
    pins = pins.map((p) => p.tieKey === r.tieKey ? results[index] : p);
    beforeAdditional = undefined;
    renderResults();
  }
});
$("result-detail").addEventListener("toggle", (event) => {
  const details = event.target as HTMLDetailsElement;
  if (!details.open || details.dataset.flex === undefined || details.dataset.calculated || !resultContext || !resultData) return;
  details.dataset.calculated = "1";
  const r = results[Number(details.dataset.flex)];
  if (!r) return;
  const original = resultContext.settings;
  const allowed = new Set((original.decos ?? "").split(",").map(Number));
  const stock = original.od === "1" ? numericRecord(original.dc, 0, 99) : undefined;
  const finding = findAdditionalSkills(r, resultData, allowed, stock);
  additional = finding.outcomes.slice(0, 8);
  const body = details.querySelector(".flex-body")!;
  const leftoverSlots = pieceSlots(r).filter((slot) => slot.kind === "armor" && !placementAt(r.placements, slot))
    .map((slot, index) => ({ slotIndex: index, slotLevel: slot.size, pieceLabel: slot.piece, pieceName: slot.name }));
  const remaining = stock && { ...stock };
  if (remaining) for (const placement of r.placements)
    remaining[placement.decorationId] = Math.max(0, (remaining[placement.decorationId] ?? 0) - 1);
  const heuristic = suggestFlexDecorations({ build: r, leftoverSlots, data: resultData,
    desiredSkills: resultTargets(), presetMode: (original.fp ?? "auto") as FlexPresetMode,
    huntFocus: null, allowedDecorationIds: allowed, decorationCounts: remaining });
  body.innerHTML = `<p>${finding.exhaustive ? "Enumeration complete for these empty slots." : "Bounded enumeration. Every shown placement fits, and more may exist."}</p>` +
    (additional.map((outcome, i) => `<article class="additional-option"><strong>${esc(Object.entries(outcome.gains).map(([id, n]) => `${resultSkillName(Number(id))} +${n}`).join(" · "))}</strong><ul>${outcome.placements.map((p) => `<li>${esc(p.piece ?? "slot")} #${(p.slotIndex ?? 0) + 1} · ${p.slotKind} [${p.slotSizeUsed}] · ${esc(resultJewelName(p.decorationId))}</li>`).join("")}</ul>
      ${active ? "" : `<button data-use-additional="${i}">Apply to build</button> ${Object.entries(outcome.gains).map(([id, n]) => `<button data-test-skill="${id}" data-test-level="${Math.min(resultData!.skillsById[Number(id)].maxLevel, (r.skillTotals[Number(id)] ?? 0) + n)}">Prefer ${esc(resultSkillName(Number(id)))}</button><button data-test-required="${id}" data-test-level="${Math.min(resultData!.skillsById[Number(id)].maxLevel, (r.skillTotals[Number(id)] ?? 0) + n)}">Require ${esc(resultSkillName(Number(id)))}</button>`).join(" ")}`}
      </article>`).join("") || "<p>No useful placements from the original search inventory.</p>");
  if (heuristic.length) body.insertAdjacentHTML("beforeend",
    `<details><summary>Playstyle suggestions (armor slots)</summary>${heuristic.map((suggestion) =>
      `<p>${esc(suggestion.explanation)}</p><ul>${suggestion.decorationLoadout.map((p) =>
        `<li>${esc(p.pieceLabel)} [${p.slotLevel}]: ${esc(p.decorationName)}</li>`).join("")}</ul>`).join("")}</details>`);
}, true);
$("saved-builds").addEventListener("click", (event) => {
  const b = (event.target as HTMLElement).closest<HTMLButtonElement>("button");
  if (!b) return;
  if (b.dataset.openSaved !== undefined)
    showSaved(saved[Number(b.dataset.openSaved)]);
  if (b.dataset.exportSaved !== undefined)
    downloadText(
      "mh-wilds-saved-build.json",
      JSON.stringify(saved[Number(b.dataset.exportSaved)], null, 2),
    );
  if (b.dataset.deleteSaved !== undefined) {
    const next = saved.filter((_, i) => i !== Number(b.dataset.deleteSaved));
    if (writeSavedBuilds(next)) {
      saved = next;
      renderSaved();
    } else status("Could not save the library change.");
  }
});
$("inventory-file").addEventListener("change", async (event) => {
  const input = event.target as HTMLInputElement,
    file = input.files?.[0];
  if (!file) return;
  try {
    if (file.size > 1_000_000) throw new Error("Use a file smaller than 1 MB.");
    const imported = normalizeInventory(
        JSON.parse(await file.text()),
        data?.skills,
      ),
      next =
        value("import-mode") === "replace" ? imported : [...owned, ...imported];
    if (!confirm(`${value("import-mode") === "replace" ? "Replace your library with" : "Import"} ${imported.length} talisman(s)? A backup will be kept.`))
      return;
    if (!saveInventory(next))
      throw new Error(
        "Storage unavailable or full. Existing inventory remains saved.",
      );
    owned = next;
    renderMode();
    renderDecos();
    changed();
    status(
      `Imported ${imported.length} talismans; ${owned.length} total. Previous library backed up.`,
    );
  } catch (e) {
    status(e instanceof Error ? e.message : String(e));
  } finally {
    input.value = "";
  }
});
$("inventory-export").addEventListener("click", () =>
  downloadText("mh-wilds-talismans.json", JSON.stringify(owned, null, 2)),
);
$("inventory-backup").addEventListener("click", () => {
  try {
    owned = restoreInventory();
    renderMode();
    changed();
    status("Previous inventory restored.");
  } catch (e) {
    status(e instanceof Error ? e.message : String(e));
  }
});
window.addEventListener("storage", (event) => {
  if (event.key === STORAGE_KEY) {
    owned = readInventory();
    renderMode();
    renderDecos();
    changed();
  }
});
void load();
