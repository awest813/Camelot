import { describe, expect, it } from "vitest";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { FallGuard } from "./fall-guard";

describe("FallGuard", () => {
  it("sets a player who fell out of the world back on their last steady footing", () => {
    const g = new FallGuard();
    const at = new Vector3(10, 2, 10);
    for (let t = 0; t < 3; t++) g.update(1, at); // standing: footing kept
    at.set(12, -40, 11);
    expect(g.update(0.016, at)).toBe(true);
    expect(at.x).toBe(10);
    expect(at.y).toBeCloseTo(3);
  });

  it("far from that footing (after a journey), drops them in above where they are", () => {
    const g = new FallGuard();
    const at = new Vector3(0, 2, 0);
    for (let t = 0; t < 3; t++) g.update(1, at);
    at.set(900, -40, 900);
    g.update(0.016, at);
    expect([at.x, at.z]).toEqual([900, 900]);
    expect(at.y).toBeGreaterThan(20);
  });

  it("falling isn't footing", () => {
    const g = new FallGuard();
    const at = new Vector3(5, 2, 5);
    g.update(1, at); g.update(1, at);
    at.y = -5; g.update(1, at); at.y = -15; g.update(1, at);
    at.y = -35;
    g.update(0.016, at);
    expect(at.y).toBeCloseTo(3);
  });
});
