import { test, expect, type BrowserContext, type Page } from "@playwright/test";
import { sampleRawPayload } from "../src/__tests__/fixtures/samplePayload";

async function mockData(context: BrowserContext) {
  const payload = structuredClone(sampleRawPayload);
  payload.armor.forEach((piece) => {
    piece.skills = [];
    piece.crafting = { zennyCost: 100, materials: [{ item: { id: 999, name: "Test Ore" }, quantity: 2 }] };
  });
  payload.charms.forEach((charm) =>
    charm.ranks.forEach((rank) => {
      rank.skills = [];
    }),
  );
  await context.route("https://wilds.mhdb.io/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const body =
      path === "/version"
        ? { version: "browser-fixture" }
        : path.endsWith("/armor/sets")
          ? payload.armorSets
          : path.endsWith("/armor")
            ? payload.armor
            : path.endsWith("/skills")
              ? payload.skills
              : path.endsWith("/decorations")
                ? payload.decorations
                : path.endsWith("/charms")
                  ? payload.charms
                  : [];
    await route.fulfill({ json: body });
  });
}
async function ready(page: Page) {
  await page.goto("./");
  await expect(page.locator("#data-status")).toContainText("browser-fixture");
  await page
    .getByRole("searchbox", { name: "Search skills", exact: true })
    .fill("Constitution");
  await page
    .locator("#skill-options button")
    .filter({ hasText: "Constitution" })
    .first()
    .click();
  await expect(
    page.getByRole("button", { name: "Find builds", exact: true }),
  ).toBeEnabled();
}
async function search(page: Page) {
  await page.getByRole("button", { name: "Find builds", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Find builds", exact: true }),
  ).toBeEnabled();
}
test.beforeEach(async ({ context }) => {
  await mockData(context);
});

test("unified skill picker supports a set-only target and project navigation", async ({
  page,
}) => {
  await page.goto("./");
  await expect(page.locator("#data-status")).toContainText("browser-fixture");
  await page.locator("#skill-type").selectOption("set");
  await page.locator('#skill-options button[data-add-skill="3"]').click();
  await expect(page.locator("#desired-list")).toContainText("Set Synergy");
  await expect(page.locator("#skill-options")).toContainText("2 pieces");
  await search(page);
  await expect(page.locator("#result-detail")).toContainText(
    "Set Synergy: 1/1 met",
  );
  await page
    .getByRole("link", { name: "Talisman library", exact: true })
    .first()
    .click();
  await expect(page.locator("#add-charm")).toBeVisible();
  await expect(page.locator(".skill-select option").first()).toBeAttached();
  await page.getByRole("link", { name: "Optimizer", exact: true }).click();
  await expect(page.locator("#skill-options")).toBeVisible();
  await page.getByRole("link", { name: "FAQ", exact: true }).first().click();
  await expect(
    page.getByRole("heading", {
      name: "Frequently asked questions",
      exact: true,
    }),
  ).toBeVisible();
});

test("owned jewel quantities determine feasibility and changed settings invalidate results", async ({
  page,
}) => {
  await ready(page);
  await page.getByLabel("Use only quantities I own").check();
  await page.getByText("Decoration types and quantities", { exact: true }).click();
  await search(page);
  await expect(page.locator(".result-card")).toHaveCount(0);
  await page.getByLabel(/Owned copies of Constitution/).fill("1");
  await search(page);
  await expect(page.locator(".result-card").first()).toContainText(
    "Required skills met",
  );
  await page.getByLabel(/Owned copies of Constitution/).fill("0");
  await expect(page.locator(".result-card").first()).toBeVisible();
  await expect(page.locator("#results")).toContainText("Showing previous search results");
  await expect(page.locator("#run-status")).toContainText("Settings changed");
});

test("talisman editing preserves the original until saved and escapes imported names", async ({
  page,
}) => {
  await page.goto("./charm-builder/");
  await expect(page.locator(".skill-select option").first()).toBeAttached();
  await page.locator("#charm-name").fill("<img src=x onerror=alert(1)>");
  await page.locator("#weapon-slot").fill("2");
  await page.locator("#add-charm").click();
  await expect(page.locator(".owned-card")).toHaveCount(1);
  await expect(page.locator(".owned-card img")).toHaveCount(0);
  await expect(page.locator(".owned-card")).toContainText("weapon slot: 2");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.locator("#charm-name").fill("Changed");
  await expect(page.locator(".owned-card")).toHaveCount(1);
  await page.getByRole("button", { name: "Cancel edit", exact: true }).click();
  await expect(page.locator(".owned-card")).toContainText("<img");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.locator("#charm-name").fill("Saved change");
  await page.locator("#add-charm").click();
  await expect(page.locator(".owned-card")).toHaveCount(1);
  await expect(page.locator(".owned-card")).toContainText("Saved change");
  await page
    .getByRole("button", { name: "Restore previous inventory", exact: true })
    .click();
  await expect(page.locator(".owned-card")).toContainText("<img");
});

test("exact build sharing restores the chosen equipment and mobile layout stays within the screen", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.setViewportSize({ width: 390, height: 844 });
  await ready(page);
  await search(page);
  const card = page.locator("#result-detail");
  await expect(card).toContainText("Required skills met");
  const equipment = await card.locator("table").innerText();
  await card.getByRole("button", { name: "Compare", exact: true }).click();
  await expect(page.locator("#comparison")).toContainText("Equipment defense");
  await card
    .getByRole("button", { name: "Share this build", exact: true })
    .click();
  const url = await page.evaluate(() => navigator.clipboard.readText());
  expect(url).toContain("#");
  const other = await context.newPage();
  await other.goto(url);
  await expect(other.locator("#result-detail table")).toBeVisible();
  expect(
    await other.locator("#result-detail table").innerText(),
  ).toBe(equipment);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});

