import {
  clearCacheEnvelope,
  readCacheEnvelope,
  type CacheEnvelope,
  writeCacheEnvelope,
} from "./cacheStore";
import { normalizeWildsPayload, type RawWildsPayload } from "./normalize";
import type { LoadDataResult, NormalizedData } from "./types";
import {
  isPayloadValidationError,
  validateRawWildsPayload,
} from "./validatePayload";

const API_BASE_URL = "https://wilds.mhdb.io";
const MAX_JSON_SIZE = 5_000_000;
const CACHE_VERSION = "v3";
const CACHE_KEY_PREFIX = `mh-wilds-optimizer:${CACHE_VERSION}:locale`;

type Projection = Record<string, true>;

type VersionResponse = {
  version: string;
};

const SKILLS_PROJECTION: Projection = {
  id: true,
  name: true,
  description: true,
  kind: true,
  "ranks.level": true,
  "ranks.description": true,
};

const ARMOR_PROJECTION: Projection = {
  id: true,
  name: true,
  kind: true,
  rarity: true,
  rank: true,
  "defense.base": true,
  "defense.max": true,
  "resistances.fire": true,
  "resistances.water": true,
  "resistances.ice": true,
  "resistances.thunder": true,
  "resistances.dragon": true,
  slots: true,
  "skills.skill.id": true,
  "skills.skill.kind": true,
  "skills.setPiecesRequired": true,
  "skills.level": true,
  "armorSet.id": true,
  "armorSet.name": true,
  "crafting.zennyCost": true,
  "crafting.materials.item.id": true,
  "crafting.materials.item.name": true,
  "crafting.materials.quantity": true,
};

const ARMOR_SETS_PROJECTION: Projection = {
  id: true,
  name: true,
  "bonus.id": true,
  "bonus.ranks.pieces": true,
  "bonus.ranks.skill.skill.id": true,
  "bonus.ranks.skill.level": true,
  "groupBonus.id": true,
  "groupBonus.ranks.pieces": true,
  "groupBonus.ranks.skill.skill.id": true,
  "groupBonus.ranks.skill.level": true,
};

const DECORATIONS_PROJECTION: Projection = {
  id: true,
  name: true,
  kind: true,
  slot: true,
  "skills.skill.id": true,
  "skills.level": true,
};

const CHARMS_PROJECTION: Projection = {
  id: true,
  "ranks.id": true,
  "ranks.name": true,
  "ranks.level": true,
  "ranks.rarity": true,
  "ranks.slots": true,
  "ranks.skills.skill.id": true,
  "ranks.skills.level": true,
};

function cacheKey(locale: string): string {
  return `${CACHE_KEY_PREFIX}:${locale}`;
}

function canUseLocalStorage(): boolean {
  try {
    return typeof localStorage !== "undefined";
  } catch {
    return false;
  }
}

function serializeProjection(projection: Projection): string {
  return encodeURIComponent(JSON.stringify(projection));
}

async function fetchJson<T>(url: string): Promise<T> {
  let reason: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(6000) });
      if (response.ok) {
        if (Number(response.headers.get("content-length")) > MAX_JSON_SIZE)
          throw new Error("Equipment data exceeds the size limit.");
        const reader = response.body?.getReader();
        if (!reader) throw new Error("Empty data response.");
        const decoder = new TextDecoder();
        let payload = "";
        let bytes = 0;
        for (;;) {
          const chunk = await reader.read();
          if (chunk.done) break;
          bytes += chunk.value.byteLength;
          if (bytes > MAX_JSON_SIZE) {
            await reader.cancel();
            throw new Error("Equipment data exceeds the size limit.");
          }
          payload += decoder.decode(chunk.value, { stream: true });
        }
        return JSON.parse(payload + decoder.decode()) as T;
      }
      reason = new Error(`Data request failed (HTTP ${response.status}).`);
      if (response.status < 500 && response.status !== 429) break;
    } catch (error) {
      reason = error;
    }
  }
  throw reason instanceof Error ? reason : new Error("Data request failed.");
}

async function fetchVersion(): Promise<string> {
  const data = await fetchJson<VersionResponse>(`${API_BASE_URL}/version`);
  if (typeof data.version !== "string" || !data.version)
    throw new Error("Invalid database version.");
  return data.version;
}

async function fetchLocaleArray<T>(
  locale: string,
  path: string,
  projection: Projection,
): Promise<T[]> {
  const projectionParam = serializeProjection(projection);
  const url = `${API_BASE_URL}/${locale}${path}?p=${projectionParam}`;
  return fetchJson<T[]>(url);
}

function isCacheEnvelope(
  value: unknown,
  locale: string,
): value is CacheEnvelope<NormalizedData> {
  if (!value || typeof value !== "object") {
    return false;
  }
  const parsed = value as Partial<CacheEnvelope<NormalizedData>>;
  return (
    parsed.locale === locale &&
    parsed.schemaVersion === 3 &&
    typeof parsed.version === "string" &&
    typeof parsed.fetchedAt === "number" &&
    typeof parsed.data === "object" &&
    parsed.data !== null &&
    parsed.data.locale === locale && parsed.version === parsed.data.version &&
    isNormalizedCache(parsed.data)
  );
}

