import { describe, expect, it } from "vitest";
import { AIState } from "../entities/npc";
import { inFight } from "./fight-check";

const npc = (aiState: AIState, x: number, isDead = false) => ({ isDead, aiState, mesh: { position: { x, z: 0 } } });

describe("inFight", () => {
  it("someone near chasing or attacking is a fight; the merely alert, the far and the dead aren't", () => {
    const at = { x: 0, z: 0 };
    expect(inFight([npc(AIState.CHASE, 20)], at)).toBe(true);
    expect(inFight([npc(AIState.ATTACK, 5)], at)).toBe(true);
    expect(inFight([npc(AIState.ALERT, 5), npc(AIState.INVESTIGATE, 5)], at)).toBe(false);
    expect(inFight([npc(AIState.CHASE, 500)], at)).toBe(false);
    expect(inFight([npc(AIState.CHASE, 5, true)], at)).toBe(false);
  });
});