test("one owned talisman is equipped and worker counts preserve the best result", async ({
  page,
  context,
}) => {
  await ready(page);
  const builder = await context.newPage();
  await builder.goto("./charm-builder/");
  await expect(builder.locator(".skill-select option").first()).toBeAttached();
  await builder.locator("#charm-name").fill("My Constitution talisman");
  await builder.locator(".skill-select").selectOption("1");
  await builder.locator("#add-charm").click();
  await expect(builder.locator(".owned-card")).toHaveCount(1);
  await page
    .getByRole("combobox", { name: "Build mode", exact: true })
    .selectOption("owned");
  await page.getByText("Decoration types and quantities", { exact: true }).click();
  await page
    .getByRole("button", { name: "Clear selection", exact: true })
    .click();
  await page.getByText("Search options", { exact: true }).click();
  await page.getByLabel("Maximum search workers", { exact: true }).fill("1");
  await search(page);
  const first = await page
    .locator("#result-detail table")
    .innerText();
  expect(first).toContain("My Constitution talisman");
  expect(first).not.toContain("Rush Charm");
  await page.getByLabel("Maximum search workers", { exact: true }).fill("4");
  await search(page);
  expect(
    await page.locator("#result-detail table").innerText(),
  ).toBe(first);
});

test("worker failures are reported distinctly and the search can be stopped", async ({
  page,
  context,
}) => {
  await ready(page);
  await context.route("**/assets/optimizerWorker-*.js", (route) =>
    route.fulfill({
      body: "throw new Error('Browser worker failure')",
      contentType: "application/javascript",
    }),
  );
  await search(page);
  await expect(page.locator("#run-status")).toContainText(
    "Browser worker failure",
  );
  await context.unroute("**/assets/optimizerWorker-*.js");
  await context.route("**/assets/optimizerWorker-*.js", (route) =>
    route.fulfill({
      body: "self.onmessage = () => {};",
      contentType: "application/javascript",
    }),
  );
  await page.getByRole("button", { name: "Find builds", exact: true }).click();
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await expect(page.locator("#run-status")).toContainText(/cancelled/i);
  await expect(
    page.getByRole("button", { name: "Find builds", exact: true }),
  ).toBeEnabled();
});

