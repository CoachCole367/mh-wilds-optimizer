/// <reference lib="webworker" />

import { optimizeBuilds } from "./optimizer";
import type { OptimizeWorkerRequest, SearchWorkerTask } from "./types";

const worker = self as DedicatedWorkerGlobalScope;
let request: OptimizeWorkerRequest | undefined;
let workerIndex = 0;

worker.onmessage = (event: MessageEvent<SearchWorkerTask>) => {
  const task = event.data;
  if (task.protocol !== 1) throw Error("Unsupported worker protocol.");
  if (task.type === "initialize") {
    request = task.request;
    workerIndex = task.workerIndex;
    return;
  }
  const { taskId, allowedHeadIds, incumbent } = task;
  try {
    if (!request) throw Error("Search worker was not initialized.");
    const response = optimizeBuilds({ ...request, allowedHeadIds, incumbent }, workerIndex, (progress) => {
      worker.postMessage({ type: "progress", taskId, workerIndex, ...progress });
    });
    worker.postMessage({ type: "done", taskId, ...response });
  } catch (error) {
    worker.postMessage({
      type: "done", taskId, workerIndex,
      error: error instanceof Error ? error.message : "Worker failed.",
    });
  }
};

export {};
