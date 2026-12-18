import { expect, it } from "vitest";
import { optimizeBuilds, prepareSearchData } from "../optimizer";
import { sampleNormalizedData } from "./fixtures/samplePayload";
import type { ArmorPiece, OptimizeWorkerRequest } from "../types";

it("matches exhaustive set, group, typed jewel and partition enumeration", () => {
  let seed = 21834;
  const random = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 11) % n;
  };
  const kinds = ["head", "chest", "arms", "waist", "legs"] as const;
  for (let trial = 0; trial < 20; trial++) {
    const data = structuredClone(sampleNormalizedData);
    for (const id of [1, 3, 4, 5]) data.skillsById[id].maxLevel = 3;
    data.armorSetsById = {
      100: { id: 100, name: "Alpha", bonusId: 500, groupBonusId: 600,
        bonusRanks: [{ pieces: 2, skills: { 3: 1 } }, { pieces: 4, skills: { 3: 2 } }],
        groupBonusRanks: [{ pieces: 3, skills: { 4: 1 } }] },
      101: { id: 101, name: "Beta", bonusId: 500, groupBonusId: 600,
        bonusRanks: [{ pieces: 2, skills: { 3: 1 } }, { pieces: 4, skills: { 3: 2 } }],
        groupBonusRanks: [{ pieces: 3, skills: { 4: 1 } }] },
      102: { id: 102, name: "Other", bonusId: 501, groupBonusId: 601,
        bonusRanks: [{ pieces: 2, skills: { 5: 1 } }], groupBonusRanks: [{ pieces: 2, skills: { 4: 1 } }] },
    };
    kinds.forEach((kind, i) => {
      const original = data.armorByKind[kind][0];
      data.armorByKind[kind] = [0, 1].map((n) => ({ ...original, id: 1000 + i * 2 + n,
        armorSetId: 100 + random(3), skills: { 1: random(2) },
        slots: i === 0 ? [1] : i === 1 ? [2] : [],
        defenseMax: 30 + random(8) }));
    });
    data.decorations = [
      { id: 900, name: "Small", kind: "armor", slotReq: 1, skills: { 1: 1 } },
      { id: 901, name: "Dual", kind: "armor", slotReq: 2, skills: { 1: 1, 5: 1 } },
      { id: 902, name: "Weapon", kind: "weapon", slotReq: 2, skills: { 1: 1, 5: 1 } },
    ];
    const stock = [random(3), random(3), random(2)];
    const setRoll = [0, 100, 102][random(3)], groupRoll = [0, 600, 601][random(3)];
    const request: OptimizeWorkerRequest = {
      data, desiredSkills: [{ skillId: 1, level: 2 }, { skillId: 4, level: 1 },
        { skillId: 3, level: 2, optional: true, weight: 2, breakpoints: [1, 3] },
        { skillId: 5, level: 2, optional: true }],
      allowAlpha: true, allowGamma: true, useAllDecorations: true, allowedDecorationIds: [],
      allowedHeadIds: data.armorByKind.head.map((p) => p.id), maxResults: 100,
      currentArmor: Object.fromEntries(kinds.map((k) => [k, data.armorByKind[k][0].id])),
      weaponSetBonusPieces: setRoll ? { [setRoll]: 1 } : {},
      weaponGroupBonusPieces: groupRoll ? { [groupRoll]: 1 } : {}, weaponSlots: [2],
      decorationCounts: Object.fromEntries(stock.map((n, i) => [900 + i, n])),
      charmPool: [{ id: 0, charmId: 0, name: "None", level: 0, rarity: 0, skills: {}, slots: [] },
        { id: 1, charmId: 1, name: "Charm", level: 1, rarity: 1, skills: { 1: 1 }, slots: [1] }],
    };
    const expected = new Map<string, { score: number; spare: number; defense: number }>();
    function enumerate(pieces: ArmorPiece[]) {
      if (pieces.length < 5) {
        for (const p of data.armorByKind[kinds[pieces.length]]) enumerate([...pieces, p]);
        return;
      }
      const sets = pieces.map((p) => p.armorSetId!);
      const shared = sets.filter((id) => id === 100 || id === 101).length + Number(setRoll === 100);
      const other = sets.filter((id) => id === 102).length + Number(setRoll === 102);
      // Weapon set rolls never count toward either group.
      const groupA = sets.filter((id) => id === 100 || id === 101).length + Number(groupRoll === 600);
      const groupB = sets.filter((id) => id === 102).length + Number(groupRoll === 601);
      const base = [pieces.reduce((n, p) => n + (p.skills[1] ?? 0), 0),
        Number(groupA >= 3) + Number(groupB >= 2), shared >= 4 ? 2 : shared >= 2 ? 1 : 0, Number(other >= 2)];
      for (const charm of request.charmPool!) {
        const slots = [{ size: 1, weapon: false }, { size: 2, weapon: false },
          ...charm.slots.map((size) => ({ size, weapon: false })), { size: 2, weapon: true }];
        let best: { score: number; spare: number; defense: number } | undefined;
        function fill(index: number, levels: number[], used: number[], spare: number) {
          if (index === slots.length) {
            if (levels[0] < 2 || levels[1] < 1) return;
            const score = 2 * (levels[2] >= 1 ? 1 : 0) + 6 * Number(levels[2] >= 2) + Math.min(2, levels[3]);
            const candidate = { score, spare, defense: pieces.reduce((n, p) => n + p.defenseMax, 0) };
            if (!best || score > best.score || (score === best.score && spare > best.spare)) best = candidate;
            return;
          }
          fill(index + 1, levels, used, spare + slots[index].size);
          data.decorations.forEach((j, jIndex) => {
            if (used[jIndex] >= stock[jIndex] || j.slotReq > slots[index].size ||
                (j.kind === "weapon") !== slots[index].weapon) return;
            const next = used.slice(); next[jIndex]++;
            fill(index + 1, [levels[0] + (j.skills[1] ?? 0), levels[1], levels[2], levels[3] + (j.skills[5] ?? 0)], next, spare);
          });
        }
        fill(0, [base[0] + (charm.skills[1] ?? 0), base[1], base[2], base[3]], [0, 0, 0], 0);
        if (best) expected.set(pieces.map((p) => p.id).concat(charm.id).join("|"), best);
      }
    }
    enumerate([]);
    const prepared = prepareSearchData(request);
    const run = (heads: number[]) => optimizeBuilds({ ...request, data: prepared, prepared: true, allowedHeadIds: heads }).results;
    const all = run(request.allowedHeadIds);
    const partitioned = request.allowedHeadIds.flatMap((id) => run([id]));
    const summarize = (results: typeof all) => new Map(results.map((r) => [
      [...kinds.map((k) => r.armor[k]), r.charmRankId].join("|"),
      { score: r.optionalSkillPoints ?? 0, spare: r.leftoverSlotCapacity, defense: r.defenseMax },
    ]));
    expect(summarize(all), `trial ${trial}`).toEqual(expected);
    expect(summarize(partitioned), `partition ${trial}`).toEqual(expected);
    const metrics = (r: { score: number; spare: number; defense: number }) => [r.score, r.defense, r.spare];
    const order = (a: number[], b: number[]) => b[0] - a[0] || b[1] - a[1] || b[2] - a[2];
    const top = [...expected.values()].map(metrics).sort(order).slice(0, 5);
    const limited = (heads: number[]) => optimizeBuilds({ ...request, data: prepared, prepared: true,
      maxResults: 5, allowedHeadIds: heads }).results;
    const measured = (rows: typeof all) => rows.map((r) =>
      [r.optionalSkillPoints ?? 0, r.defenseMax, r.leftoverSlotCapacity]).sort(order).slice(0, 5);
    expect(measured(limited(request.allowedHeadIds)), `top K ${trial}`).toEqual(top);
    expect(measured(request.allowedHeadIds.flatMap((id) => limited([id]))), `partition top K ${trial}`).toEqual(top);
  }
});