test("restored weapon rolls stay cleared across equipment rerenders and reload", async ({ page }) => {
  await page.addInitScript(() => {
    const key = "mh-wilds-optimizer:settings:v3";
    if (!localStorage.getItem(key))
      localStorage.setItem(key, JSON.stringify({ ws: "100", wg: "901", ds: "1:1" }));
  });
  await page.goto("./");
  await expect(page.locator("#weapon-set")).toHaveValue("100");
  await expect(page.locator("#weapon-group")).toHaveValue("901");
  await page.getByText("My weapon and Gogma bonuses", { exact: true }).click();
  await page.locator("#weapon-set").selectOption("");
  await page.locator("#weapon-group").selectOption("");
  await page.getByText("Equipment limits and upgrades", { exact: true }).click();
  await page.getByText("Enter an upgraded or transcended piece", { exact: true }).click();
  await page.locator("#override-clear").click();
  await expect(page.locator("#weapon-set")).toHaveValue("");
  await expect(page.locator("#weapon-group")).toHaveValue("");
  await search(page);
  await expect(page.locator("#result-detail")).not.toContainText("group roll #");
  await page.reload();
  await expect(page.locator("#weapon-set option")).toHaveCount(2);
  await expect(page.locator("#weapon-set")).toHaveValue("");
  await expect(page.locator("#weapon-group")).toHaveValue("");
});

test("saved criteria, staged gear edits and current equipment remain independent", async ({ page }) => {
  await ready(page);
  await search(page);
  await page.getByText("Save a copy", { exact: true }).click();
  await page.getByLabel("Build name").fill("Original targets");
  await page.getByLabel("Notes", { exact: true }).fill("Keep these targets");
  await page.getByRole("button", { name: "Save build", exact: true }).click();
  await page.locator("#reset-targets").click();
  await page.getByRole("searchbox", { name: "Search skills" }).fill("Fire Resistance");
  await page.getByRole("searchbox", { name: "Search skills" }).press("Enter");
  await page.getByRole("link", { name: "Saved builds", exact: true }).click();
  await page.locator("#saved-builds button[data-open-saved]").click();
  await expect(page.locator("#result-detail")).toContainText("Constitution: 1/1 met");
  await expect(page.locator("#result-detail")).toContainText("Keep these targets");
  await expect(page.locator("#desired-list")).toContainText("Fire Resistance");
  const gear = page.locator("#result-detail button[data-lock-result]");
  await gear.nth(0).click();
  await gear.nth(1).click();
  await page.getByRole("button", { name: "Apply 2 gear edits" }).click();
  await expect(page.locator("#equipment-summary")).toContainText("2 locks");
  await expect(page.locator("#results")).toContainText("Showing previous search results");
  await page.getByText("Equipment limits and upgrades", { exact: true }).click();
  await page.locator("#undo-gear").click();
  await expect(page.locator("#equipment-summary")).toContainText("0 locks");
  await page.getByRole("button", { name: "Use as current build" }).click();
  await expect(page.locator("#current-summary")).toContainText("Original targets");
  await page.getByText("Changes from recorded current equipment", { exact: true }).click();
  await expect(page.locator("#result-detail")).toContainText("Skill changes");
  await expect(page.locator("#result-detail")).toContainText("No skill changes");

});

test("weighted preferred levels survive reload and bounded additional jewels can be applied and undone", async ({ page }) => {
  await ready(page);
  await page.getByRole("searchbox", { name: "Search skills" }).fill("Fire Resistance");
  await page.getByRole("searchbox", { name: "Search skills" }).press("Enter");
  await page.locator('[data-optional="5"]').check();
  await page.locator('[data-weight="5"]').fill("8");
  await page.locator('[data-weight="5"]').press("Tab");
  await page.locator('[data-breakpoints="5"]').fill("3");
  await page.locator('[data-breakpoints="5"]').press("Tab");
  await page.reload();
  await expect(page.locator('[data-weight="5"]')).toHaveValue("8");
  await expect(page.locator('[data-breakpoints="5"]')).toHaveValue("3");
  await search(page);
  await expect(page.locator("#result-detail")).toContainText("24/24");
  await page.getByText("Find additional skills", { exact: true }).click();
  await page.getByRole("button", { name: "Apply to build", exact: true }).first().click();
  await expect(page.locator("#results")).toContainText("Edited jewel loadout");
  await page.getByRole("button", { name: "Undo jewel additions", exact: true }).click();
  await expect(page.locator("#results")).not.toContainText("Edited jewel loadout");
});

