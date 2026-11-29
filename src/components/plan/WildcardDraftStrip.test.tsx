// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { WildcardDraftStrip } from "./WildcardDraftStrip";

afterEach(cleanup);

describe("WildcardDraftStrip", () => {
  it("names the draft on the pitch, its preset and how many players are new", () => {
    const onSeeChanges = vi.fn();
    render(<WildcardDraftStrip state="ready" preset="gems" changes={12} onSeeChanges={onSeeChanges} />);
    expect(screen.getByText("The pitch shows your wildcard draft")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("Gems squad");
    expect(screen.getByRole("status").textContent).toContain("12 of 15 new");
    fireEvent.click(screen.getByRole("button", { name: "See the changes" }));
    expect(onSeeChanges).toHaveBeenCalledOnce();
    expect(screen.getByText("Compare squads").closest("a")?.getAttribute("href")).toBe("/app/wildcard");
  });

  it("says the pitch is still the current squad while the draft builds", () => {
    render(<WildcardDraftStrip state="building" preset="balanced" />);
    expect(screen.getByText("Building your wildcard draft…")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("current squad");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("offers to build the draft when none came back, with the error", () => {
    const onBuild = vi.fn();
    render(<WildcardDraftStrip state="missing" preset="balanced" error="Timed out" onBuild={onBuild} />);
    expect(screen.getByRole("status").textContent).toContain("Timed out");
    fireEvent.click(screen.getByRole("button", { name: "Build the draft" }));
    expect(onBuild).toHaveBeenCalledOnce();
  });
});
