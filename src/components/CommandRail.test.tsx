// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { CommandRail } from "./CommandRail";
import type { WeekDecision } from "@/lib/weekDecisions";

afterEach(cleanup);

const decisions: WeekDecision[] = [
  { key: "transfers", label: "Transfers", value: "Run ZN Pick", done: false },
  { key: "captain", label: "Captain", value: "—", done: false },
  { key: "bench", label: "Bench order", value: "—", done: false },
  { key: "chip", label: "Chip", value: "—", done: true },
];

const params = {
  entryId: 588004,
  onEntryIdSubmit: vi.fn(async () => null),
  horizonGws: 3,
  onHorizonGwsChange: vi.fn(),
  chipStrategy: "none" as const,
  onOpenChipStep: vi.fn(),
  differential: false,
  onDifferentialChange: vi.fn(),
  prioritizeInjured: true,
  onPrioritizeInjuredChange: vi.fn(),
  canRecommend: true,
  isRecommending: false,
  onRecommend: vi.fn(),
};

describe("CommandRail", () => {
  it("stacks the checklist, the projected card and a collapsed Parameters section", () => {
    render(<CommandRail decisions={decisions} gw={29} projected={66} parameters={params} />);
    expect(screen.getByText("1 of 4 decisions made")).toBeTruthy();
    expect(screen.getByText("Projected GW29")).toBeTruthy();
    expect(screen.queryByLabelText("Team Entry ID")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /parameters/i }));
    expect(screen.getByLabelText("Team Entry ID")).toBeTruthy();
  });

  it("shows the chip read-only and sends the change to the Chip step", () => {
    const onOpenChipStep = vi.fn();
    render(<CommandRail decisions={decisions} gw={29} projected={66} parameters={{ ...params, chipStrategy: "bench_boost", onOpenChipStep }} />);
    fireEvent.click(screen.getByRole("button", { name: /parameters/i }));
    expect(screen.getByTestId("chip-summary").textContent).toContain("Bench Boost");
    expect(screen.queryByRole("combobox", { name: /chip/i })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /change in the chip step/i }));
    expect(onOpenChipStep).toHaveBeenCalledTimes(1);
  });

  it("shows the plan's chip over the strategy (Bench Boost never changes the strategy)", () => {
    render(<CommandRail decisions={decisions} gw={29} projected={66} parameters={{ ...params, planChip: "triple_captain" }} />);
    fireEvent.click(screen.getByRole("button", { name: /parameters/i }));
    expect(screen.getByTestId("chip-summary").textContent).toContain("Triple Captain");
  });

  it("has no Transfer suggestions switch (the Transfers step needs the advice)", () => {
    render(<CommandRail decisions={decisions} gw={29} projected={66} parameters={params} />);
    fireEvent.click(screen.getByRole("button", { name: /parameters/i }));
    expect(screen.queryByText(/transfer suggestions/i)).toBeNull();
  });

  it("switches team only on Enter or blur, never per keystroke, and shows the error", async () => {
    const onEntryIdSubmit = vi.fn(async (raw: string) => (raw === "12" ? "Couldn't find a team with that ID." : null));
    render(<CommandRail decisions={decisions} gw={29} projected={66} parameters={{ ...params, onEntryIdSubmit }} />);
    fireEvent.click(screen.getByRole("button", { name: /parameters/i }));
    const box = screen.getByLabelText("Team Entry ID");
    fireEvent.change(box, { target: { value: "1" } });
    fireEvent.change(box, { target: { value: "12" } });
    expect(onEntryIdSubmit).not.toHaveBeenCalled();
    fireEvent.keyDown(box, { key: "Enter" });
    expect(onEntryIdSubmit).toHaveBeenCalledWith("12");
    expect(await screen.findByRole("alert")).toBeTruthy();
    // Leaving the box on the id already in use asks nothing.
    fireEvent.change(box, { target: { value: "588004" } });
    fireEvent.blur(box);
    expect(onEntryIdSubmit).toHaveBeenCalledTimes(1);
  });
});
