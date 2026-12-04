import { describe, expect, it } from "vitest";
import {
  addSwap,
  difficultyWord,
  fixtureWords,
  overlaySwapRows,
  parseStoredSwaps,
  poolTotal,
  removeSwap,
  squadWithSwaps,
  swapCandidates,
  swapSummary,
  toCustomMoves,
  validSwaps,
} from "./plannerSwaps";
import type { FixtureDifficultyResponse, FplSquad, PoolPlayer } from "./fplAssistantApi";
import type { PlannerRow } from "./fixturePlanner";

const gws = [14, 15, 16];
const pp = (id: number, over: Partial<PoolPlayer> = {}): PoolPlayer => ({
  player_id: id, web_name: `P${id}`, pos: "MID", team_short: "ARS", price_m: 6.0, status: "a",
  xpts: { "14": 5, "15": 5, "16": 5 }, xpts_total: 15, ...over,
});

describe("addSwap / removeSwap", () => {
  it("adds, chains A→B→C into A→C, and drops a swap back to the original", () => {
    let s = addSwap([], 1, 2);
    expect(s).toEqual([{ outId: 1, inId: 2 }]);
    s = addSwap(s, 2, 3);
    expect(s).toEqual([{ outId: 1, inId: 3 }]);
    expect(addSwap(s, 3, 1)).toEqual([]);
    expect(removeSwap(s, 3)).toEqual([]);
    expect(addSwap([], 1, 1)).toEqual([]);
  });

  it("keeps only swaps that still fit the squad and the pool", () => {
    const pool = new Map([[2, pp(2)], [3, pp(3)]]);
    const squad = new Set([1, 5]);
    const s = [{ outId: 1, inId: 2 }, { outId: 9, inId: 3 }, { outId: 5, inId: 4 }, { outId: 5, inId: 2 }];
    expect(validSwaps(s, squad, pool)).toEqual([{ outId: 1, inId: 2 }]);
  });
});

describe("poolTotal", () => {
  it("sums the horizon and returns null when nothing is known", () => {
    expect(poolTotal(pp(1, { xpts: { "14": 4, "15": null, "16": 6 } }), gws, 2)).toBe(4);
    expect(poolTotal(pp(1, { xpts: { "14": null } }), gws, 3)).toBeNull();
    expect(poolTotal(undefined, gws, 3)).toBeNull();
  });
});

describe("swapCandidates", () => {
  const out = pp(1, { price_m: 7.0, team_short: "CHE", xpts: { "14": 4, "15": 4, "16": 4 } });
  const pool = [
    out,
    pp(2, { price_m: 7.5, team_short: "LIV", xpts: { "14": 6, "15": 6, "16": 6 } }),
    pp(3, { price_m: 8.0, team_short: "LIV", xpts: { "14": 9, "15": 9, "16": 9 } }),
    pp(4, { price_m: 5.0, team_short: "MCI", xpts: { "14": 5, "15": 5, "16": 5 } }),
    pp(5, { pos: "DEF", team_short: "BOU" }),
    pp(6, { web_name: "Ødegaard", team_short: "ARS", price_m: 5.0, xpts: { "14": 1, "15": 1, "16": 1 } }),
  ];

  it("lists same-position players not owned, best first, with gain vs the outgoing player", () => {
    const c = swapCandidates({ outPlayer: out, squadIds: new Set([1]), squadTeams: ["CHE"], pool, bankM: 0.5, gws, horizon: 3 });
    expect(c.map((x) => x.player.player_id)).toEqual([3, 2, 4, 6]);
    expect(c[0].blocked).toBe("budget"); // 8.0 > 7.0 + 0.5
    expect(c[1].blocked).toBeNull(); // 7.5 fits exactly
    expect(c[1].gain).toBe(6);
  });

  it("blocks a fourth player from one club, but not when the outgoing player is from it", () => {
    const three = ["LIV", "LIV", "LIV"];
    const c = swapCandidates({ outPlayer: out, squadIds: new Set([1]), squadTeams: ["CHE", ...three], pool, bankM: 5, gws, horizon: 3 });
    expect(c.find((x) => x.player.player_id === 2)?.blocked).toBe("club");
    const fromLiv = { ...out, team_short: "LIV" };
    const c2 = swapCandidates({ outPlayer: fromLiv, squadIds: new Set([1]), squadTeams: three, pool, bankM: 5, gws, horizon: 3 });
    expect(c2.find((x) => x.player.player_id === 2)?.blocked).toBeNull();
  });

  it("searches names without accents and clubs, and skips the budget when the bank is unknown", () => {
    const c = swapCandidates({ outPlayer: out, squadIds: new Set([1]), squadTeams: [], pool, bankM: null, gws, horizon: 3, query: "odeg" });
    expect(c.map((x) => x.player.player_id)).toEqual([6]);
    const all = swapCandidates({ outPlayer: out, squadIds: new Set([1]), squadTeams: [], pool, bankM: null, gws, horizon: 3 });
    expect(all.every((x) => x.blocked === null)).toBe(true);
    expect(swapCandidates({ outPlayer: out, squadIds: new Set([1]), squadTeams: [], pool, bankM: null, gws, horizon: 3, query: "liv" })).toHaveLength(2);
  });
});

