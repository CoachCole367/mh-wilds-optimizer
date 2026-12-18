import { acquisitionSteps } from "./acquisition";
import type { ReviewedMechanics } from "./reviewedMechanics";
import { charmIdentity } from "./charmIdentity";
import { baseArmorId } from "./upgradeTables";
import { craftingRequirements, type CraftingInventory } from "./craftingInventory";
import type { CurrentComparison } from "./currentComparison";
import { pieceSlots, placementAt } from "./additionalSkills";
import { escapeAttr as attr, escapeText as esc } from "./html";
import { formatTypedSlots, preferenceValue, remainingSlots } from "./objectives";
import type { BuildContext, SavedBuild } from "./buildStorage";
import type { ArmorKind, BuildResult, NormalizedData } from "./types";

const KINDS: ArmorKind[] = ["head", "chest", "arms", "waist", "legs"];

export type ResultViewState = {
  source: NormalizedData;
  current?: CurrentComparison;
  craftingInventory?: CraftingInventory;
  mechanics?: ReviewedMechanics;
  unlockedQuests?: string[];
  talismanBaseline?: number;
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
    const id = item ? baseArmorId(item) : b.armor[k];
    return `<tr><th scope="row">${k}</th><td>${esc(item?.name ?? `Unavailable #${b.armor[k]}`)}${item?.upgradeState === "custom" ? " · entered upgrade" : item?.upgradeSource ? ` · ${esc(item.upgradeSource.state)} stage ${item.upgradeSource.stage} · HR ${item.upgradeSource.minHunterRank} · ${esc(item.upgradeSource.title)}` : ""}</td><td><button data-lock-result="${index}" data-kind="${k}">${stagedLabel(id, "lock")}</button><button data-exclude="${id}">${stagedLabel(id, "exclude")}</button></td></tr>`;
  }).join("");
  const slotRows = pieceSlots(b, source).map((slot) => {
    const placement = placementAt(b.placements, slot);
    return `<li><strong>${esc(slot.piece)} #${slot.index + 1}</strong> <span class="slot-symbol ${slot.kind}">${slot.kind} [${slot.size}]</span> ${placement ? esc(resultJewelName(placement.decorationId)) : "Empty"}</li>`;
  }).join("");
  const evaluating = resultContext?.settings.dsMode === "talisman";
  const baseline = evaluating ? results.find((r) => r.charmRankId === view.talismanBaseline) ?? results[0] : undefined;
  const preferredMax = targets.reduce((sum, target) => sum + (target.optional ? preferenceValue(target, target.level) : 0), 0);
  const free = b.freeSlots ?? remainingSlots(buildSlotCounts(b), b.placements);
  const slots = formatTypedSlots(free);
  const histogram = `<div class="slot-histogram" aria-label="Free decoration sockets">${(["Armor", "Weapon"] as const).map((kind, offset) =>
    `<div><strong>${kind}</strong> ${[4, 3, 2, 1].map((size) =>
      `<span class="slot-symbol ${kind.toLowerCase()}" aria-label="${kind} level ${size}, ${free[size + offset * 4] ?? 0} free">${size} × ${free[size + offset * 4] ?? 0}</span>`).join(" ")}</div>`).join("")}</div>`;
  const state = resultContext?.provisional ? '<p class="warning">Provisional build from an unfinished search.</p>' : "";
  const needed = Object.entries(b.placements.reduce<Record<number, number>>((acc, p) => {
    acc[p.decorationId] = (acc[p.decorationId] ?? 0) + 1;
    return acc;
  }, {})).map(([id, n]) => `${resultJewelName(Number(id))} × ${n}`).join(" · ");
  const crafting = view.craftingInventory ? craftingRequirements(KINDS.map((k) => b.armorPieces?.[k] ?? source.armorById[b.armor[k]]).filter(Boolean), view.craftingInventory) : undefined;
  const quests = view.mechanics?.datasetVersion === source.version ? view.mechanics.quests.filter((q) =>
    KINDS.some((k) => q.armorIds.includes(b.armorPieces?.[k] ? baseArmorId(b.armorPieces[k]) : b.armor[k]))) : [];
  const rank = Number(resultContext?.settings.hr);
  const acquisition = view.craftingInventory ? acquisitionSteps(
    KINDS.flatMap((k) => { const piece = b.armorPieces?.[k] ?? source.armorById[b.armor[k]]; return piece ? [piece] : []; }),
    view.craftingInventory, view.mechanics?.datasetVersion === source.version ? view.mechanics : undefined,
    Number.isFinite(rank) && rank > 0 ? rank : undefined, view.unlockedQuests ?? []) : undefined;
  const nextSteps = acquisition?.missing.length ? `<h4>Next acquisition steps</h4>
    <p>Armor outside your recorded ownership: ${acquisition.missing.map(esc).join(", ")}.</p>
    ${acquisition.quests.length ? `<ul>${acquisition.quests.slice(0, 5).map(({ quest, armor, access }) =>
      `<li>${esc(quest.name)} · ${esc(access)} · HR ${quest.minHunterRank} · unlocks ${armor.map(esc).join(", ")}</li>`).join("")}</ul>
      <p>Quest associations come from the reviewed table. Verify event access in game.</p>` :
      "<p>Verified quest associations are unavailable for these pieces.</p>"}` : "";
  const questDetails = quests.length ? `<h4>Listed acquisition quests</h4><ul>${quests.map((q) =>
    `<li>${esc(q.name)} · ${q.status} · HR ${q.minHunterRank} · ${view.unlockedQuests?.includes(q.id) ? "recorded unlocked" : "unlock unknown"}</li>`).join("")}</ul>
    <p>Event availability may change. Verify current access in game. Source ${esc(view.mechanics!.source.title)} · ${esc(view.mechanics!.source.revision)}.</p>` : "<p>Quest access is unknown.</p>";
  const craftingDetails = crafting ? `<details><summary>Armor crafting requirements</summary>
    <p>Database-listed recipes for armor outside your ownership list.</p>${nextSteps}${questDetails}
    <p>Zenny ${crafting.zenny}${crafting.zennyShort === undefined ? " · inventory unknown" : ` · short ${crafting.zennyShort}`}</p>
    <ul>${crafting.materials.map((m) => `<li>${esc(m.name)} × ${m.quantity}${m.short === undefined ? " · inventory unknown" : ` · short ${m.short}`}</li>`).join("") || "<li>No listed materials</li>"}</ul>
    ${crafting.unknown ? `<p>${crafting.unknown} armor recipe(s) unavailable.</p>` : ""}
    <p>Source ${KINDS.map((k) => `<a href="https://wilds.mhdb.io/${encodeURIComponent(source.locale)}/armor/${b.armorPieces?.[k] ? baseArmorId(b.armorPieces[k]) : b.armor[k]}" target="_blank" rel="noopener noreferrer">${k}</a>`).join(" · ")} · data ${esc(source.version)}</p></details>` : "";
  const current = view.current;
  const signed = (n: number) => n > 0 ? `+${n}` : String(n);
  const skillDelta = current ? [...new Set([...Object.keys(current.skills), ...Object.keys(b.skillTotals)])]
    .map(Number).map((id) => {
      const cap = source.skillsById[id]?.maxLevel ?? Infinity;
      const before = Math.min(cap, current.skills[id] ?? 0), after = Math.min(cap, b.skillTotals[id] ?? 0);
      return { id, before, after, delta: after - before };
    }).filter((s) => s.delta !== 0).sort((a, b) => resultSkillName(a.id).localeCompare(resultSkillName(b.id))) : [];
  const jewelCounts = (ids: number[]) => ids.reduce<Record<number, number>>((a, id) => { a[id] = (a[id] ?? 0) + 1; return a; }, {});
  const neededCounts = jewelCounts(b.placements.map((p) => p.decorationId));
  const previousCounts = jewelCounts(current?.decorationIds ?? []);
  const jewelChanges = [...new Set([...Object.keys(neededCounts), ...Object.keys(previousCounts)])].map(Number)
    .filter((id) => (neededCounts[id] ?? 0) !== (previousCounts[id] ?? 0));
  const shortfalls = current?.inventory ? Object.entries(neededCounts)
    .map(([id, n]) => ({ id: Number(id), n: Math.max(0, n - (current.inventory![Number(id)] ?? 0)) })).filter((p) => p.n) : [];
  const currentChanges = current ? `<details><summary>Changes from recorded current equipment</summary>
    <p>Live comparison with your current profile. Weapon changes and acquisition costs are excluded from replacement counts. Jewel copies may be moved between sockets.</p>
    <ul>${KINDS.filter((k) => current.armor[k] !== (b.armorPieces?.[k] ? baseArmorId(b.armorPieces[k]) : b.armor[k])).map((k) => `<li>${k}: ${esc(source.armorById[current.armor[k] ?? 0]?.name ?? "Unspecified")} → ${esc(b.armorPieces?.[k]?.name ?? source.armorById[b.armor[k]]?.name ?? String(b.armor[k]))}</li>`).join("")}
    ${current.charmKey !== (b.equippedCharm ? charmIdentity(b.equippedCharm) : b.charmRankId ? `database:${b.charmRankId}` : null) ? `<li>Talisman → ${esc(b.charmName)}</li>` : ""}
    ${jewelChanges.map((id) => `<li>${esc(resultJewelName(id))} copies ${signed((neededCounts[id] ?? 0) - (previousCounts[id] ?? 0))}</li>`).join("")}</ul>
    <h4>Skill changes</h4><ul>${skillDelta.map((s) => `<li>${esc(resultSkillName(s.id))} ${s.before} → ${s.after} (${signed(s.delta)})</li>`).join("") || "<li>No skill changes</li>"}</ul>
    <h4>Jewel inventory shortfalls</h4><p>${current.inventory ? shortfalls.map((p) => `${esc(resultJewelName(p.id))} × ${p.n}`).join(" · ") || "None recorded" : "Inventory quantities not recorded"}</p></details>` : "";
  const editable = !active;
  return `<article class="result-detail"><h3>${displayedSave ? esc(displayedSave.name) : `Build ${index + 1}`} · ${missing ? `Missing ${missing} required levels` : targets.length ? "Required skills met" : "Original targets unavailable"}</h3>${state}${displayedSave?.notes ? `<p>${esc(displayedSave.notes)}</p>` : ""}
    ${b.equippedCharm?.provenance ? `<p>Reviewed talisman source ${esc(b.equippedCharm.provenance.title)} · ${esc(b.equippedCharm.provenance.revision)}. Ownership and drop probability are unknown.</p>` : ""}
    ${b.charmName.startsWith("Unverified template:") ? '<p class="warning">Hypothetical talisman. Legal roll unverified.</p>' : ""}
    <p>Equipment DEF ${b.defenseMax} · preference utility ${b.optionalSkillPoints ?? 0}${resultContext ? `/${preferredMax}` : ""}</p>
    <p>${esc(slots)} · capacity ${b.leftoverSlotCapacity}</p>
    ${histogram}
    ${b.slotOpportunity ? `<p>${b.slotOpportunity.supportedSkills} remaining targets supported by ${b.slotOpportunity.compatibleTypes} compatible jewel types. Options are counted individually.</p>` : ""}
    ${baseline && baseline !== b ? `<p>Compared with ${esc(baseline.charmName)}: ${b.defenseMax - baseline.defenseMax} DEF, ${(b.optionalSkillPoints ?? 0) - (baseline.optionalSkillPoints ?? 0)} preference points, ${missing - (baseline.missingRequestedPoints ?? 0)} missing levels.</p>` : ""}
    ${baseline === b ? '<p>Comparison baseline talisman.</p>' : ""}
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
    ${currentChanges}
    ${craftingDetails}
    <details><summary>Why this build?</summary><p>${esc(b.category ?? "Ranked representative")} · ${missing} missing · ${b.optionalSkillPoints ?? 0} preference points · ${b.wastedRequestedPoints} excess required levels. Objective: ${esc(resultContext?.settings.sort ?? "unknown")}.</p>
    <p>${b.armorReplacements !== undefined ? `${b.armorReplacements} armor replacements. ` : ""}${b.unownedArmor !== undefined ? `${b.unownedArmor} armor pieces outside your ownership list. ` : ""}Acquisition and upgrade conditions require verification in-game.</p></details>
    ${!missing && resultContext && !resultContext.restrictedInventory && (!displayedSave || displayedSave.version === source.version) ? `<details data-flex="${index}"><summary>Find additional skills</summary><div class="flex-body">Open to calculate.</div></details>` : ""}
    ${editable ? `<div class="button-row"><button data-pin="${index}">${pins.some((p) => p.tieKey === b.tieKey) ? "Unpin" : "Compare"}</button><button data-current="${index}">Use as current build</button><button data-fixed-search="${index}">Search on this gear</button>${displayedSave?.context ? `<button data-reuse-context="${index}">Load original targets and weapon</button>` : ""}<button data-export="${index}">Download checklist</button><button data-share="${index}">Share this build</button>${beforeAdditional ? '<button id="undo-additional">Undo jewel additions</button>' : ""}</div><details><summary>Save a copy</summary><label class="field">Build name<input id="save-name" maxlength="120" value="${attr(displayedSave?.name ?? `Build ${index + 1}`)}"/></label><label class="field">Notes<textarea id="save-notes" maxlength="2000">${esc(displayedSave?.notes ?? "")}</textarea></label><button data-save="${index}">Save build</button></details>` : ""}
    </article>`;
}
function comparisonMarkup(builds: BuildResult[]): string {
  const baseline = builds[0];
  const delta = (n: number, before: number) => n === before ? "" : ` (${n > before ? "+" : ""}${n - before})`;
  const numberMetric = (n: number, before: number) => `${n}${delta(n, before)}`;
  const rows: [string, (build: BuildResult) => string][] = [
    ["Talisman", (b) => b.charmName],
    ["Equipment defense", (b) => `${b.defenseMax}${b === builds[0] ? "" : ` (${b.defenseMax - builds[0].defenseMax >= 0 ? "+" : ""}${b.defenseMax - builds[0].defenseMax})`}`],
    ["Preferred utility", (b) => numberMetric(b.optionalSkillPoints ?? 0, baseline.optionalSkillPoints ?? 0)],
    ["Missing required levels", (b) => numberMetric(b.missingRequestedPoints ?? 0, baseline.missingRequestedPoints ?? 0)],
    ["Typed free slots", (b) => formatTypedSlots(b.freeSlots)],
    ["Active bonuses", (b) => bonusText(b) || "None"],
    ["Resistance", (b) => Object.entries(b.resist).map(([k, n]) => `${k} ${numberMetric(n, baseline.resist[k as keyof typeof b.resist])}`).join(" · ")],
    ["Jewel loadout", (b) => b.placements.map((p) => resultJewelName(p.decorationId)).join(", ") || "None"],
    ["Armor replacements", (b) => b.armorReplacements === undefined || baseline.armorReplacements === undefined ? String(b.armorReplacements ?? "Unknown") : numberMetric(b.armorReplacements, baseline.armorReplacements)],
    ["Armor outside ownership list", (b) => b.unownedArmor === undefined || baseline.unownedArmor === undefined ? String(b.unownedArmor ?? "Unknown") : numberMetric(b.unownedArmor, baseline.unownedArmor)],
    ...KINDS.map((k): [string, (b: BuildResult) => string] => [k, (b) => b.armorPieces?.[k]?.name ?? source.armorById[b.armor[k]]?.name ?? `#${b.armor[k]}`]),
    ...resultTargets().map((d): [string, (b: BuildResult) => string] => [resultSkillName(d.skillId), (b) => `${b.skillTotals[d.skillId] ?? 0}/${d.level}${delta(b.skillTotals[d.skillId] ?? 0, baseline.skillTotals[d.skillId] ?? 0)}`]),
    ...[...new Set(builds.flatMap((b) => Object.keys(b.skillTotals)))].filter((id) => !resultTargets().some((t) => t.skillId === Number(id)))
      .map((id): [string, (b: BuildResult) => string] => [resultSkillName(Number(id)), (b) => numberMetric(b.skillTotals[Number(id)] ?? 0, baseline.skillTotals[Number(id)] ?? 0)]),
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
