import { CandidateGroups, compareForMode, prepareSearchData, projectWorkerData } from "./optimizer";
import type {
  BuildResult,
  OptimizeWorkerMessage,
  OptimizeWorkerRequest,
  SearchWorkerTask,
  WorkerStats,
} from "./types";

export type SearchSummary = {
  results: BuildResult[];
  stats: WorkerStats[];
  durationMs: number;
  preparationMs: number;
};

type Pools = ReturnType<typeof prepareSearchData>;
const preparations = new WeakMap<Pools, { key: string; data: Pools }>();

function prepared(input: OptimizeWorkerRequest): Pools {
  const key = JSON.stringify([
    input.desiredSkills.map((s) => s.skillId).sort((a, b) => a - b),
    input.allowAlpha, input.allowGamma, input.armorConstraints, input.armorRank,
    input.maxRarity, input.armorUpgradeMode, input.discovery, input.currentArmor,
    input.ownedArmorIds, input.onlyOwnedArmor, input.availableArmorIds, input.releasedArmorIds, !!input.craftingBudget, input.maxReplacements,
  ]);
  const previous = preparations.get(input.data);
  if (previous?.key === key) return previous.data;
  const result = projectWorkerData(prepareSearchData(input));
  preparations.set(input.data, { key, data: result });
  return result;
}

