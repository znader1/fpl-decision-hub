import { describe, expect, it } from "vitest";
import { edgeView, gapLine, multTag, playerNote } from "./headToHead";
import type { HeadToHeadPlayer } from "./fplAssistantApi";

const p = (my: number | null, their: number | null): HeadToHeadPlayer => ({
  id: 1, name: "Salah", pos: "MID", team: "LIV", xpts: 7, my_mult: my, their_mult: their, points: null,
});

describe("headToHead helpers", () => {
  it("tags only bench, captain and triple captain", () => {
    expect([multTag(0), multTag(1), multTag(2), multTag(3), multTag(null)]).toEqual(["Bench", null, "C", "TC", null]);
  });

  it("states the gap from your side", () => {
    expect(gapLine(12, "Top")).toBe("Top is 12 pts ahead of you.");
    expect(gapLine(-3, "Top")).toBe("You're 3 pts ahead of Top.");
    expect(gapLine(0, "Top")).toBe("You're level with Top.");
    expect(gapLine(null, "Top")).toBeNull();
  });

  it("names the side of an edge in words, not only colour", () => {
    expect(edgeView(4.04)).toEqual({ side: "you", text: "▲ You +4.0" });
    expect(edgeView(-2.5)).toEqual({ side: "them", text: "▼ Them +2.5" });
    expect(edgeView(0.01)).toEqual({ side: "even", text: "= Even" });
    expect(edgeView(-6, 0)).toEqual({ side: "them", text: "▼ Them +6" });
    expect(edgeView(null)).toEqual({ side: "none", text: "—" });
  });

  it("only notes a shared player when you use him differently", () => {
    expect(playerNote(p(2, 1), "same")).toBe("You C · Them XI");
    expect(playerNote(p(2, 2), "same")).toBe("Both C");
    expect(playerNote(p(1, 1), "same")).toBeNull();
    expect(playerNote(p(0, null), "mine")).toBe("Bench");
    expect(playerNote(p(null, 3), "theirs")).toBe("TC");
  });
});
