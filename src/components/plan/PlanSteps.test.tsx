// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { StepChips } from "./StepChips";
import { PlanFooter } from "./PlanFooter";
import { TransfersStep } from "./TransfersStep";
import { CaptainStep } from "./CaptainStep";
import { BenchStep } from "./BenchStep";
import { ChipStep } from "./ChipStep";
import { ReviewStep } from "./ReviewStep";
import { StepHeader } from "./StepHeader";
import { SavedStrip } from "./SavedStrip";
import { RunPickCard } from "./RunPickCard";
import type { WeekDecision } from "@/lib/weekDecisions";
import type { CaptainLab } from "@/lib/captainLab";
import type { ChipOption, TransferOptions } from "@/lib/planFlow";
import { buildPlayerLookup, resolvePlan, seedPlan } from "@/lib/gwPlan";
import { SAMPLE_SQUAD } from "@/lib/fplAssistantApi";

afterEach(cleanup);

const decisions: WeekDecision[] = [
  { key: "transfers", label: "Transfers", value: "Not decided · 1 FT", done: false },
  { key: "captain", label: "Captain", value: "Captain is on the bench", done: false, warn: true },
  { key: "bench", label: "Bench order", value: "Thiago first sub", done: true },
  { key: "chip", label: "Chip", value: "Save chips", done: true },
];

describe("StepChips", () => {
  it("lists the six steps with ✓/! marks, lights the active one, and navigates", () => {
    const onSelect = vi.fn();
    render(<StepChips decisions={decisions} step="captain" onSelect={onSelect} />);
    const chips = screen.getAllByRole("button");
    expect(chips.map((c) => c.textContent)).toEqual(["Squad", "✓ Chip", "Transfers", "! Captain", "✓ Bench", "Review"]);
    expect(chips[3].getAttribute("aria-current")).toBe("step");
    fireEvent.click(chips[5]);
    expect(onSelect).toHaveBeenCalledWith("confirm");
  });
});

describe("StepChips state", () => {
  it("tints undecided steps so what's left to do reads at a glance", () => {
    render(<StepChips decisions={decisions} step="squad" onSelect={() => {}} />);
    const transfers = screen.getByRole("button", { name: "Transfers" });
    const bench = screen.getByRole("button", { name: "✓ Bench" });
    expect(transfers.getAttribute("data-state")).toBe("pending");
    expect(transfers.className).toContain("border-primary");
    expect(bench.getAttribute("data-state")).toBe("done");
  });
});

describe("StepChips scroll", () => {
  it("pins the Squad chip outside the scrolling row so the way home is always visible", () => {
    render(<StepChips decisions={decisions} step="confirm" onSelect={() => {}} />);
    const squad = screen.getByRole("button", { name: "Squad" });
    expect(squad.getAttribute("data-pinned")).toBe("true");
    expect(squad.parentElement?.className).not.toContain("overflow-x-auto");
  });
  it("scrolls the active chip into view so Review is never hidden off the right edge", () => {
    const spy = vi.fn();
    Element.prototype.scrollIntoView = spy;
    render(<StepChips decisions={decisions} step="confirm" onSelect={() => {}} />);
    expect(spy).toHaveBeenCalled();
    expect((spy.mock.instances[0] as HTMLElement).textContent).toContain("Review");
  });
});

describe("StepHeader", () => {
  it("renders the title and sub with no eyebrow over them, plus the saved banner when locked", () => {
    const { rerender } = render(<StepHeader copy={{ eyebrow: "Overview", title: "Your GW29 squad", sub: "Work through…" }} savedBanner={false} />);
    expect(screen.getByRole("heading", { name: "Your GW29 squad" })).toBeTruthy();
    expect(screen.queryByText("Overview")).toBeNull();
    expect(screen.queryByText(/Plan saved/)).toBeNull();
    rerender(<StepHeader copy={{ eyebrow: "Overview", title: "Your GW29 squad", sub: "Work through…" }} savedBanner />);
    expect(screen.getByText("Plan saved. Any edit reopens it until the deadline.")).toBeTruthy();
  });
});