const kinds = ["head", "chest", "arms", "waist", "legs"] as const;
export function isNormalizedCache(data: unknown): data is NormalizedData {
  const record = (object: unknown) => !!object && typeof object === "object" && !Array.isArray(object);
  const positiveId = (n: unknown) => Number.isSafeInteger(n) && Number(n) > 0;
  const slots = (sizes: unknown) => Array.isArray(sizes) &&
    sizes.length <= 3 && sizes.every((s) => Number.isInteger(s) && s >= 1 && s <= 4);
  try {
    const d = data as NormalizedData;
    const points = (value: unknown) => record(value) && Object.entries(value as object)
      .every(([id, level]) => d.skillsById[Number(id)] && Number.isInteger(level) && level > 0);
    const named = (v: { id: number; name: string }) => positiveId(v.id) && typeof v.name === "string";
    const unique = (entries: { id: number }[]) => new Set(entries.map((entry) => entry.id)).size === entries.length;
    const sameIndex = <T extends { id: number }>(entries: T[], index: Record<number, T>) =>
      Object.keys(index).length === entries.length &&
      entries.every(entry => JSON.stringify(entry) === JSON.stringify(index[entry.id]));

    if (!Number.isFinite(d.fetchedAt) || !Array.isArray(d.skills) || !d.skills.length ||
        !Array.isArray(d.decorations) || !Array.isArray(d.charmRanks) ||
        ![d.skillsById, d.armorById, d.armorSetsById, d.decorationsById, d.charmRankById].every(record))
      return false;
    if (typeof d.locale !== "string" || typeof d.version !== "string" || !sameIndex(d.skills, d.skillsById) ||
      !unique(d.skills) || !d.skills.every((s) => named(s) && Number.isInteger(s.maxLevel) &&
      s.maxLevel > 0 && s.maxLevel <= 99 && typeof s.kind === "string" && d.skillsById[s.id]?.id === s.id &&
      typeof s.description === "string" && record(s.rankDescriptions)))
      return false;
    const armor = kinds.flatMap((kind) => d.armorByKind[kind]);
    if (kinds.some((kind) => !Array.isArray(d.armorByKind[kind]) || !d.armorByKind[kind].length ||
        d.armorByKind[kind].some((piece) => piece.kind !== kind)) || !unique(armor)) return false;
    if (!armor.every((p) => named(p) && Number.isFinite(p.defenseBase) && Number.isFinite(p.defenseMax) &&
        slots(p.slots) && points(p.skills) && (!p.crafting ||
          (Number.isSafeInteger(p.crafting.zenny) && p.crafting.zenny >= 0 && Array.isArray(p.crafting.materials) &&
           p.crafting.materials.every((m) => positiveId(m.id) && typeof m.name === "string" &&
             Number.isSafeInteger(m.quantity) && m.quantity > 0))) && d.armorById[p.id]?.id === p.id &&
        (p.armorSetId === null || positiveId(p.armorSetId)) &&
        ["fire", "water", "ice", "thunder", "dragon"].every((key) =>
          Number.isFinite(p.resist[key as keyof typeof p.resist])))) return false;
    if (!sameIndex(armor, d.armorById) || armor.some(p => p.armorSetId !== null && !d.armorSetsById[p.armorSetId]))
      return false;
    if (!Object.entries(d.armorSetsById).every(([id, set]) => String(set.id) === id && named(set) &&
        (set.bonusId === null || positiveId(set.bonusId)) &&
        (set.groupBonusId === null || positiveId(set.groupBonusId)) && [set.bonusRanks, set.groupBonusRanks]
        .every((ranks) => Array.isArray(ranks) && ranks.every((r) =>
          Number.isInteger(r.pieces) && r.pieces > 0 && points(r.skills))))) return false;
    return sameIndex(d.decorations, d.decorationsById) && sameIndex(d.charmRanks, d.charmRankById) &&
      unique(d.decorations) && d.decorations.every((j) => named(j) &&
      ["weapon", "armor"].includes(j.kind) && slots([j.slotReq]) && points(j.skills) &&
      d.decorationsById[j.id]?.id === j.id) &&
      unique(d.charmRanks) && d.charmRanks.every((c) => named(c) && slots(c.slots) && points(c.skills) &&
        (!c.weaponSlots || slots(c.weaponSlots)) && d.charmRankById[c.id]?.id === c.id);
  } catch { return false; }
}