describe("swapSummary", () => {
  const pool = new Map([
    [1, pp(1, { price_m: 7.0, xpts: { "14": 4, "15": 4, "16": 4 } })],
    [2, pp(2, { price_m: 7.5, xpts: { "14": 6, "15": 6, "16": 6 } })],
    [3, pp(3, { price_m: 5.0, xpts: { "14": 3, "15": 3, "16": 3 } })],
    [4, pp(4, { price_m: 4.5, xpts: { "14": 4, "15": 4, "16": 4 } })],
  ]);
  const swaps = [{ outId: 1, inId: 2 }, { outId: 3, inId: 4 }];

  it("counts free transfers, hits, the bank after and the gain net of hits", () => {
    const s = swapSummary(swaps, pool, 0.4, 1, gws, 3);
    expect(s).toMatchObject({ count: 2, hits: 1, hitCost: 4, bankAfterM: 0.4, gain: 9, net: 5 });
    expect(swapSummary(swaps, pool, 0.4, 2, gws, 3)).toMatchObject({ hits: 0, net: 9 });
  });

  it("leaves hits at 0 when free transfers are unknown, and the bank null when unknown", () => {
    expect(swapSummary(swaps, pool, null, null, gws, 3)).toMatchObject({ hits: 0, bankAfterM: null, freeTransfers: null });
  });
});

describe("squadWithSwaps / overlaySwapRows", () => {
  const player = (id: number, over = {}) => ({
    player_id: id, web_name: `P${id}`, pos: "MID" as const, team_short: "CHE", team_name: "Chelsea",
    is_captain: false, is_vice_captain: false, multiplier: 1, xpts: 5, ...over,
  });
  const squad: FplSquad = {
    entry_id: 1, event_id: 14, captain_player_id: 1,
    starting_xi: [player(1, { is_captain: true, multiplier: 2 }), player(2)],
    bench: [{ ...player(3), bench_order: 1 }],
  };
  const pool = new Map([[9, pp(9, { team_short: "LIV", xpts: { "14": 7, "15": 8, "16": null } })]]);

  it("puts the incoming player in the outgoing one's slot and drops the armband", () => {
    const out = squadWithSwaps(squad, [{ outId: 1, inId: 9 }], pool);
    expect(out.starting_xi[0]).toMatchObject({ player_id: 9, team_short: "LIV", is_captain: false });
    expect(out.captain_player_id).toBeUndefined();
    const bench = squadWithSwaps(squad, [{ outId: 3, inId: 9 }], pool);
    expect(bench.bench[0]).toMatchObject({ player_id: 9, bench_order: 1 });
    expect(bench.captain_player_id).toBe(1);
  });

  it("gives a swapped-in row the pool's xPts and names who he replaced", () => {
    const row: PlannerRow = {
      playerId: 9, name: "P9", team: "LIV", pos: "MID", isBench: false, isCaptain: false, gapBefore: 0, total: null,
      cells: gws.map((gw, i) => ({ gw, blank: false, fixtures: [], count: 1, inHorizon: i < 2 })),
    };
    const [r] = overlaySwapRows([row], [{ outId: 1, inId: 9 }], pool, new Map([[1, "Saka"]]));
    expect(r.cells.map((c) => c.xpts)).toEqual([7, 8, undefined]);
    expect(r.total).toBe(15);
    expect(r.swappedFor).toEqual({ id: 1, name: "Saka" });
  });
});