describe("PlanFooter", () => {
  it("renders Back only when allowed, the hint, and a disabled Next", () => {
    const onBack = vi.fn();
    const onNext = vi.fn();
    const { rerender } = render(
      <PlanFooter spec={{ label: "Next: Captain", short: "Next: Captain", disabled: true, hint: "Pick an option to continue", variant: "primary", hasBack: true }} onBack={onBack} onNext={onNext} />,
    );
    // Once inline (desktop) and once above the buttons (phone).
    expect(screen.getAllByText("Pick an option to continue")).toHaveLength(2);
    expect((screen.getByRole("button", { name: "Next: Captain" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(onBack).toHaveBeenCalled();
    rerender(<PlanFooter spec={{ label: "Save GW29 plan", short: "Save GW29 plan", disabled: false, hint: "", variant: "accent", hasBack: false }} onBack={onBack} onNext={onNext} />);
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save GW29 plan" }));
    expect(onNext).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Save GW29 plan" }).className).toContain("bg-accent");
  });
});

const tOpts: TransferOptions = {
  make: {
    zn: true,
    gain: 2.4,
    meta: "xPts over GW29–31 · free transfer",
    why: "Newcastle face Liverpool next.",
    moves: [{ sell: { id: 1, name: "Isak", team: "NEW", price: 8 }, buy: { id: 2, name: "Solanke", team: "BOU", price: 7 }, this_gw_gain: 0.8, horizon_gain: 2.4 }],
  },
  roll: { zn: false, gain: 0, meta: "this week · 2 FTs in GW30", why: "Bank it.", moves: [] },
  alsoConsidered: [{ sellId: 3, buyId: 4, clearsBar: false, sell: "Gordon", buy: "Rogers", sellTeam: "NEW", buyTeam: "AVL", net: -2.9, hit: true, bar: 4 }],
};

describe("TransfersStep", () => {
  it("renders two radio cards with the ZN badge, the move, the gain, and the also-considered row", () => {
    const onPick = vi.fn();
    render(<TransfersStep options={tOpts} value={null} onPick={onPick} />);
    const radios = screen.getAllByRole("radio");
    expect(radios).toHaveLength(3);
    expect(within(radios[0]).getByText("ZN Pick")).toBeTruthy();
    expect(within(radios[0]).getByText("Solanke")).toBeTruthy();
    expect(within(radios[0]).getByText("+2.4")).toBeTruthy();
    expect(within(radios[1]).getByText("+0.0")).toBeTruthy();
    fireEvent.click(radios[1]);
    expect(onPick).toHaveBeenCalledWith("roll");
    const alt = within(radios[2]);
    expect(radios[2].textContent).toMatch(/Gordon \(NEW\) → Rogers \(AVL\)/);
    expect(alt.getByText(/−4 hit/)).toBeTruthy();
    expect(screen.getByText("under the +4.0 pts needed")).toBeTruthy();
  });

  it("lets the user pick an also-considered move instead of ZN Pick's", () => {
    const onPick = vi.fn();
    const { rerender } = render(<TransfersStep options={tOpts} value="make" onPick={onPick} />);
    const alt = screen.getByRole("radio", { name: "Make Gordon to Rogers instead" });
    expect(alt.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(alt);
    expect(onPick).toHaveBeenCalledWith("make", { sell: 3, buy: 4 });
    rerender(<TransfersStep options={tOpts} value="make" pick={{ sell: 3, buy: 4 }} onPick={onPick} />);
    expect(screen.getByRole("radio", { name: "Make Gordon to Rogers instead" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("radio", { name: "Make the move" }).getAttribute("aria-checked")).toBe("false");
  });

  it("shows the Planner moves as the plan's transfer, unchecks ZN Pick's card, and can remove them", () => {
    const onClear = vi.fn();
    const custom = {
      moves: [{ sell: { id: 9, name: "Isak", team: "NEW", price: 8 }, buy: { id: 7, name: "Wissa", team: "NEW", price: 6 }, this_gw_gain: 1, horizon_gain: 6.2 }],
      hitCost: 4,
      horizonGws: 6,
    };
    render(
      <MemoryRouter>
        <TransfersStep options={tOpts} value="make" onPick={() => {}} custom={custom} onClearCustom={onClear} />
      </MemoryRouter>,
    );
    const card = screen.getByTestId("planner-moves");
    expect(card.textContent).toMatch(/Isak \(NEW\) → Wissa \(NEW\)/);
    expect(card.textContent).toContain("+2.2");
    expect(card.textContent).toContain("xPts over 6 GWs after the −4 hit");
    expect(within(card).getByRole("link", { name: "Change them in the Planner" }).getAttribute("href")).toBe("/app/fixtures");
    expect(screen.getByRole("radio", { name: "Make the move" }).getAttribute("aria-checked")).toBe("false");
    fireEvent.click(within(card).getByRole("button", { name: "Remove from my plan" }));
    expect(onClear).toHaveBeenCalled();
  });

  it("marks the chosen card checked and disables Make when there is no move", () => {
    render(<TransfersStep options={{ ...tOpts, make: null }} value="roll" onPick={() => {}} />);
    const radios = screen.getAllByRole("radio");
    expect(radios[1].getAttribute("aria-checked")).toBe("true");
    expect(radios[0].getAttribute("aria-disabled")).toBe("true");
    expect(within(radios[0]).getByText("No move clears the bar")).toBeTruthy();
  });

  it("asks for ZN Pick when no recommendation exists yet", () => {
    render(<TransfersStep options={null} value={null} onPick={() => {}} loading />);
    expect(screen.getByText(/working out your moves/i)).toBeTruthy();
  });
});

const lab: CaptainLab = {
  candidates: [
    { id: 1, name: "Haaland", team: "MCI", xpts: 8.6, doubled: 17.2, bigGain: false, suggested: true, benched: false },
    { id: 2, name: "Saka", team: "ARS", xpts: 7.4, doubled: 14.8, bigGain: true, suggested: false, benched: false },
    { id: 3, name: "Palmer", team: "CHE", xpts: 6.9, doubled: 13.8, bigGain: false, suggested: false, benched: true },
  ],
  znPickId: 2,
  captainId: 1,
  viceId: 2,
  headline: "Captain Saka to climb the ranks.",
  subcopy: "Haaland projects higher, but…",
  rankAware: true,
  ownershipBasis: "top10k",
  eoEventId: null,
  projected: 66,
};

describe("CaptainStep", () => {
  it("shows the goal toggle, three cards with roles, and wires both buttons", () => {
    const onMakeCaptain = vi.fn();
    const onMakeVice = vi.fn();
    const onGoal = vi.fn();
    render(<CaptainStep lab={lab} goal="chase" onGoal={onGoal} onMakeCaptain={onMakeCaptain} onMakeVice={onMakeVice} />);
    const cards = screen.getAllByTestId("captain-card");
    expect(cards).toHaveLength(3);
    expect(cards[0].getAttribute("data-role")).toBe("C");
    expect(cards[1].getAttribute("data-role")).toBe("VC");
    expect(cards[2].getAttribute("data-benched")).toBe("true");
    fireEvent.click(within(cards[1]).getByRole("button", { name: "Make captain" }));
    expect(onMakeCaptain).toHaveBeenCalledWith(2);
    fireEvent.click(screen.getByRole("radio", { name: "Protect rank" }));
    expect(onGoal).toHaveBeenCalledWith("safe");
  });

  it("explains the fallback when the backend sends no ownership data", () => {
    render(<CaptainStep lab={{ ...lab, rankAware: false }} goal="chase" onGoal={() => {}} onMakeCaptain={() => {}} onMakeVice={() => {}} />);
    expect(screen.getByText(/Rank-aware picks need ownership data/)).toBeTruthy();
  });
});

describe("BenchStep", () => {
  const seed = seedPlan(SAMPLE_SQUAD);
  const lookup = buildPlayerLookup(SAMPLE_SQUAD, undefined);
  const r = resolvePlan(seed, []); // bench: Dúbravka (GK), Thiago, Calvert-Lewin, Estève

  it("lists the bench with order badges, arrows bounded at the ends, and Swap", () => {
    const onMove = vi.fn();
    const onSwap = vi.fn();
    render(<BenchStep resolved={r} lookup={lookup} swapSelection={null} onSwapSelect={onSwap} onMoveBench={onMove} autoSub="No flagged starters." message={null} />);
    const rows = screen.getAllByTestId("bench-row");
    expect(rows.map((x) => within(x).getByTestId("bench-order").textContent)).toEqual(["GK", "1", "2", "3"]);
    expect(within(rows[0]).queryByRole("button", { name: "Move up" })).toBeNull();
    expect((within(rows[1]).getByRole("button", { name: "Move up" }) as HTMLButtonElement).disabled).toBe(true);
    expect((within(rows[3]).getByRole("button", { name: "Move down" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(rows[2]).getByRole("button", { name: "Move up" }));
    expect(onMove).toHaveBeenCalledWith(2, -1);
    fireEvent.click(within(rows[1]).getByRole("button", { name: "Swap" }));
    expect(onSwap).toHaveBeenCalledWith(136);
    expect(screen.getByText("No flagged starters.")).toBeTruthy();
    expect(rows[1].textContent).toContain("Thiago");
    expect(rows[1].textContent).toContain("FWD · ");
  });

  it("proposes ZN Pick's lineup in words (names, formation, gain) and applies it", () => {
    const [benchGk, sub] = r.bench;
    void benchGk;
    const drop = r.xi.find((id) => lookup[id].pos === lookup[sub].pos && id !== r.cap)!;
    const zn = { xi: r.xi.map((id) => (id === drop ? sub : id)), bench: r.bench, formation: [4, 4, 2] as [number, number, number], starts: [sub], drops: [drop], gain: 1.2, avoids: [], clashes: [] };
    const onUse = vi.fn();
    render(<BenchStep resolved={r} lookup={lookup} swapSelection={null} onSwapSelect={() => {}} onMoveBench={() => {}} autoSub="" message={null} znLineup={zn} onUseZnLineup={onUse} />);
    const card = screen.getByTestId("zn-lineup");
    expect(card.textContent).toContain("4-4-2");
    expect(card.textContent).toContain(`Start ${lookup[sub].web_name} instead of ${lookup[drop].web_name}: +1.2 xPts`);
    fireEvent.click(within(card).getByRole("button", { name: "Use ZN Pick's lineup" }));
    expect(onUse).toHaveBeenCalled();
  });

  it("says in words when ZN Pick gives up xPts to stop own players facing each other", () => {
    const [, sub] = r.bench;
    const drop = r.xi.find((id) => lookup[id].pos === lookup[sub].pos && id !== r.cap)!;
    const att = r.xi.find((id) => ["MID", "FWD"].includes(lookup[id].pos) && id !== drop)!;
    const clash = { defender: drop, attacker: att };
    const zn = { xi: r.xi.map((id) => (id === drop ? sub : id)), bench: r.bench, formation: [4, 4, 2] as [number, number, number], starts: [sub], drops: [drop], gain: -0.3, avoids: [clash], clashes: [] };
    render(<BenchStep resolved={r} lookup={lookup} swapSelection={null} onSwapSelect={() => {}} onMoveBench={() => {}} autoSub="" message={null} znLineup={zn} onUseZnLineup={() => {}} clashes={[clash]} />);
    expect(screen.getByTestId("zn-lineup").textContent).toContain(`−0.3 xPts this week, but ${lookup[drop].web_name} (${lookup[drop].team_short}) no longer faces your ${lookup[att].web_name}`);
    expect(screen.getByTestId("lineup-clashes").textContent).toContain(`Playing each other: ${lookup[drop].web_name} (${lookup[drop].team_short}) faces your ${lookup[att].web_name} (${lookup[att].team_short})`);
  });

  it("shows no lineup card when ZN Pick agrees", () => {
    render(<BenchStep resolved={r} lookup={lookup} swapSelection={null} onSwapSelect={() => {}} onMoveBench={() => {}} autoSub="" message={null} znLineup={null} onUseZnLineup={() => {}} />);
    expect(screen.queryByTestId("zn-lineup")).toBeNull();
  });

  it("shows Cancel on the selected row and the message box", () => {
    render(
      <BenchStep
        resolved={r}
        lookup={lookup}
        swapSelection={136}
        onSwapSelect={() => {}}
        onMoveBench={() => {}}
        autoSub=""
        message={{ text: "Tap a highlighted starter to bring Thiago on.", tone: "primary" }}
      />,
    );
    expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();
    expect(screen.getByText("Tap a highlighted starter to bring Thiago on.")).toBeTruthy();
    expect(screen.getAllByTestId("bench-row")[1].getAttribute("data-selected")).toBe("true");
  });
});

const chipOpts: ChipOption[] = [
  { chip: "none", title: "Save chips", zn: true, gain: 0, why: "Bench Boost is worth +15.1 in GW32.", used: false },
  { chip: "bench_boost", title: "Bench Boost", zn: false, gain: 7.4, why: "Adds your bench this week.", used: false },
  { chip: "free_hit", title: "Free Hit", zn: false, gain: null, why: "Hold it.", used: false },
  { chip: "triple_captain", title: "Triple Captain", zn: false, gain: 8.6, why: "On Haaland.", used: true },
  { chip: "wildcard", title: "Wildcard", zn: false, gain: 18.4, gainNote: "over the wildcard window", why: "Rebuilds all 15 for free.", used: false },
];

describe("ChipStep", () => {
  it("renders a radio card per chip, dashes unknown gains, disables used chips, and picks", () => {
    const onPick = vi.fn();
    render(<ChipStep options={chipOpts} value="none" onPick={onPick} />);
    const radios = screen.getAllByRole("radio");
    expect(radios).toHaveLength(5);
    expect(radios[0].getAttribute("aria-checked")).toBe("true");
    expect(within(radios[0]).getByText("ZN Pick")).toBeTruthy();
    expect(within(radios[1]).getByText("+7.4")).toBeTruthy();
    expect(within(radios[2]).getByText("—")).toBeTruthy();
    expect(radios[3].getAttribute("aria-disabled")).toBe("true");
    expect(within(radios[3]).getByText("Already played")).toBeTruthy();
    fireEvent.click(radios[1]);
    expect(onPick).toHaveBeenCalledWith("bench_boost");
    fireEvent.click(radios[3]);
    expect(onPick).not.toHaveBeenCalledWith("triple_captain");
  });
  it("labels a multi-GW gain so it doesn't read as this week's", () => {
    const onPick = vi.fn();
    render(<ChipStep options={chipOpts} value="none" onPick={onPick} />);
    const wc = screen.getAllByRole("radio")[4];
    expect(within(wc).getByText("+18.4")).toBeTruthy();
    expect(within(wc).getByText("over the wildcard window")).toBeTruthy();
    fireEvent.click(wc);
    expect(onPick).toHaveBeenCalledWith("wildcard");
  });
});

describe("ReviewStep", () => {
  const rows = [
    { key: "transfers" as const, label: "Transfers", value: "Isak → Solanke · +2.4", changed: true },
    { key: "captain" as const, label: "Captain", value: "Saka (C) · Palmer (VC)", changed: false },
    { key: "bench" as const, label: "Bench", value: "Mbeumo, Cunha, Mykolenko · Sels (GK)", changed: false },
    { key: "chip" as const, label: "Chip", value: "Not decided", changed: false },
  ];

  it("lists tappable rows with Changed badges, the projected points and delta", () => {
    const onRow = vi.fn();
    render(<ReviewStep rows={rows} onRow={onRow} warnings={[]} onFix={() => {}} projected={68.4} delta={2.4} locked={false} todo={[]} gw={29} countdown="1d 04:12:33" />);
    fireEvent.click(screen.getByRole("button", { name: /Captain/ }));
    expect(onRow).toHaveBeenCalledWith("captain");
    expect(screen.getAllByText("Changed")).toHaveLength(1);
    expect(screen.getByTestId("review-projected").textContent).toBe("68.4");
    expect(screen.getByTestId("review-delta").textContent).toBe("▲+2.4");
  });

  it("shows a warning with a Fix button", () => {
    const onFix = vi.fn();
    render(<ReviewStep rows={rows} onRow={() => {}} warnings={[{ text: "Your captain is on the bench. Pick a starter.", fixStep: "captain" }]} onFix={onFix} projected={66} delta={0} locked={false} todo={[]} gw={29} countdown="" />);
    expect(screen.getByText(/⚠ Your captain is on the bench/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Fix" }));
    expect(onFix).toHaveBeenCalledWith("captain");
  });

  it("once saved, lists exactly what to change in the FPL app before the deadline", () => {
    render(
      <ReviewStep rows={rows} onRow={() => {}} warnings={[]} onFix={() => {}} projected={68.4} delta={2.4} locked todo={["Transfer out Isak, bring in Solanke (free).", "Set Saka as captain and Palmer as vice."]} gw={29} countdown="1d 04:12:33" />,
    );
    expect(screen.getByText("GW29 plan saved")).toBeTruthy();
    expect(screen.getByText(/before the deadline \(1d 04:12:33\)/)).toBeTruthy();
    expect(screen.getByText("Transfer out Isak, bring in Solanke (free).")).toBeTruthy();
  });
});

describe("SavedStrip", () => {
  it("is one line: the GW, saved, and that an edit reopens it", () => {
    render(<SavedStrip gw={29} />);
    const strip = screen.getByRole("status");
    expect(strip.textContent).toContain("GW29 plan saved");
    expect(strip.textContent).toContain("any edit reopens it until the deadline");
    expect(screen.queryByRole("heading")).toBeNull();
  });
});

describe("RunPickCard", () => {
  it("offers a Run ZN Pick button when idle, shows the error, and a spinner while working", () => {
    const onRun = vi.fn();
    const { rerender } = render(<RunPickCard idle="Run ZN Pick to see your moves." working="Working…" loading={false} error={undefined} onRun={onRun} />);
    fireEvent.click(screen.getByRole("button", { name: "Run ZN Pick" }));
    expect(onRun).toHaveBeenCalledTimes(1);
    rerender(<RunPickCard idle="Run ZN Pick to see your moves." working="Working…" loading={false} error="502 from Fly" onRun={onRun} />);
    expect(screen.getByRole("alert").textContent).toContain("502 from Fly");
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    rerender(<RunPickCard idle="Run ZN Pick to see your moves." working="Working…" loading error={undefined} onRun={onRun} />);
    expect(screen.getByText("Working…")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("TransfersStep without options", () => {
  it("renders the run card so the step is never a dead end", () => {
    const onRun = vi.fn();
    render(<TransfersStep options={null} value={null} onPick={() => {}} onRun={onRun} />);
    fireEvent.click(screen.getByRole("button", { name: "Run ZN Pick" }));
    expect(onRun).toHaveBeenCalled();
  });
});

describe("TransfersStep before the first run (waits for a horizon click)", () => {
  const base = { options: null, value: null, onPick: () => {}, horizonGws: 3 };
  it("presses no horizon and shows no Run button: the horizon click is the run", () => {
    const onHorizonChange = vi.fn();
    const onRun = vi.fn();
    render(<TransfersStep {...base} onRun={onRun} onHorizonChange={onHorizonChange} />);
    for (const b of screen.getAllByRole("button", { name: /^\d GW$/ })) expect(b.getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByRole("button", { name: "Run ZN Pick" })).toBeNull();
    expect(screen.getByText(/Pick how many gameweeks/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "2 GW" }));
    expect(onHorizonChange).toHaveBeenCalledWith(2);
    expect(onRun).not.toHaveBeenCalled();
  });
  it("offers Try again after a failed run", () => {
    const onRun = vi.fn();
    render(<TransfersStep {...base} onRun={onRun} onHorizonChange={() => {}} error="Backend asleep" />);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRun).toHaveBeenCalled();
  });
});

describe("TransfersStep horizon control", () => {
  it("offers 1 / 2 / 3 / 5 GW horizons, marks the current one and reports a change", () => {
    const onHorizonChange = vi.fn();
    render(<TransfersStep options={tOpts} value={null} onPick={() => {}} horizonGws={3} onHorizonChange={onHorizonChange} />);
    const group = screen.getByRole("group", { name: /judge moves over/i });
    const one = within(group).getByRole("button", { name: "1 GW" });
    expect(within(group).getByRole("button", { name: "3 GW" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(one);
    expect(onHorizonChange).toHaveBeenCalledWith(1);
  });
  it("renders no control when the page gives no handler", () => {
    render(<TransfersStep options={tOpts} value={null} onPick={() => {}} />);
    expect(screen.queryByRole("group", { name: /judge moves over/i })).toBeNull();
  });
});
