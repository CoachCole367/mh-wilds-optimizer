import { readMechanics, validMechanics, writeMechanics, type ReviewedMechanics } from "./reviewedMechanics";
import { readUpgradeTable, validUpgradeTable, writeUpgradeTable, type UpgradeTable } from "./upgradeTables";
import { downloadText } from "./buildStorage";
import type { NormalizedData } from "./types";

type Controls = {
  data: () => NormalizedData | null;
  setMechanics: (table: ReviewedMechanics) => void;
  setUpgrades: (table: UpgradeTable) => void;
  mechanicsStatus: (message?: string) => void;
  upgradeStatus: (message?: string) => void;
  quests: () => void;
  changed: () => void;
  status: (message: string) => void;
};

export function bindReviewedDataControls(controls: Controls): void {
  const element = (id: string) => document.getElementById(id)!;
  const template = (kind: "mechanics" | "upgrade") => {
    const data = controls.data();
    if (!data) { controls.status("Load equipment data first."); return; }
    const source = { title: "", url: "", revision: "", released: true };
    const fields = kind === "mechanics" ? { quests: [], weaponRolls: [], talismans: [], presets: [] } : { variants: [] };
    downloadText(`mh-wilds-${kind === "mechanics" ? "mechanics" : "upgrades"}-template.json`,
      JSON.stringify({ schema: 1, datasetVersion: data.version, source, ...fields }, null, 2));
  };
  element("mechanics-template").addEventListener("click", () => template("mechanics"));
  element("upgrade-template").addEventListener("click", () => template("upgrade"));
  element("mechanics-file").addEventListener("change", async (event) => {
    const input = event.target as HTMLInputElement, file = input.files?.[0];
    if (!file) return;
    try {
      const data = controls.data();
      if (!data || file.size > 5_000_000) throw new Error("Load equipment data and use a table under 5 MB.");
      const parsed: unknown = JSON.parse(await file.text());
      if (!validMechanics(parsed, data)) throw new Error("Invalid mechanics table, source or database version.");
      if (!writeMechanics(parsed)) throw new Error("Could not save the table.");
      controls.setMechanics(parsed); controls.mechanicsStatus(); controls.quests(); controls.changed();
    } catch (error) { controls.mechanicsStatus(error instanceof Error ? error.message : "Import failed."); }
    finally { input.value = ""; }
  });
  element("mechanics-restore").addEventListener("click", () => {
    const previous = readMechanics(true), data = controls.data();
    if (!previous || !data || !validMechanics(previous, data)) { controls.mechanicsStatus("No compatible backup table."); return; }
    if (!writeMechanics(previous)) { controls.mechanicsStatus("Could not restore the table."); return; }
    controls.setMechanics(previous); controls.mechanicsStatus(); controls.quests(); controls.changed();
  });
  element("upgrade-table-file").addEventListener("change", async (event) => {
    const input = event.target as HTMLInputElement, file = input.files?.[0];
    if (!file) return;
    try {
      const data = controls.data();
      if (!data || file.size > 5_000_000) throw new Error("Load equipment data and use a table under 5 MB.");
      const parsed: unknown = JSON.parse(await file.text());
      if (!validUpgradeTable(parsed, data)) throw new Error("Invalid table, source, rank guard or database version.");
      if (!writeUpgradeTable(parsed)) throw new Error("Could not save the table. Previous data remains available.");
      controls.setUpgrades(parsed); controls.upgradeStatus(); controls.changed();
    } catch (error) { controls.upgradeStatus(error instanceof Error ? error.message : "Import failed."); }
    finally { input.value = ""; }
  });
  element("upgrade-restore").addEventListener("click", () => {
    const previous = readUpgradeTable(true), data = controls.data();
    if (!previous || !data || !validUpgradeTable(previous, data)) { controls.upgradeStatus("No compatible backup table."); return; }
    if (!writeUpgradeTable(previous)) { controls.upgradeStatus("Could not restore the table."); return; }
    controls.setUpgrades(previous); controls.upgradeStatus(); controls.changed();
  });
}
