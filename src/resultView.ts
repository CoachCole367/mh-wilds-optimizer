import { pieceSlots, placementAt } from "./additionalSkills";
import { escapeAttr as attr, escapeText as esc } from "./html";
import { formatTypedSlots, preferenceValue, remainingSlots } from "./objectives";
import type { BuildContext, SavedBuild } from "./buildStorage";
import type { ArmorKind, BuildResult, NormalizedData } from "./types";

const KINDS: ArmorKind[] = ["head", "chest", "arms", "waist", "legs"];

export type ResultViewState = {
  source: NormalizedData;
  context?: BuildContext;
  displayedSave: SavedBuild | null;
  pendingGear: Map<number, "lock" | "exclude">;
  pins: BuildResult[];
  results: BuildResult[];
  stale: boolean;
  active: boolean;
  beforeAdditional: boolean;
  visibleResults: number;
  runState: "idle" | "running" | "complete" | "empty" | "cancelled" | "failed";
};

export function skillName(id: number, source: NormalizedData | null, context?: BuildContext): string {
  return context?.skillNames[id] ?? source?.skillsById[id]?.name ?? `Skill #${id}`;
}

export function jewelName(id: number, source: NormalizedData | null, context?: BuildContext): string {
  return context?.jewelNames[id] ?? source?.decorationsById[id]?.name ?? `Jewel #${id}`;
}

