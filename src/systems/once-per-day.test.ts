import { describe, it, expect } from "vitest";
import { OncePerDay } from "./once-per-day";

describe("OncePerDay", () => {
  it("once per key per game day", () => {
    const once = new OncePerDay();
    expect(once.take("Smith", 60)).toBe(true);
    expect(once.take("Smith", 600), "same day").toBe(false);
    expect(once.take("Baker", 600), "another key").toBe(true);
    expect(once.take("Smith", 24 * 60 + 5), "next day").toBe(true);
  });
});

describe("OncePerDay — saved", () => {
  it("a reload on the same day keeps the turn taken", () => {
    const a = new OncePerDay();
    expect(a.take("smith", 60)).toBe(true);
    const b = new OncePerDay();
    b.load(JSON.parse(JSON.stringify(a.toJSON())));
    expect(b.take("smith", 120)).toBe(false);
    expect(b.take("smith", 24 * 60 + 5)).toBe(true);
    b.load("junk");
    expect(b.take("smith", 120)).toBe(true);
  });
});
