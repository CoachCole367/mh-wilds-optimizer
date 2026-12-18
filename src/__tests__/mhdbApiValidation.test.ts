import { afterEach, describe, expect, it, vi } from "vitest";

import { loadOptimizerData } from "../mhdbApi";
import { sampleNormalizedData } from "./fixtures/samplePayload";

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json",
    },
  });
}

function mockInvalidPayloadFetch(
  version = "new-version",
): ReturnType<typeof vi.fn> {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith("/version")) {
      return jsonResponse({ version });
    }
    if (url.includes("/skills")) {
      return jsonResponse([
        { id: "invalid-skill-id", name: "bad", kind: "armor" },
      ]);
    }
    if (url.includes("/armor/sets")) {
      return jsonResponse([]);
    }
    if (url.includes("/armor")) {
      return jsonResponse([]);
    }
    if (url.includes("/decorations")) {
      return jsonResponse([]);
    }
    if (url.includes("/charms")) {
      return jsonResponse([]);
    }
    return jsonResponse([], 404);
  });
}

function createLocalStorageMock(initial: Record<string, string> = {}): Storage {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return [...store.keys()][index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("mhdbApi payload validation handling", () => {
  it("throws a clear format-changed error when payload validation fails without cache", async () => {
    vi.stubGlobal("fetch", mockInvalidPayloadFetch());
    await expect(loadOptimizerData("en", true)).rejects.toThrow(
      "Data format changed upstream",
    );
  });

  it("falls back to cache when payload validation fails and cache exists", async () => {
    const cacheKey = "mh-wilds-optimizer:v3:locale:en";
    const cachedEnvelope = {
      schemaVersion: 3,
      locale: "en",
      version: "old-version",
      fetchedAt: Date.now(),
      data: { ...sampleNormalizedData, version: "old-version" },
    };
    vi.stubGlobal(
      "localStorage",
      createLocalStorageMock({
        [cacheKey]: JSON.stringify(cachedEnvelope),
      }),
    );
    vi.stubGlobal("fetch", mockInvalidPayloadFetch("remote-version"));

    const result = await loadOptimizerData("en", false);
    expect(result.source).toBe("cache-fallback");
    expect(result.data.locale).toBe("en");
  });
});

it("rejects inconsistent normalized indexes and missing bonus provenance", async () => {
  const { isNormalizedCache } = await import("../mhdbApi");
  expect(isNormalizedCache(sampleNormalizedData)).toBe(true);
  const indexMismatch = structuredClone(sampleNormalizedData);
  indexMismatch.skillsById[1] = { ...indexMismatch.skillsById[1], name: "Different" };
  expect(isNormalizedCache(indexMismatch)).toBe(false);
  const missingBonus = structuredClone(sampleNormalizedData);
  missingBonus.armorSetsById[100].bonusId = undefined as never;
  expect(isNormalizedCache(missingBonus)).toBe(false);
});

it("retains only complete database-listed crafting recipes", async () => {
  const { normalizeWildsPayload } = await import("../normalize");
  const { sampleRawPayload } = await import("./fixtures/samplePayload");
  const raw = structuredClone(sampleRawPayload);
  raw.armor[0].crafting = { zennyCost: 100, materials: [{ item: { id: 42, name: "Ore" }, quantity: 2 }] };
  raw.armor[1].crafting = { zennyCost: 100, materials: [{ item: { id: 42, name: "Ore" }, quantity: -1 }] };
  const data = normalizeWildsPayload(raw, { locale: "en", version: "test", fetchedAt: 1 });
  expect(data.armorById[raw.armor[0].id].crafting).toEqual({ zenny: 100, materials: [{ id: 42, name: "Ore", quantity: 2 }] });
  expect(data.armorById[raw.armor[1].id].crafting).toBeUndefined();
});