test("responsive workspace has three desktop regions, two tablet regions and no mobile overflow", async ({ page }, info) => {
  await ready(page);
  await search(page);
  for (const [width, height, columns] of [[1920, 1080, 3], [3440, 1440, 3], [1024, 900, 2], [390, 844, 1], [320, 740, 1]]) {
    await page.setViewportSize({ width, height });
    if (process.env.AUDIT_SCREENSHOTS) await page.screenshot({ path: info.outputPath(`workspace-${width}.png`), fullPage: true });
    const layout = await page.evaluate(() => ({
      columns: getComputedStyle(document.querySelector(".workspace")!).gridTemplateColumns.split(" ").length,
      width: document.querySelector(".workspace")!.getBoundingClientRect().width,
      overflow: document.documentElement.scrollWidth > innerWidth,
      action: document.querySelector("#optimize")!.getBoundingClientRect().bottom <= innerHeight,
    }));
    expect(layout.columns).toBe(columns);
    expect(layout.width).toBeGreaterThan(width * .8);
    expect(layout.overflow).toBe(false);
    expect(layout.action).toBe(true);
    if (width !== 320)
      await page.screenshot({ path: info.outputPath(`workspace-${width}.png`) });
  }
});

test("first-run equipment fallback works with MHDB unavailable", async ({ page, context }) => {
  await context.unroute("https://wilds.mhdb.io/**");
  await context.route("https://wilds.mhdb.io/**", (route) => route.abort());
  await page.goto("./");
  await expect(page.locator("#data-status")).toContainText("Bundled English snapshot");
  await expect(page.locator("#coverage")).toContainText("714 pieces");
  await page.locator("#example").click();
  await search(page);
  await expect(page.locator(".result-card").first()).toContainText("Required skills met");
});

test("cancellation retains provisional results and a fresh run replaces them", async ({ page, context }) => {
  await context.route("**/assets/optimizerWorker-*.js", async (route) => {
    const response = await route.fetch();
    const source = await response.text();
    await route.fulfill({ response, body:
      'const send = self.postMessage.bind(self); self.postMessage = (message) => message.type === "done" ? setTimeout(() => send(message), 2500) : send(message);\n' +
      source });
  });
  await ready(page);
  await page.locator("#optimize").click();
  await expect(page.locator(".result-card").first()).toBeVisible();
  await expect(page.locator("#results")).toContainText("Provisional");
  await expect(page.locator("#search-elapsed")).toHaveText(/Elapsed [1-9]/);
  await page.locator("#stop").click();
  await expect(page.locator("#search-elapsed")).toBeHidden();
  await expect(page.locator("#run-status")).toContainText(/cancelled/i);
  await expect(page.locator("#result-detail")).toContainText("Provisional build");
  await expect(page.locator("#progress")).toBeHidden();
  await context.unroute("**/assets/optimizerWorker-*.js");
  await search(page);
  await expect(page.locator("#result-detail")).not.toContainText("Provisional build");
});

