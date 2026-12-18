import { escapeAttr as attr, escapeText as esc } from "./html";
import type { DesiredSkill, NormalizedData } from "./types";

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
function bonusGuidance(data: NormalizedData, id: number, rolls: { set: string; group: string }): string {
  const kind = data.skillsById[id]?.kind;
  if (kind !== "set" && kind !== "group") return "";
  const roll = kind === "group" ? rolls.group : rolls.set;
  const selectedSet = data.armorSetsById[Number(roll)];
  const ranks = new Set<string>();
  let weaponContributes = false;
  for (const set of Object.values(data.armorSetsById)) {
    const selected = !!roll && (kind === "group" ? String(set.groupBonusId) === roll :
      !!selectedSet && (set.bonusId !== null ? set.bonusId === selectedSet.bonusId : set.id === selectedSet.id));
    for (const rank of kind === "group" ? set.groupBonusRanks : set.bonusRanks) {
      if (!rank.skills[id]) continue;
      ranks.add(`${rank.pieces} pieces → level ${rank.skills[id]}`);
      weaponContributes ||= selected;
    }
  }
  return ([...ranks].join(" · ") || "No thresholds in this dataset") +
    (weaponContributes ? " · selected weapon roll contributes one piece" : "");
}

export function skillChoices(data: NormalizedData, desired: DesiredSkill[], favorites: Set<number>,
  query: string, kind: string, limit: number, rolls: { set: string; group: string }): { html: string; more: boolean } {
  const q = query.trim().normalize("NFKC").toLocaleLowerCase();
  const matching = data.skills.filter((s) =>
    (kind === "all" || kind === s.kind || (kind === "favorites" && favorites.has(s.id))) &&
    `${s.name.normalize("NFKC").toLocaleLowerCase()} ${ALIASES[s.id] ?? ""}`.includes(q));
  const html = matching.slice(0, limit).map((s) => {
    const guidance = bonusGuidance(data, s.id, rolls);
    return `<div class="skill-choice"><button data-add-skill="${s.id}" ${desired.some((d) => d.skillId === s.id) ? "disabled" : ""}>${esc(s.name)} <small>${esc(s.kind)} · max ${s.maxLevel}</small>${guidance ? `<small>${esc(guidance)}</small>` : ""}</button><button data-favorite="${s.id}" aria-label="${favorites.has(s.id) ? "Unfavorite" : "Favorite"} ${attr(s.name)}" aria-pressed="${favorites.has(s.id)}">${favorites.has(s.id) ? "★" : "☆"}</button></div>`;
  }).join("") || "<p>No matching skills.</p>";
  return { html, more: matching.length > limit };
}

export function desiredTargets(data: NormalizedData, desired: DesiredSkill[],
  rolls: { set: string; group: string }): string {
  return desired
      .map((d) => {
        const s = data.skillsById[d.skillId];
        if (!s) return `<article class="target-row">Unavailable skill #${d.skillId} <button data-remove-skill="${d.skillId}">Remove</button></article>`;
        return `<article class="target-row"><strong>${esc(s.name)}</strong><div class="level-picker">${Array.from({ length: s.maxLevel }, (_, i) => `<button data-skill-level="${d.skillId}" data-level="${i + 1}" aria-label="${attr(s.name)} level ${i + 1}" aria-pressed="${d.level === i + 1}" class="level-btn ${d.level === i + 1 ? "active" : ""}">${i + 1}</button>`).join("")}</div><label><input type="checkbox" data-optional="${d.skillId}" ${d.optional ? "checked" : ""}/>Preferred</label>${d.optional ? `<label class="field">Priority for ${esc(s.name)}<input type="number" min="1" max="10" data-weight="${d.skillId}" value="${d.weight ?? 1}"/></label><label class="field">Utility awarded at each level<input data-breakpoints="${d.skillId}" placeholder="e.g. 0,0,4" value="${attr(d.breakpoints?.join(",") ?? "")}"/></label>` : ""}<button data-remove-skill="${d.skillId}" aria-label="Remove ${attr(s.name)}">Remove</button><details><summary>Effects and activation</summary><p>${esc(s.description)}</p>${bonusGuidance(data, s.id, rolls) ? `<p>${esc(bonusGuidance(data, s.id, rolls))}</p>` : ""}${Object.entries(
          s.rankDescriptions,
        )
          .map(([lv, text]) => `<p>Level ${lv}: ${esc(text)}</p>`)
          .join("")}</details></article>`;
      })
      .join("") ||
    "<p>No targets yet. Add a skill or try the comfort example.</p>";
}