export function viewResults(view: ResultViewState, index: number) {
  const { source, context: resultContext, displayedSave, pendingGear, pins, results, stale,
    active, beforeAdditional, visibleResults, runState } = view;
  const resultTargets = () => resultContext?.targets ?? [];
  const buildSlotCounts = (b: BuildResult) => {
    const counts = Array<number>(9).fill(0);
    for (const slot of pieceSlots(b, source)) counts[slot.size + (slot.kind === "weapon" ? 4 : 0)]++;
    return counts;
  };
  const resultSkillName = (id: number) => skillName(id, source, resultContext);
  const resultJewelName = (id: number) => jewelName(id, source, resultContext);
const stagedLabel = (id: number, action: "lock" | "exclude") =>
  pendingGear.get(id) === action ? `${action === "lock" ? "Lock" : "Exclude"} staged` : action === "lock" ? "Lock" : "Exclude";
function bonusText(build: BuildResult): string {
  return Object.entries(build.skillTotals).filter(([id, n]) => n > 0 &&
    ["set", "group"].includes(source.skillsById[Number(id)]?.kind ?? ""))
    .map(([id, n]) => `${resultSkillName(Number(id))} ${n}`).join(" · ");
}
function buildCard(b: BuildResult, index: number): string {
  const targets = resultTargets();
  const missing = b.missingRequestedPoints ?? 0;
  const gear = KINDS.map((k) => {
    const item = b.armorPieces?.[k] ?? source.armorById[b.armor[k]];
    return `<tr><th scope="row">${k}</th><td>${esc(item?.name ?? `Unavailable #${b.armor[k]}`)}${item?.upgradeState === "custom" ? " · entered upgrade" : ""}</td><td><button data-lock-result="${index}" data-kind="${k}">${stagedLabel(b.armor[k], "lock")}</button><button data-exclude="${b.armor[k]}">${stagedLabel(b.armor[k], "exclude")}</button></td></tr>`;
  }).join("");
  const slotRows = pieceSlots(b, source).map((slot) => {
    const placement = placementAt(b.placements, slot);
    return `<li><strong>${esc(slot.piece)} #${slot.index + 1}</strong> <span class="slot-symbol ${slot.kind}">${slot.kind} [${slot.size}]</span> ${placement ? esc(resultJewelName(placement.decorationId)) : "Empty"}</li>`;
  }).join("");
  const evaluating = resultContext?.settings.dsMode === "talisman";
  const baseline = evaluating ? results[0] : undefined;
  const preferredMax = targets.reduce((sum, target) => sum + (target.optional ? preferenceValue(target, target.level) : 0), 0);
  const slots = formatTypedSlots(b.freeSlots ?? remainingSlots(buildSlotCounts(b), b.placements));
  const state = resultContext?.provisional ? '<p class="warning">Provisional build from an unfinished search.</p>' : "";
  const needed = Object.entries(b.placements.reduce<Record<number, number>>((acc, p) => {
    acc[p.decorationId] = (acc[p.decorationId] ?? 0) + 1;
    return acc;
  }, {})).map(([id, n]) => `${resultJewelName(Number(id))} × ${n}`).join(" · ");
  const editable = !active;
  return `<article class="result-detail"><h3>${displayedSave ? esc(displayedSave.name) : `Build ${index + 1}`} · ${missing ? `Missing ${missing} required levels` : targets.length ? "Required skills met" : "Original targets unavailable"}</h3>${state}${displayedSave?.notes ? `<p>${esc(displayedSave.notes)}</p>` : ""}
    ${b.charmName.startsWith("Unverified template:") ? '<p class="warning">Hypothetical talisman. Legal roll unverified.</p>' : ""}
    <p>Equipment DEF ${b.defenseMax} · preference utility ${b.optionalSkillPoints ?? 0}${resultContext ? `/${preferredMax}` : ""}</p>
    <p>${esc(slots)} · capacity ${b.leftoverSlotCapacity}</p>
    ${baseline && baseline !== b ? `<p>Compared with ${esc(baseline.charmName)}: ${b.defenseMax - baseline.defenseMax} DEF, ${(b.optionalSkillPoints ?? 0) - (baseline.optionalSkillPoints ?? 0)} preference points, ${missing - (baseline.missingRequestedPoints ?? 0)} missing levels.</p>` : ""}
    ${baseline === b ? '<p>Best ranked talisman in this evaluation.</p>' : ""}
    <table class="simple-table"><tbody>${gear}<tr><th scope="row">Talisman</th><td colspan="2">${esc(b.charmName)}</td></tr></tbody></table>
    <div class="button-row" ${pendingGear.size && editable ? "" : "hidden"}><button id="apply-gear">Apply ${pendingGear.size} gear edits</button><button id="clear-gear">Discard draft</button></div>
    <p>Weapon: ${esc(resultContext?.settings.wt || "No/custom weapon")}${b.weaponGroupBonusId ? ` · group roll #${b.weaponGroupBonusId}` : ""}${resultContext?.settings.ws ? ` · set roll #${esc(resultContext.settings.ws)}` : ""}. ${esc(bonusText(b) || "No active set/group bonus.")}</p>
    <div class="target-checklist">${targets.map((d) => {
      const n = b.skillTotals[d.skillId] ?? 0;
      return `<span class="skill-chip">${esc(resultSkillName(d.skillId))}: ${n}/${d.level} ${d.optional ? `preferred · ${preferenceValue(d, n)} pts` : n >= d.level ? "met" : `missing ${d.level - n}`}</span>`;
    }).join("")}</div>
    <details open><summary>Decorations and empty slots</summary><ul class="slot-list">${slotRows || "<li>No slots</li>"}</ul>${needed ? `<p>Required jewels: ${esc(needed)}</p>` : ""}</details>
    <details><summary>Skills, defense and resistances</summary><ul>${Object.entries(b.skillTotals).map(([id, n]) => {
      const cap = source.skillsById[Number(id)]?.maxLevel;
      return `<li>${esc(resultSkillName(Number(id)))} ${Math.min(n, cap ?? n)}${cap && n > cap ? ` (+${n - cap} over cap)` : ""}</li>`;
    }).join("")}</ul><p>Base DEF ${b.defenseBase} · fitted DEF ${b.defenseMax}. ${Object.entries(b.resist).map(([element, n]) => `${element} ${n}`).join(" · ")}. Equipment totals exclude food and conditional skill effects.</p></details>
    <details><summary>Why this build?</summary><p>${esc(b.category ?? "Ranked representative")} · ${missing} missing · ${b.optionalSkillPoints ?? 0} preference points · ${b.wastedRequestedPoints} excess required levels. Objective: ${esc(resultContext?.settings.sort ?? "unknown")}.</p>
    <p>${b.armorReplacements !== undefined ? `${b.armorReplacements} armor replacements. ` : ""}${b.unownedArmor !== undefined ? `${b.unownedArmor} armor pieces outside your ownership list. ` : ""}Acquisition and upgrade conditions require verification in-game.</p></details>
    ${!missing && resultContext && !resultContext.restrictedInventory && (!displayedSave || displayedSave.version === source.version) ? `<details data-flex="${index}"><summary>Find additional skills</summary><div class="flex-body">Open to calculate.</div></details>` : ""}
    ${editable ? `<div class="button-row"><button data-pin="${index}">${pins.some((p) => p.tieKey === b.tieKey) ? "Unpin" : "Compare"}</button><button data-current="${index}">Use as current build</button><button data-fixed-search="${index}">Search on this gear</button>${displayedSave?.context ? `<button data-reuse-context="${index}">Load original targets and weapon</button>` : ""}<button data-export="${index}">Download checklist</button><button data-share="${index}">Share this build</button>${beforeAdditional ? '<button id="undo-additional">Undo jewel additions</button>' : ""}</div><details><summary>Save a copy</summary><label class="field">Build name<input id="save-name" maxlength="120" value="${attr(displayedSave?.name ?? `Build ${index + 1}`)}"/></label><label class="field">Notes<textarea id="save-notes" maxlength="2000">${esc(displayedSave?.notes ?? "")}</textarea></label><button data-save="${index}">Save build</button></details>` : ""}
    </article>`;
}
function comparisonMarkup(builds: BuildResult[]): string {
  const rows: [string, (build: BuildResult) => string][] = [
    ["Talisman", (b) => b.charmName],
    ["Equipment defense", (b) => `${b.defenseMax}${b === builds[0] ? "" : ` (${b.defenseMax - builds[0].defenseMax >= 0 ? "+" : ""}${b.defenseMax - builds[0].defenseMax})`}`],
    ["Preferred utility", (b) => String(b.optionalSkillPoints ?? 0)],
    ["Missing required levels", (b) => String(b.missingRequestedPoints ?? 0)],
    ["Typed free slots", (b) => formatTypedSlots(b.freeSlots)],
    ["Active bonuses", (b) => bonusText(b) || "None"],
    ["Resistance", (b) => Object.entries(b.resist).map(([k, n]) => `${k} ${n}`).join(" · ")],
    ["Jewel loadout", (b) => b.placements.map((p) => resultJewelName(p.decorationId)).join(", ") || "None"],
    ["Armor replacements", (b) => String(b.armorReplacements ?? "Unknown")],
    ["Armor outside ownership list", (b) => String(b.unownedArmor ?? "Unknown")],
    ...KINDS.map((k): [string, (b: BuildResult) => string] => [k, (b) => b.armorPieces?.[k]?.name ?? source.armorById[b.armor[k]]?.name ?? `#${b.armor[k]}`]),
    ...resultTargets().map((d): [string, (b: BuildResult) => string] => [resultSkillName(d.skillId), (b) => `${b.skillTotals[d.skillId] ?? 0}/${d.level}`]),
    ...[...new Set(builds.flatMap((b) => Object.keys(b.skillTotals)))].filter((id) => !resultTargets().some((t) => t.skillId === Number(id)))
      .map((id): [string, (b: BuildResult) => string] => [resultSkillName(Number(id)), (b) => String(b.skillTotals[Number(id)] ?? 0)]),
  ];
  return `<h3>Pinned comparison</h3><div class="comparison-scroll" tabindex="0"><table class="simple-table"><thead><tr><th scope="col">Metric</th>${builds.map((b) => `<th scope="col">Build ${results.findIndex((r) => r.tieKey === b.tieKey) + 1}</th>`).join("")}</tr></thead><tbody>${rows.map(([label, get]) => `<tr><th scope="row">${esc(label)}</th>${builds.map((b) => `<td class="${get(b) === get(builds[0]) ? "" : "metric-delta"}">${esc(get(b))}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}
  const listState = stale ? '<p class="warning">Settings changed. Showing previous search results.</p>' :
    resultContext?.provisional ? '<p class="warning">Provisional results · search incomplete</p>' : "";
  const list = listState + (results.length
    ? results.slice(0, visibleResults).map((build, i) => {
      const missing = build.missingRequestedPoints ?? 0;
      const previous = results[i - 1];
      const changes = previous ? KINDS.filter((kind) => previous.armor[kind] !== build.armor[kind]) : [];
      const summary = previous
        ? [...changes, ...(previous.charmRankId !== build.charmRankId ? ["talisman"] : [])].join(", ")
        : "";
      return `<article class="result-card"><button class="result-select" data-select-build="${i}" data-result-key="${attr(build.tieKey)}" aria-pressed="${index === i}">
        <strong>Build ${i + 1}${build.category ? ` · ${esc(build.category)}` : ""}</strong>
        <span>${missing ? `Missing ${missing} required levels` : resultContext ? "Required skills met" : "Original targets unavailable"} · ${build.defenseMax} DEF · ${build.optionalSkillPoints ?? 0} preference pts</span>
        <span>${esc(build.charmName)}${summary ? ` · changed ${summary}` : ""}</span>
        <small>${esc(formatTypedSlots(build.freeSlots))}</small>
        ${bonusText(build) ? `<small>${esc(bonusText(build))}</small>` : ""}
      </button></article>`;
    }).join("") : `<p>${runState === "running" ? "Searching for candidates…" : runState === "empty" ? "No builds meet this search." : runState === "cancelled" ? "Stopped before retaining a build." : runState === "failed" ? "Search failed." : "Choose a target and select Find builds."}</p>`);

  const selected = results[index];
  return {
    list,
    detail: selected ? buildCard(selected, index) : "<p>Select a ranked build to inspect its gear and jewels.</p>",
    comparison: pins.length ? comparisonMarkup(pins) : "",
  };
}