test("owned talisman evaluation ranks feasible rolls and preserves unsupported entries", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("mh-wilds-optimizer:owned-charms:v1", JSON.stringify([
      { id: "eligible-1", name: "First roll", skills: { 1: 1 }, slots: [1, 0, 0] },
      { id: "eligible-2", name: "Second roll", skills: { 2: 1 }, slots: [2, 0, 0] },
      { id: "unknown", name: "Unknown roll", skills: { 19555: 1 }, slots: [3, 0, 0] },
    ]));
  });
  await ready(page);
  await page.locator("#mode").selectOption("owned");
  await page.locator("#evaluate-talismans").click();
  await expect(page.locator("#run-status")).toContainText("One representative per feasible supported talisman.");
  await expect(page.locator("#results")).toContainText("First roll");
  await expect(page.locator("#results")).toContainText("Second roll");
  await expect(page.locator("#results")).not.toContainText("Unknown roll");
  const baseline = page.locator("#talisman-baseline");
  const option = await baseline.locator("option").filter({ hasText: "Second roll" }).getAttribute("value");
  await baseline.selectOption(option!);
  await page.locator("#results button[data-select-build]").filter({ hasText: "First roll" }).click();
  await expect(page.locator("#result-detail")).toContainText("Compared with Second roll");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("mh-wilds-optimizer:owned-charms:v1")!).length)).toBe(3);
});

test("no-match diagnostics test explicit trials without changing the original constraints", async ({ page }) => {
  await ready(page);
  await page.getByLabel("Use only quantities I own").check();
  await search(page);
  await expect(page.locator("#diagnostics")).toContainText("no provider");
  await page.getByRole("button", { name: "Test small changes" }).click();
  const trial = page.getByRole("button", { name: /Apply: Allow 1 missing/ });
  await expect(trial).toBeVisible();
  await expect(page.locator("#missing")).toHaveValue("0");
  await trial.click();
  await expect(page.locator("#missing")).toHaveValue("1");
  await page.getByRole("button", { name: "Undo diagnostic change" }).click();
  await expect(page.locator("#missing")).toHaveValue("0");
});

test("progressive updates preserve keyboard focus and expanded detail sections", async ({ page, context }) => {
  await context.route("**/assets/optimizerWorker-*.js", async (route) => {
    const response = await route.fetch();
    const source = await response.text();
    const wrapper = `const send = self.postMessage.bind(self);
      self.postMessage = (message) => {
        if (message.type === "progress" && message.results?.length > 1) {
          send({...message, results: message.results.slice(0, 1)});
          setTimeout(() => send(message), 500);
        } else if (message.type === "done") setTimeout(() => send(message), 1100);
        else send(message);
      };\n`;
    await route.fulfill({ response, body: wrapper + source });
  });
  await ready(page);
  await page.getByText("Search options", { exact: true }).click();
  await page.getByLabel("Maximum search workers", { exact: true }).fill("1");
  await page.locator("#optimize").click();
  const first = page.locator(".result-select").first();
  await expect(first).toBeVisible();
  await page.getByText("Skills, defense and resistances", { exact: true }).click();
  await first.focus();
  await expect(page.locator(".result-select")).toHaveCount(2);
  await expect(first).toBeFocused();
  await expect(page.locator("#result-detail details").filter({ has: page.getByText("Skills, defense and resistances", { exact: true }) }).first()).toHaveAttribute("open", "");
  await expect(page.locator("#run-status")).toContainText(/builds found/i);
});

test("jewel edits can be undone after selecting another result", async ({ page }) => {
  await ready(page);
  await search(page);
  const cards = page.locator(".result-select");
  await expect(cards).toHaveCount(2);
  await page.getByText("Find additional skills", { exact: true }).click();
  await page.getByRole("button", { name: "Apply to build", exact: true }).first().click();
  await cards.nth(1).click();
  await cards.first().click();
  await page.getByRole("button", { name: "Undo jewel additions", exact: true }).click();
  await expect(page.locator("#results")).not.toContainText("Edited jewel loadout");
});

test("additional skills can become explicit required targets", async ({ page }) => {
  await ready(page);
  await search(page);
  await page.getByText("Find additional skills", { exact: true }).click();
  const require = page.locator("#result-detail").getByRole("button", { name: /^Require / }).first();
  await expect(require).toBeVisible();
  await require.click();
  await expect(page.locator("#run-status")).toContainText("Required target updated");
  await search(page);
  await expect(page.locator("#result-detail")).toContainText("Required skills met");
});

