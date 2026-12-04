import { describe, expect, it } from "vitest";
import { availabilityBadge } from "./availabilityBadge";

describe("availabilityBadge", () => {
  it("turns the backend's availability alert into a word or a percentage", () => {
    expect(availabilityBadge([{ category: "availability", text: "Chance of playing next round is 75%." }])).toBe("75%");
    expect(availabilityBadge([{ category: "availability", text: "Availability risk (d)." }])).toBe("Doubt");
    expect(availabilityBadge([{ category: "availability", text: "Availability risk (i)." }])).toBe("Out");
    expect(availabilityBadge([{ category: "availability", text: "Availability risk (s)." }])).toBe("Ban");
  });
  it("is null without an availability alert", () => {
    expect(availabilityBadge([{ category: "blank", text: "Blank gameweek in GW30." }])).toBeNull();
    expect(availabilityBadge(undefined)).toBeNull();
  });
});