describe("fixtureWords", () => {
  it("writes opponent, home/away and Easy/Medium/Hard; blanks say No game", () => {
    const ticker = {
      gws, easiest_runs: [], hardest_runs: [],
      teams: [{
        team_id: 1, team_short: "ARS", avg_difficulty: 2, sum_difficulty: 6, n_fixtures: 3, band: "easy", color: "",
        gws: {
          "14": { opponents: [{ opp_id: 2, opp_short: "BOU", home: true, difficulty: 2, band: "easy", color: "" }], difficulty: 2, count: 1, blank: false },
          "15": { opponents: [], difficulty: null, count: 0, blank: true },
          "16": { opponents: [
            { opp_id: 3, opp_short: "MCI", home: false, difficulty: 4.6, band: "very_hard", color: "" },
            { opp_id: 4, opp_short: "BRE", home: true, difficulty: 3, band: "medium", color: "" },
          ], difficulty: 4, count: 2, blank: false },
        },
      }],
    } as unknown as FixtureDifficultyResponse;
    expect(fixtureWords(ticker, "ARS", gws).map((f) => f.text)).toEqual(["BOU (H) Easy", "No game", "MCI (A) Hard + BRE (H) Medium"]);
    expect(fixtureWords(ticker, "XXX", [14])[0].text).toBe("—");
    expect([1, 2, 3, 4, 5].map(difficultyWord)).toEqual(["Easy", "Easy", "Medium", "Hard", "Hard"]);
  });
});

describe("parseStoredSwaps", () => {
  it("reads good entries and ignores junk", () => {
    expect(parseStoredSwaps('[{"outId":1,"inId":2},{"outId":"x"}]')).toEqual([{ outId: 1, inId: 2 }]);
    expect(parseStoredSwaps("nope")).toEqual([]);
    expect(parseStoredSwaps(null)).toEqual([]);
  });
});

describe("toCustomMoves", () => {
  it("turns swaps into plan moves with this-GW and horizon gains from the pool", () => {
    const pool = new Map([
      [1, pp(1, { web_name: "Saka", team_short: "ARS", price_m: 10, xpts: { "14": 5, "15": 4, "16": 9 } })],
      [9, pp(9, { web_name: "Semenyo", team_short: "BOU", price_m: 7.5, xpts: { "14": 6.5, "15": 6, "16": 1 } })],
    ]);
    const ticker = {
      gws, easiest_runs: [], hardest_runs: [],
      teams: [{ team_id: 1, team_short: "BOU", avg_difficulty: 2, sum_difficulty: 6, n_fixtures: 3, band: "easy", color: "",
        gws: { "14": { opponents: [{ opp_id: 2, opp_short: "WHU", home: true, difficulty: 2, band: "easy", color: "" }], difficulty: 2, count: 1, blank: false } } }],
    } as unknown as FixtureDifficultyResponse;
    const out = toCustomMoves([{ outId: 1, inId: 9 }, { outId: 2, inId: 3 }], pool, ticker, gws, 2, 4);
    expect(out.hitCost).toBe(4);
    expect(out.horizonGws).toBe(2);
    expect(out.moves).toHaveLength(1); // the swap whose players aren't in the pool is dropped
    expect(out.moves[0]).toMatchObject({
      position: "MID",
      sell: { id: 1, name: "Saka", team: "ARS", price: 10, xpts: 5 },
      buy: { id: 9, name: "Semenyo", team: "BOU", price: 7.5, xpts: 6.5, next_fixtures: "H-WHU(D2)" },
      this_gw_gain: 1.5,
      horizon_gain: 3.5,
    });
    expect(out.moves[0].sell.next_fixtures).toBeUndefined();
  });
});