async function bundledFallback(): Promise<NormalizedData | null> {
  if (typeof document === "undefined") return null;
  try {
    const asset = new URL(`${import.meta.env.BASE_URL}data/mhdb-en.json`, document.baseURI);
    const { schema, source, ...snapshot } = await fetchJson<NormalizedData & { schema: number; source: string }>(asset.href);
    if (schema !== 1 || source !== API_BASE_URL + "/" || snapshot.locale !== "en") return null;
    const index = <Entry extends { id: number }>(entities: Entry[]) =>
      Object.fromEntries(entities.map((e) => [e.id, e]));
    const data = { ...snapshot, skillsById: index(snapshot.skills),
      armorById: index(Object.values(snapshot.armorByKind).flat()),
      decorationsById: index(snapshot.decorations), charmRankById: index(snapshot.charmRanks) };
    return isNormalizedCache(data) ? data : null;
  } catch { return null; }
}

function readLocalStorageCache(
  locale: string,
): CacheEnvelope<NormalizedData> | null {
  if (!canUseLocalStorage()) {
    return null;
  }
  try {
    const raw = localStorage.getItem(cacheKey(locale));
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!isCacheEnvelope(parsed, locale)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeLocalStorageCache(envelope: CacheEnvelope<NormalizedData>): void {
  if (!canUseLocalStorage()) {
    return;
  }
  try {
    localStorage.setItem(cacheKey(envelope.locale), JSON.stringify(envelope));
  } catch {
    // Ignore local storage write failures and rely on indexedDB when available.
  }
}

async function readCache(
  locale: string,
): Promise<CacheEnvelope<NormalizedData> | null> {
  const indexedEnvelope = await readCacheEnvelope<NormalizedData>(locale);
  if (isCacheEnvelope(indexedEnvelope, locale)) {
    return indexedEnvelope;
  }
  const localEnvelope = readLocalStorageCache(locale);
  if (!localEnvelope) {
    return null;
  }
  void writeCacheEnvelope(locale, localEnvelope);
  return localEnvelope;
}

async function writeCache(
  envelope: CacheEnvelope<NormalizedData>,
): Promise<void> {
  writeLocalStorageCache(envelope);
  await writeCacheEnvelope(envelope.locale, envelope);
}

async function fetchAndNormalize(
  locale: string,
  version: string,
): Promise<NormalizedData> {
  const [skills, armor, armorSets, decorations, charms] = await Promise.all([
    fetchLocaleArray<RawWildsPayload["skills"][number]>(
      locale,
      "/skills",
      SKILLS_PROJECTION,
    ),
    fetchLocaleArray<RawWildsPayload["armor"][number]>(
      locale,
      "/armor",
      ARMOR_PROJECTION,
    ),
    fetchLocaleArray<RawWildsPayload["armorSets"][number]>(
      locale,
      "/armor/sets",
      ARMOR_SETS_PROJECTION,
    ),
    fetchLocaleArray<RawWildsPayload["decorations"][number]>(
      locale,
      "/decorations",
      DECORATIONS_PROJECTION,
    ),
    fetchLocaleArray<RawWildsPayload["charms"][number]>(
      locale,
      "/charms",
      CHARMS_PROJECTION,
    ),
  ]);

  const payload: RawWildsPayload = {
    skills,
    armor,
    armorSets,
    decorations,
    charms,
  };
  validateRawWildsPayload(payload);
  const data = normalizeWildsPayload(payload, {
    locale,
    version,
    fetchedAt: Date.now(),
  });
  if (!isNormalizedCache(data)) throw new Error("The normalized equipment snapshot failed validation.");
  return data;
}

export function clearCachedLocale(locale: string): void {
  if (canUseLocalStorage()) {
    try {
      localStorage.removeItem(cacheKey(locale));
    } catch {
      // Ignore clear failures.
    }
  }
  void clearCacheEnvelope(locale);
}

export async function loadOptimizerData(
  locale: string,
  forceRefresh = false,
): Promise<LoadDataResult> {
  const cached = await readCache(locale);
  let remoteVersion: string | null = null;

  try {
    remoteVersion = await fetchVersion();
  } catch {
    remoteVersion = null;
  }

  if (
    !forceRefresh &&
    cached &&
    remoteVersion &&
    cached.version === remoteVersion && cached.data.craftingSchema === 1
  ) {
    return {
      data: cached.data,
      source: "cache",
    };
  }

  if (!forceRefresh && cached && !remoteVersion) {
    return {
      data: cached.data,
      source: "cache-fallback",
    };
  }

  const nextVersion = remoteVersion ?? "unknown";

  try {
    const data = await fetchAndNormalize(locale, nextVersion);
    await writeCache({
      schemaVersion: 3,
      locale,
      version: data.version,
      fetchedAt: data.fetchedAt,
      data,
    });
    return {
      data,
      source: "network",
    };
  } catch (error) {
    if (cached) {
      return {
        data: cached.data,
        source: "cache-fallback",
      };
    }
    const fallback = await bundledFallback();
    if (fallback) return { data: fallback, source: "bundled-fallback" };
    if (isPayloadValidationError(error)) {
      throw new Error("Data format changed upstream. Please try again later.");
    }
    throw error;
  }
}
