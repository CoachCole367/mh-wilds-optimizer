import {
  readInventory,
  saveInventory,
  normalizeInventory,
  restoreInventory,
  STORAGE_KEY,
  charmSignature,
} from "../charm-inventory.js";
const $ = (id) => document.getElementById(id);
const esc = (text) =>
  String(text).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
let loadId = 0;
let inventory = readInventory(),
  skills = [],
  editing = null;
function status(text) {
  $("builder-status").textContent = text;
}
function options(id) {
  const known = skills.some((s) => s.id === id);
  const empty = id ? "" : '<option value="">Choose a skill</option>';
  return (
    empty + (!known && id
      ? `<option value="${id}">Unknown skill #${id} (preserved)</option>`
      : "") +
    skills
      .map(
        (s) =>
          `<option value="${s.id}" ${s.id === id ? "selected" : ""}>${esc(s.name)} (${esc(s.kind)}, max ${s.max})</option>`,
      )
      .join("")
  );
}
function row(id, level = 1) {
  const div = document.createElement("div");
  div.className = "skill-row";
  div.innerHTML = `<label>Skill<select class="skill-select">${options(id)}</select></label><label>Level<input class="skill-level" type="number" min="1" max="99" value="${level}"/></label><button type="button" class="remove-skill-row">Remove</button>`;
  div.querySelector("button").onclick = () => div.remove();
  $("skill-rows").append(div);
}
function reset() {
  editing = null;
  $("charm-name").value = "";
  $("charm-rarity").value = "";
  [1, 2, 3].forEach((i) => ($("slot-" + i).value = "0"));
  $("weapon-slot").value = "0";
  $("skill-rows").innerHTML = "";
  row();
  $("add-charm").textContent = "Add Talisman";
  $("add-charm").disabled = false;
  $("cancel-edit").hidden = true;
}
function render() {
  const query = $("library-search").value.trim().toLocaleLowerCase();
  const sort = $("library-sort").value;
  const skillName = (id) => skills.find((s) => s.id === Number(id))?.name ?? `Skill #${id}`;
  const visible = inventory.map((charm, i) => ({ charm, i })).filter(({ charm }) =>
    `${charm.name} ${charm.rarity ?? ""} ${Object.keys(charm.skills).map(skillName).join(" ")}`.toLocaleLowerCase().includes(query));
  if (sort === "name") visible.sort((a, b) => a.charm.name.localeCompare(b.charm.name));
  if (sort === "rarity") visible.sort((a, b) => (b.charm.rarity ?? 0) - (a.charm.rarity ?? 0));
  $("owned-list").innerHTML = visible
      .map(
        ({ charm: c, i }) =>
          `<article class="owned-card"><strong>${esc(c.name)}</strong>${c.rarity ? ` · Rarity ${c.rarity}` : ""}<p>Armor slots: ${c.slots.join("-")} · weapon slot: ${c.weaponSlot ?? 0}</p><p>${
            Object.entries(c.skills)
              .map(
                ([id, n]) =>
                  `${esc(skillName(id))} +${n}`,
              )
              .join(", ") || "Slot-only talisman"
          }</p><button data-edit="${i}">Edit</button><button data-delete="${i}">Delete (backup retained)</button></article>`,
      )
      .join("") || (inventory.length ? "<p>No matching talismans.</p>" : "<p>No talismans saved yet.</p>");
  $("library-summary").textContent =
    `${visible.length} of ${inventory.length} talismans on this device.`;
}
function commit(next, message) {
  if (!saveInventory(next)) {
    status(
      "Could not save: browser storage is unavailable or full. The previous library is preserved.",
    );
    return false;
  }
  inventory = next;
  render();
  status(message);
  return true;
}
$("library-search").oninput = render;
$("library-sort").onchange = render;
$("add-skill-row").onclick = () => row();
$("cancel-edit").onclick = () => {
  reset();
  status("Edit cancelled. Original talisman was preserved.");
};
$("add-charm").onclick = () => {
  try {
    const points = {};
    for (const r of $("skill-rows").querySelectorAll(".skill-row")) {
      const id = Number(r.querySelector("select").value),
        n = Number(r.querySelector("input").value);
      if (!id) continue;
      if (
        !Number.isInteger(n) ||
        n < 1 ||
        n > (skills.find((s) => s.id === id)?.max ?? 99)
      )
        throw Error("Choose a valid skill level.");
      points[id] = Math.max(points[id] ?? 0, n);
    }
    const original = editing === null ? {} : inventory[editing];
    const charm = normalizeInventory(
      [
        {
          ...original,
          name:
            $("charm-name").value || `Owned Talisman ${inventory.length + 1}`,
          rarity: Number($("charm-rarity").value) || undefined,
          skills: points,
          slots: [1, 2, 3].map((i) => Number($("slot-" + i).value)),
          weaponSlot: Number($("weapon-slot").value),
        },
      ],
      skills,
    )[0];
    const next = inventory.slice();
    if (editing === null) {
      const match = inventory.find((item) => charmSignature(item) === charmSignature(charm));
      if (match && !confirm(`This roll matches ${match.name}. Keep both entries?`)) {
        status("Duplicate entry kept as an unsaved draft.");
        return;
      }
      next.push(charm);
    }
    else next[editing] = charm;
    if (commit(next, `Saved ${charm.name}.`)) reset();
  } catch (e) {
    status(e.message);
  }
};
$("owned-list").onclick = (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.delete !== undefined) {
    const i = Number(b.dataset.delete);
    if (
      commit(
        inventory.filter((_, n) => n !== i),
        "Talisman deleted. Restore previous inventory to undo.",
      )
    )
      reset();
    return;
  }
  if (b.dataset.edit === undefined) return;
  editing = Number(b.dataset.edit);
  const c = inventory[editing];
  $("charm-name").value = c.name;
  $("charm-rarity").value = c.rarity ?? "";
  [1, 2, 3].forEach((i) => ($("slot-" + i).value = c.slots[i - 1]));
  $("weapon-slot").value = c.weaponSlot ?? 0;
  $("skill-rows").innerHTML = "";
  Object.entries(c.skills).forEach(([id, n]) => row(Number(id), n));
  $("add-charm").textContent = "Save Changes";
  $("cancel-edit").hidden = false;
  status(`Editing ${c.name}. Original remains saved until Save Changes.`);
  $("charm-name").focus();
};
$("import-json").onclick = () => {
  try {
    const text = $("json-io").value;
    if (new TextEncoder().encode(text).byteLength > 1_000_000) throw Error("Use an inventory smaller than 1 MB.");
    const imported = normalizeInventory(JSON.parse(text), skills);
    const signatures = new Set(inventory.map(charmSignature));
    const duplicates = imported.filter((charm) => signatures.has(charmSignature(charm))).length;
    const action = $("import-mode").value === "merge" ? "Merge" : "Replace the library with";
    if (!confirm(`${action} ${imported.length} talisman(s), including ${duplicates} matching an existing roll? Previous inventory is backed up.`)) return;
    const next =
      $("import-mode").value === "merge"
        ? [...inventory, ...imported]
        : imported;
    if (
      commit(
        next,
        `Imported ${imported.length} talismans. Previous inventory backed up.`,
      )
    )
      reset();
  } catch (e) {
    status(e.message);
  }
};
$("export-json").onclick = () => {
  const text = JSON.stringify(inventory, null, 2);
  $("json-io").value = text;
  const url = URL.createObjectURL(
    new Blob([text], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = "mh-wilds-talismans.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
$("copy-json").onclick = async () => {
  const text = JSON.stringify(inventory, null, 2);
  $("json-io").value = text;
  try {
    await navigator.clipboard.writeText(text);
    status("Inventory JSON copied.");
  } catch {
    status("Clipboard unavailable; copy the JSON below.");
  }
};
$("clear-all").onclick = () => {
  if (!confirm("Clear the talisman library? Restore previous inventory can undo it.")) return;
  if (commit([], "Library cleared. Restore previous inventory to undo."))
    reset();
};
$("restore-backup").onclick = () => {
  try {
    inventory = restoreInventory();
    render();
    reset();
    status("Previous library restored.");
  } catch (e) {
    status(e.message);
  }
};
async function loadSkills() {
  const id = ++loadId;
  const locale = $("locale").value;
  status("Loading skills…");
  let fallback = false;
  try {
    let payload;
    try {
      const response = await fetch(`https://wilds.mhdb.io/${locale}/skills`, { signal: AbortSignal.timeout(6000) });
      if (!response.ok) throw Error(`Skill load failed (${response.status})`);
      payload = await response.json();
    } catch {
      const response = await fetch("../data/mhdb-en.json", { signal: AbortSignal.timeout(6000) });
      if (!response.ok) throw Error("Skill data unavailable");
      payload = (await response.json()).skills;
      fallback = true;
    }
    if (loadId !== id) return;
    if (!Array.isArray(payload)) throw Error("Unexpected skill data");
    skills = payload.filter((s) => Number.isSafeInteger(s?.id) && typeof s.name === "string" &&
      ["armor", "weapon"].includes(s.kind))
      .map((s) => ({
        id: s.id, name: s.name, kind: s.kind,
        max: Number.isInteger(s.maxLevel) ? s.maxLevel : Math.max(1, ...(s.ranks ?? []).map((r) => r.level)),
      })).sort((a, b) => a.name.localeCompare(b.name, fallback ? "en" : locale));
    for (const select of $("skill-rows").querySelectorAll("select"))
      select.innerHTML = options(Number(select.value));
    if (!$("skill-rows").children.length && editing === null) row();
    render();
    status(`${fallback ? "Using the bundled English skill list. " : ""}Enter each talisman as shown in game. Legal roll combinations need in-game verification.`);
  } catch (error) {
    if (loadId !== id) return;
    render();
    status(`${error.message}. Your inventory remains saved. Retry by changing the language.`);
  }
}
$("locale").onchange = () => void loadSkills();
window.addEventListener("storage", (event) => {
  if (event.key === STORAGE_KEY) {
    inventory = readInventory();
    render();
    if (editing !== null) {
      $("add-charm").disabled = true;
      status("The library changed in another tab. Cancel this draft before editing again.");
    } else status("Library updated in another tab.");
  }
});
render();
void loadSkills();
