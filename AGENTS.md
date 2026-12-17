# MH Wilds Optimizer

- Stack: Vite, TypeScript, vanilla UI and dedicated Web Workers. Node 20.19+.
- Install with `npm ci`, develop with `npm run dev`, build with `npm run build`, preview with `npm run preview`.
- Test with `npm test` and `npm run test:browser` after installing Chromium with `npx playwright install chromium`. TypeScript checks run during build. No separate lint command.
- Benchmarks and data checks are documented in `reports/README.md`.
- Keep solver calculations independent of DOM code, search lifecycle in `searchCoordinator.ts`, and inventory rules in the shared public module.
- Preserve unknown inventory entries and legacy storage. Keep armor and weapon slots typed and enforce quantities. Equip at most one talisman.
- Never invent game mechanics, legal rolls, upgrade tables or patch coverage.
- Definition of done: relevant regression tests, build and benchmarks pass; document remaining verification and data limits in `IMPLEMENTATION_STATUS.md` and update the changelog.