export function startSearch(
  input: OptimizeWorkerRequest,
  requestedWorkers: number,
  progress: (visited: number, found: number, provisional: BuildResult[]) => void,
): { promise: Promise<SearchSummary>; cancel: () => void } {
  const started = performance.now();
  const request = { ...input, data: prepared(input), prepared: true };
  const preparationMs = performance.now() - started;
  const allowedHeads = new Set(input.allowedHeadIds);
  const heads = request.data.armorByKind.head.filter((p) => allowedHeads.has(p.id)).map((p) => p.id);
  const workerCount = Math.max(1, Math.min(Math.floor(requestedWorkers) || 1, 8, heads.length));
  const taskCount = Math.min(heads.length, workerCount === 1 ? 1 : workerCount * 2);
  const queue: number[][] = Array.from({ length: taskCount }, () => []);
  heads.forEach((head, index) => queue[index % taskCount].push(head));

  const compare = (a: BuildResult, b: BuildResult) => compareForMode(a, b, request.sortMode);
  const alternatives = new CandidateGroups(request, compare);
  const workers = new Map<Worker, { timer?: number; taskId?: number; progress?: WorkerStats; results?: BuildResult[]; candidates?: BuildResult[] }>();
  const stats: WorkerStats[] = [];
  let ranked: BuildResult[] = [];
  let nextTask = 0;
  let settled = false;
  let cancel = () => {};
  let lastReport = -Infinity;
  let reportedBuilds = false;
  let scaleTimer: number | undefined;

  function merge(existing: BuildResult[], additional: BuildResult[]): BuildResult[] {
    const unique = new Map([...existing, ...additional].map((build) => [build.tieKey, build]));
    return [...unique.values()].sort(compare).slice(0, request.maxResults);
  }

  function close(): void {
    window.clearTimeout(scaleTimer);
    for (const [worker, state] of workers) {
      window.clearTimeout(state.timer);
      worker.terminate();
    }
    workers.clear();
  }

  function report(force = false): void {
    const now = performance.now();
    if (!force && now - lastReport < 160) return;
    lastReport = now;
    const all = [...stats, ...[...workers.values()].flatMap((state) => state.progress ? [state.progress] : [])];
    const partial = [...workers.values()].flatMap((state) => state.results ?? []);
    const visible = merge(ranked, partial);
    // Partial partitions have no final group representatives yet.
    let results = visible;
    if (request.discovery === "talisman" || request.discovery === "diverse") {
      const provisionalGroups = new CandidateGroups(request, compare);
      alternatives.candidates().forEach((candidate) => provisionalGroups.consider(candidate));
      for (const state of workers.values()) state.candidates?.forEach((candidate) => provisionalGroups.consider(candidate));
      results = provisionalGroups.results(visible);
    }
    reportedBuilds ||= results.length > 0;
    progress(all.reduce((n, s) => n + s.branchesVisited, 0),
      all.reduce((n, s) => n + s.feasibleBuilds, 0), results);
  }

  const promise = new Promise<SearchSummary>((resolve, reject) => {
    const result = () => ({
      results: request.discovery === "talisman" || request.discovery === "diverse"
        ? alternatives.results(ranked) : ranked,
      stats, durationMs: performance.now() - started, preparationMs,
    });
    const succeed = () => {
      settled = true;
      close();
      resolve(result());
    };
    const fail = (message: string) => {
      if (settled) return;
      settled = true;
      close();
      reject(new Error(message));
    };
    cancel = () => {
      if (settled) return;
      report(true);
      fail("Search cancelled. Any builds shown are provisional.");
    };
    function assign(worker: Worker): void {
      const state = workers.get(worker)!;
      const taskId = nextTask;
      const allowedHeadIds = queue[taskId];
      if (!allowedHeadIds) {
        window.clearTimeout(state.timer);
        worker.terminate();
        workers.delete(worker);
        if (workers.size === 0) succeed();
        return;
      }
      nextTask++;
      state.taskId = taskId;
      armTimeout(state);
      const known = merge(ranked, [...workers.values()].flatMap((item) => item.results ?? []));
      const incumbent = (!request.discovery || request.discovery === "strict") && known.length === request.maxResults
        ? known.at(-1) : undefined;
      const task: SearchWorkerTask = { protocol: 1, type: "task", taskId, allowedHeadIds, incumbent };
      worker.postMessage(task);
    }
    function armTimeout(state: { timer?: number }): void {
      window.clearTimeout(state.timer);
      state.timer = window.setTimeout(() => fail("Search worker stopped responding. Retry with fewer workers."), 90_000);
    }

    if (!queue.length) {
      succeed();
      return;
    }
    function startWorker(index: number): void {
        const worker = new Worker(new URL("./optimizerWorker.ts", import.meta.url), { type: "module" });
        const state: NonNullable<ReturnType<typeof workers.get>> = {};
        workers.set(worker, state);
        worker.onerror = (event) => fail(event.message || "A search worker failed.");
        worker.onmessageerror = () => fail("Could not read the search worker response.");
        worker.onmessage = (event: MessageEvent<OptimizeWorkerMessage & { taskId: number }>) => {
          if (settled || state.taskId !== event.data.taskId) return;
          try {
            const message = event.data;
            if (message.type === "progress") {
              armTimeout(state);
              state.results = message.results;
              state.candidates = message.candidates;
              state.progress = { ...message, durationMs: message.elapsedMs };
              report(!reportedBuilds && !!message.results?.length);
              return;
            }
            if (message.error) {
              fail(message.error);
              return;
            }
            const candidates = message.candidates ?? message.results;
            ranked = merge(ranked, candidates);
            candidates.forEach((candidate) => alternatives.consider(candidate));
            stats.push(message.stats);
            state.results = undefined;
            state.candidates = undefined;
            state.progress = undefined;
            report();
            assign(worker);
          } catch (error) {
            fail(error instanceof Error ? error.message : String(error));
          }
        };
        const setup: SearchWorkerTask = { protocol: 1, type: "initialize", request, workerIndex: index };
        worker.postMessage(setup);
        assign(worker);
    }
    try {
      startWorker(0);
      // Short searches often finish before additional workers can repay startup and clone costs.
      if (workerCount > 1) scaleTimer = window.setTimeout(() => {
        if (settled || nextTask >= queue.length) return;
        try {
          for (let index = 1; index < workerCount && nextTask < queue.length; index++) startWorker(index);
        } catch (error) {
          fail(error instanceof Error ? error.message : String(error));
        }
      }, 180);
    } catch (error) {
      fail(error instanceof Error ? error.message : String(error));
    }
  });
  return { promise, cancel: () => cancel() };
}
