import { describe, expect, it } from "vitest";
import { isPlainPick, znPickKey, znPickKeyFor } from "./znPickCache";

const base = { entryId: 7, eventId: 15, horizonGws: 3, chipStrategy: "none" as const, includeTransfers: true, applyTransferCount: 0, prioritizeInjured: true };

describe("znPickCache", () => {
  it("keys a plain pick by entry, GW, horizon and the injured setting", () => {
    expect(znPickKeyFor(base)).toEqual(znPickKey(7, 15, 3, true));
    expect(znPickKeyFor({ ...base, prioritizeInjured: undefined })).toEqual(znPickKey(7, 15, 3, true));
    expect(znPickKeyFor({ ...base, prioritizeInjured: false })).toEqual(znPickKey(7, 15, 3, false));
  });

  it("never caches a chip draft, a pick without transfers or an applied step", () => {
    expect(isPlainPick({ ...base, chipStrategy: "wildcard" })).toBe(false);
    expect(isPlainPick({ ...base, chipStrategy: "bench_boost" })).toBe(false);
    expect(isPlainPick({ ...base, includeTransfers: false })).toBe(false);
    expect(isPlainPick({ ...base, applyTransferCount: 1 })).toBe(false);
    expect(znPickKeyFor({ ...base, chipStrategy: "free_hit" })).toBeNull();
  });
});