test("saving drafts survive result updates for the same selected build", async ({ page }) => {
  await ready(page);
  await search(page);
  await page.getByText("Save a copy", { exact: true }).click();
  await page.locator("#save-name").fill("My draft");
  await page.locator("#save-notes").fill("Keep these notes");
  await page.getByRole("button", { name: "Compare", exact: true }).click();
  await expect(page.locator("#save-name")).toHaveValue("My draft");
  await expect(page.locator("#save-notes")).toHaveValue("Keep these notes");
  await expect(page.locator("#save-notes")).toBeVisible();
});

test("recorded crafting inventory constrains the entire armor set", async ({ page }) => {
  await ready(page);
  await page.getByText("Current equipment and owned armor", { exact: true }).click();
  await page.getByText("Crafting materials and zenny", { exact: true }).click();
  await page.locator("#material-search").fill("Test Ore");
  await page.locator('[data-material="999"]').fill("10");
  await page.locator("#current-zenny").fill("500");
  await page.getByRole("button", { name: "Record material inventory" }).click();
  await page.getByText("Equipment limits and upgrades", { exact: true }).click();
  await page.locator("#armor-availability").selectOption("craftable");
  await search(page);
  await page.getByText("Armor crafting requirements", { exact: true }).click();
  await expect(page.locator("#result-detail")).toContainText("Test Ore × 10");
  await page.reload();
  await expect(page.locator("#armor-availability")).toHaveValue("craftable");
  await page.getByText("Current equipment and owned armor", { exact: true }).click();
  await page.getByText("Crafting materials and zenny", { exact: true }).click();
  await expect(page.locator("#current-zenny")).toHaveValue("500");
});

