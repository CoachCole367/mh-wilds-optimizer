# MH Wilds Skill-First Gear Optimizer

A private, browser-based gear planner with a responsive search workspace. Built with Vite, TypeScript, vanilla UI and dedicated Web Workers. No account or backend is required.

[Live site](https://mh-wilds-optimizer.pages.dev/) · [Critical acceptance audit](ACCEPTANCE_AUDIT.md) · [Implementation history](IMPLEMENTATION_STATUS.md) · [Benchmarks and coverage](reports/README.md) · [Changes](CHANGELOG.md)

## Run locally

Node 20.19+ is required. CI uses Node 22.

    npm ci
    npm run dev
    npm test
    npm run build
    npx playwright install chromium
    npm run test:browser

The browser suite tests the production build at the domain root and repository subpath with deterministic MHDB responses. There is no separate lint script. Build includes TypeScript checks.

## Find and inspect builds

1. Choose a weapon or enter custom slots, innate skills and actual set/group rolls. Clear a roll to remove its contribution.
2. Search for skills or bonuses. Set required levels for hard constraints and preferred levels for ranking. Adjust priority or enter marginal breakpoint utility for preferred levels.
3. Choose craftable, owned, hypothetical or no talisman. Expand equipment restrictions and decoration controls to set locks, exclusions and owned quantities.
4. Find builds. Results remain provisional until the search finishes. Stop retains the best discovered results with their original search context.
5. Select a result for exact jewel placements, skills, bonuses, equipment totals and scoring. Pin builds to compare. Stage multiple locks or exclusions before applying them.
6. Save or share the selected snapshot, or export its checklist. Use a build as current equipment to search for replacements. The replacement objective counts changed armor and talisman plus additional jewel copies, allowing compatible jewels to move. A total replacement limit requires a complete recorded loadout. Expand the result’s current-equipment comparison for skill and item changes and recorded jewel shortfalls. Weapon identity and unknown acquisition costs are excluded. Reviewed quest associations provide prioritized next acquisition steps when available. The additional skill finder checks remaining typed slots and quantities within its stated budget.

Use the talisman library to edit or import owned rolls. The evaluator searches against the current targets and equipment restrictions. Unknown skill IDs remain in inventory and are excluded from searches that cannot interpret them. Edit and save presets as starting points for your weapon. When a search finds no match, inspect the diagnosis and explicitly test suggested changes.

## Ranking

Required feasibility comes first. Near misses require explicit selection and report missing levels. Preferred utility is the sum of priority times the marginal utilities through the achieved level, capped at the target and verified skill cap. With no breakpoints, each level has utility one. Excess levels provide no extra benefit.

The selected objective then compares defense, typed slots, resistance, ownership or replacements, followed by deterministic tie breakers. Slot ranking counts individually compatible in-stock jewel types and remaining supported targets before comparing typed socket histograms. It does not claim all options fit simultaneously. Diverse and talisman discovery retain representatives by category and can reach a search budget. Dominance pruning can remove equivalent or inferior equipment variants. Results describe the retained candidate universe and do not guarantee every possible gear variant.

Defense and resistance are equipment sums. Food and conditional effects are excluded. Preset scores are preference utilities and do not measure DPS.

## Storage and data

Builds, settings, inventory and cache live in browser storage. Export backups before changing devices or clearing browser data. Inventory imports support backup and restoration. Exact links contain the selected talisman and build context and leave the recipient's inventory intact.

MHDB supplies equipment data. A versioned English snapshot supports offline fallback. The database revision and fetch time do not certify game-patch coverage. Complete authoritative acquisition, transcended variant and legal talisman/Gogma roll tables remain unverified. Import support is available for independently reviewed, version-matched data. Enter actual upgrade values and rolls from the game. Hypothetical rolls remain labeled. The 1.043 announcement needs a gameplay and equipment review. Unknown armor ranks are excluded unless a reviewed released quest or upgrade table attests the armor ID. Expansion compatibility awaits released data.

The bundled snapshot and benchmark fixture are derived from MHDB. Redistribution permission has not been independently established. Confirm it before public distribution. See the coverage report for hashes and provenance.

## Benchmarks and deployment

    npm run bench:optimizer
    npm run bench:live
    npm run bench:features
    npm run profile:solver
    npm run data:schema -- reports/raw-schema-diff.json
    npm run data:check -- benchmarks/mhdb-en-frozen.json

See [reports](reports/README.md) for before/after measurements, limitations and browser benchmark commands. Live commands require network access.

Deploy `dist` to static hosting. Cloudflare Pages uses `npm run build` and output directory `dist`. GitHub Pages uses the included Actions workflow and requires Pages source set to GitHub Actions. Relative paths support both hosting layouts. No deployment is performed by local validation.

### Crafting inventory

Open Current equipment and owned armor, then Crafting materials and zenny. Record the materials and currency, and select the crafting availability filter under Equipment limits and upgrades. The search checks the combined recipe costs for the whole armor set. Recipes come from the loaded MHDB snapshot and do not establish quest or event unlocks. Offline snapshots may lack recipes.

### Reviewed upgrade tables

Under Equipment limits and upgrades, download the empty template and supply a released, independently reviewed source. Each variant requires `armorId`, `stage` (1–99, unique per armor), `state` (upgraded or transcended), `minHunterRank`, `defense` and `slots`. The source requires title, HTTPS URL, revision and `released: true`. The dataset version must match exactly. Transcended stages require HR 100 or higher. Select User-reviewed upgrade variants to search eligible stages alongside base armor. Manual overrides take precedence. The application validates structure and rank guards; source accuracy remains the reviewer’s responsibility. Replacement counts track base items and do not charge for upgrading.

### Reviewed mechanics tables

Under Game data and update coverage, open Reviewed mechanics tables and download the empty template. Populate it from a released, independently reviewed source matching the loaded database version. Import validates IDs, skill caps, source metadata and structure. A previous table is backed up for restoration.

The template contains quests (ID, name, permanent/event/limited status, minimum hunter rank and armor IDs), weaponRolls (weapon type and allowed set/group pairs, with null for an absent roll), talismans (ID, name, rarity, skill levels and typed slot arrays), and presets (weapon type, style and target skills). Record quest unlocks under Current equipment and owned armor. Select the quest availability filter or reviewed talisman mode to use the data. Reviewed weapon presets take precedence over suggested templates. Source review remains the responsibility of the importer. No authoritative complete tables or roll probabilities are bundled.
