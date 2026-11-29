import { describe, expect, it } from "vitest";
import { companionLost } from "./companion-body";

describe("companionLost", () => {
  it("left far behind, or fallen far below, it catches up; close by, it walks", () => {
    const player = { x: 0, y: 2, z: 0 };
    expect(companionLost({ x: 5, y: 1, z: 5 }, player)).toBe(false);
    expect(companionLost({ x: 100, y: 1, z: 0 }, player)).toBe(true);
    expect(companionLost({ x: 5, y: -40, z: 5 }, player), "fell through the world, near on the map").toBe(true);
  });
});