test("reviewed upgrade imports enforce version and hunter rank", async ({ page }) => {
  await ready(page);
  await page.getByText("Equipment limits and upgrades", { exact: true }).click();
  await page.getByText("Reviewed upgrade tables", { exact: true }).click();
  const table = { schema: 1, datasetVersion: "browser-fixture",
    source: { title: "Test source", url: "https://example.org/table", revision: "1", released: true },
    variants: [{ armorId: sampleRawPayload.armor[0].id, stage: 1, state: "transcended",
      minHunterRank: 100, defense: 999, slots: [3] }] };
  await page.locator("#upgrade-table-file").setInputFiles({ name: "upgrades.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ ...table, datasetVersion: "wrong" })) });
  await expect(page.locator("#upgrade-table-status")).toContainText("Invalid");
  await page.locator("#upgrade-table-file").setInputFiles({ name: "upgrades.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(table)) });
  await expect(page.locator("#upgrade-table-status")).toContainText("Test source");
  await page.locator("#upgrade").selectOption("verified");
  await page.locator("#hr").fill("99");
  await search(page);
  await expect(page.locator("#result-detail")).not.toContainText("transcended stage");
  await page.locator("#hr").fill("100");
  await search(page);
  await expect(page.locator("#result-detail")).toContainText("transcended stage 1");
});

test("verified rarity relaxation applies and undoes explicitly", async ({ page }) => {
  await ready(page);
  await page.getByText("Equipment limits and upgrades", { exact: true }).click();
  await page.locator("#rarity").fill("4");
  await search(page);
  await page.getByRole("button", { name: "Test small changes" }).click();
  await page.getByRole("button", { name: "Apply: Allow rarity 5 armor" }).click();
  await expect(page.locator("#rarity")).toHaveValue("5");
  await page.getByRole("button", { name: "Undo diagnostic change" }).click();
  await expect(page.locator("#rarity")).toHaveValue("4");
});

test("reviewed quests, talismans and presets use imported data", async ({ page }) => {
  await ready(page);
  await page.getByText("Game data and update coverage", { exact: true }).click();
  await page.getByText("Reviewed mechanics tables", { exact: true }).click();
  const table = { schema: 1, datasetVersion: "browser-fixture",
    source: { title: "Test mechanics", url: "https://example.org/data", revision: "1", released: true },
    quests: [{ id: "q1", name: "Test Quest", status: "permanent", minHunterRank: 1,
      armorIds: sampleRawPayload.armor.map((p) => p.id) }],
    weaponRolls: [{ weaponType: "Great Sword", pairs: [{ setId: 100, groupId: 901 }] }],
    talismans: [{ id: 1, name: "Test Charm", rarity: 8, skills: { 1: 1 }, slots: [1] }],
    presets: [{ weaponType: "Great Sword", style: "comfort", targets: [{ skillId: 1, level: 1 }] }],
  };
  await page.locator("#mechanics-file").setInputFiles({ name: "mechanics.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(table)) });
  await expect(page.locator("#mechanics-status")).toContainText("Test mechanics");
  await page.getByText("Current equipment and owned armor", { exact: true }).click();
  await page.getByText("Recorded quest unlocks", { exact: true }).click();
  await page.locator("#quest-search").fill("Test Quest");
  await page.locator('[data-quest="q1"]').check();
  await page.getByText("Equipment limits and upgrades", { exact: true }).click();
  await page.locator("#armor-availability").selectOption("unlocked");
  await page.locator("#mode").selectOption("reviewed");
  await search(page);
  await expect(page.locator("#result-detail")).toContainText("Reviewed roll: Test Charm");
  await expect(page.locator("#result-detail")).toContainText("recorded unlocked");
  await page.getByText("Armor crafting requirements", { exact: true }).click();
  await expect(page.locator("#result-detail")).toContainText("Next acquisition steps");
  await page.getByText("My weapon and Gogma bonuses", { exact: true }).click();
  await page.locator("#weapon-type").selectOption("Great Sword");
  await page.getByText("Weapon-specific presets", { exact: true }).click();
  await page.locator("#preset-style").selectOption("comfort");
  await page.locator("#load-weapon-preset").click();
  await expect(page.locator("#preset-help")).toContainText("User-reviewed weapon preset");
});

test("storage failures preserve saved builds and report the failure", async ({ page }) => {
  await page.addInitScript(() => {
    const key = "mh-wilds-optimizer:saved-builds:v1";
    localStorage.setItem(key, "[]");
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (name === key) throw new DOMException("Storage full", "QuotaExceededError");
      return original.call(this, name, value);
    };
  });
  await ready(page);
  await search(page);
  await page.getByText("Save a copy", { exact: true }).click();
  await page.getByRole("button", { name: "Save build", exact: true }).click();
  await expect(page.locator("#run-status")).toContainText("Could not save");
  expect(await page.evaluate(() => localStorage.getItem("mh-wilds-optimizer:saved-builds:v1"))).toBe("[]");
});

test("themes retain readable controls and narrow zoom-equivalent layouts", async ({ page }) => {
  await ready(page);
  const contrast = () => page.locator("#optimize").evaluate((element) => {
    const style = getComputedStyle(element);
    const rgb = (color: string) => (color.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
    const luminance = (color: number[]) => color.map((v) => {
      const x = v / 255;
      return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    }).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
    const a = luminance(rgb(style.color)), b = luminance(rgb(style.backgroundColor));
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  });
  expect(await contrast()).toBeGreaterThanOrEqual(4.5);
  await page.getByRole("button", { name: "Change theme" }).click();
  expect(await contrast()).toBeGreaterThanOrEqual(4.5);
  for (const width of [640, 320]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expect(page.locator("#optimize")).toBeVisible();
  }
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
});

test("large owned talisman evaluation can be stopped without changing inventory", async ({ page, context }) => {
  await page.addInitScript(() => {
    const inventory = Array.from({ length: 500 }, (_, i) => ({
      id: "roll-" + i, name: "Roll " + i, skills: { 1: 1 }, slots: [1, 0, 0],
    }));
    localStorage.setItem("mh-wilds-optimizer:owned-charms:v1", JSON.stringify(inventory));
  });
  await context.route("**/assets/optimizerWorker-*.js", async (route) => {
    const response = await route.fetch();
    const source = await response.text();
    await route.fulfill({ response, body:
      'const send = self.postMessage.bind(self); self.postMessage = (m) => m.type === "done" ? setTimeout(() => send(m), 1800) : send(m);\n' + source });
  });
  await ready(page);
  await page.locator("#mode").selectOption("owned");
  await page.locator("#evaluate-talismans").click();
  await expect(page.locator(".result-card").first()).toBeVisible();
  await page.locator("#stop").click();
  await expect(page.locator("#run-status")).toContainText(/cancelled/i);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("mh-wilds-optimizer:owned-charms:v1")!).length)).toBe(500);
});

test("long searches scale workers up to the selected maximum", async ({ page, context }) => {
  await page.addInitScript(() => {
    const NativeWorker = Worker;
    const state = window as unknown as { workerStarts: number };
    state.workerStarts = 0;
    window.Worker = class extends NativeWorker {
      constructor(...args: ConstructorParameters<typeof Worker>) {
        super(...args);
        state.workerStarts++;
      }
    };
  });
  await context.route("**/assets/optimizerWorker-*.js", async (route) => {
    const response = await route.fetch();
    const source = await response.text();
    await route.fulfill({ response, body:
      'const send = self.postMessage.bind(self); self.postMessage = (m) => m.type === "done" ? setTimeout(() => send(m), 350) : send(m);\n' + source });
  });
  await ready(page);
  await page.getByText("Search options", { exact: true }).click();
  await page.getByLabel("Maximum search workers", { exact: true }).fill("4");
  await search(page);
  expect(await page.evaluate(() => (window as unknown as { workerStarts: number }).workerStarts)).toBeGreaterThan(1);
});

test("diagnostics verify actual weapon slots before applying and undoing", async ({ page, context }) => {
  await context.route("https://wilds.mhdb.io/en/skills*", (route) =>
    route.fulfill({ json: sampleRawPayload.skills.map((s) => s.id === 1 ? { ...s, kind: "weapon" } : s) }));
  await context.route("https://wilds.mhdb.io/en/decorations*", (route) =>
    route.fulfill({ json: [{ id: 999, name: "Test weapon jewel", slot: 1, kind: "weapon",
      skills: [{ skill: { id: 1 }, level: 1 }] }] }));
  await ready(page);
  await search(page);
  await page.getByText("Test actual weapon settings", { exact: true }).click();
  await page.getByLabel("Actual weapon slots").fill("1");
  await page.getByRole("button", { name: "Verify actual settings" }).click();
  await page.getByRole("button", { name: "Apply verified weapon settings" }).click();
  await expect(page.locator("#weapon-slots")).toHaveValue("1");
  await page.getByRole("button", { name: "Undo diagnostic change" }).click();
  await expect(page.locator("#weapon-slots")).toHaveValue("");
});

test("long localized skill names retain stable selection at narrow widths", async ({ page, context }) => {
  const localizedName = "耐性強化と連続攻撃時の特殊効果を増幅する長いスキル名称";
  await context.route("https://wilds.mhdb.io/ja/skills*", (route) =>
    route.fulfill({ json: sampleRawPayload.skills.map((s) => s.id === 1 ? { ...s, name: localizedName } : s) }));
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("./");
  await expect(page.locator("#data-status")).toContainText("browser-fixture");
  await page.getByText("Game data and update coverage", { exact: true }).click();
  await page.locator("#locale").selectOption("ja");
  await expect(page.locator("#coverage")).toContainText("ja equipment text");
  const searchBox = page.getByRole("searchbox", { name: "Search skills", exact: true });
  await searchBox.fill(localizedName);
  await page.locator('#skill-options button[data-add-skill="1"]').click();
  await expect(page.locator("#desired-list")).toContainText(localizedName);
  await search(page);
  await expect(page.locator(".result-card").first()).toBeVisible();
  await page.locator('#desired-list button[data-remove-skill="1"]').click();
  await expect(searchBox).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
});
