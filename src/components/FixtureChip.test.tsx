// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { FixtureChip } from "./FixtureChip";

afterEach(cleanup);

describe("FixtureChip", () => {
  it("writes opponent, venue and the difficulty as a word, not colour alone", () => {
    render(<FixtureChip opponent="BOU" isHome difficulty={2} />);
    const chip = screen.getByLabelText("BOU (H) Easy");
    expect(chip.textContent).toBe("BOU (H) Easy");
    expect(chip.className).toContain("fdr-2");
    expect(chip.getAttribute("title")).toBe("BOU (H) Easy fixture (difficulty 2 of 5)");
  });
  it("labels 3 Medium and 4–5 Hard, and rings hard fixtures", () => {
    render(<FixtureChip opponent="LIV" isHome={false} difficulty={3} />);
    expect(screen.getByLabelText("LIV (A) Medium")).toBeTruthy();
    cleanup();
    render(<FixtureChip opponent="MCI" isHome={false} difficulty={5} />);
    expect(screen.getByLabelText("MCI (A) Hard").className).toContain("ring-1");
  });
  it("appends the extra-fixture count and falls back to a raw label", () => {
    render(<FixtureChip opponent="WOL" isHome={false} difficulty={4} extraCount={1} />);
    expect(screen.getByLabelText("WOL (A) +1 Hard")).toBeTruthy();
    cleanup();
    render(<FixtureChip label="BHA (H)" />);
    expect(screen.getByText("BHA (H)").className).toContain("muted");
  });
  it("compact mode hides the word below sm but keeps it in the accessible name", () => {
    render(<FixtureChip opponent="FUL" isHome difficulty={4} compact />);
    const chip = screen.getByLabelText("FUL (H) Hard");
    expect(chip.querySelector("span")?.className).toContain("hidden sm:inline");
  });
});
