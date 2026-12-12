import { describe, it, expect, beforeEach } from "vitest";
import { markPending, clearPending, getPendingMarker, isPending } from "./pending";

describe("pending sync", () => {
  beforeEach(() => localStorage.clear());

  it("marks and reads pending state", () => {
    expect(isPending()).toBe(false);
    markPending();
    expect(isPending()).toBe(true);
    clearPending();
    expect(isPending()).toBe(false);
  });
});

describe("pending marker", () => {
  beforeEach(() => localStorage.clear());

  it("keeps pending when a change happened after the marker was taken", () => {
    markPending();
    const marker = getPendingMarker();
    markPending();
    clearPending(marker);
    expect(isPending()).toBe(true);
  });

  it("clears pending when nothing changed since the marker was taken", () => {
    markPending();
    const marker = getPendingMarker();
    clearPending(marker);
    expect(isPending()).toBe(false);
  });
});
