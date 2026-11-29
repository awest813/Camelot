import { describe, expect, it } from "vitest";
import { bearingArrow, pointerText, questMarkers, type MarkerWorld } from "./quest-markers";
import type { QuestDefinition, QuestRuntimeState } from "../framework/quests/quest-types";

const world = (over: Partial<MarkerWorld> = {}): MarkerWorld => ({
  actors: [], places: [], player: { x: 0, z: 0 },
  targetOf: (key) => (key.startsWith("Bandit") ? "Bandit" : key.split("_")[0]),
  ...over,
});
const state = (nodes: Record<string, { active: boolean; completed?: boolean }>): QuestRuntimeState =>
  ({ status: "active", nodes: Object.fromEntries(Object.entries(nodes).map(([k, v]) => [k, { progress: 0, completed: false, ...v }])) }) as QuestRuntimeState;

const bounty: QuestDefinition = {
  id: "b", name: "Bandit Bounty", nodes: [
    { id: "kill", description: "Kill 3 bandits", triggerType: "kill", targetId: "Bandit", requiredCount: 3, nextNodeIds: ["proof"] },
    { id: "proof", description: "Pick up a token", triggerType: "pickup", targetId: "bandit_token", requiredCount: 1 },
  ],
};

describe("questMarkers", () => {
  it("marks the nearest foe the step wants, among those about", () => {
    const m = questMarkers("b", bounty, state({ kill: { active: true } }), undefined, world({
      actors: [{ key: "Bandit Archer_2", x: 50, z: 0 }, { key: "Bandit_1", x: 10, z: 0 }, { key: "Guard", x: 2, z: 0 }],
    }));
    expect(m).toEqual([{ questId: "b", label: "Kill 3 bandits", x: 10, z: 0 }]);
  });

  it("with no foe about, a known camp of theirs; a pickup has no mark", () => {
    const places = [{ id: "site_bandit-camp_4_2", name: "Bandit Camp", x: 300, z: 120 }, { id: "village_a", name: "Camcross", x: 5, z: 5 }];
    expect(questMarkers("b", bounty, state({ kill: { active: true } }), undefined, world({ places }))).toMatchObject([{ x: 300, z: 120 }]);
    expect(questMarkers("b", bounty, state({ kill: { active: false, completed: true }, proof: { active: true } }), undefined, world({ places }))).toEqual([]);
  });

  it("a job's steps: the camp to clear, then the village that pays", () => {
    const def: QuestDefinition = { id: "j", name: "Clear the Camp (Camcross)", nodes: [
      { id: "clear", description: "Clear Red Hollow", triggerType: "custom", targetId: "cleared:site_bandit-camp_4_2", requiredCount: 1 },
      { id: "report", description: "Return to Camcross for your pay", triggerType: "custom", targetId: "report:j", requiredCount: 1 },
    ] };
    const places = [{ id: "site_bandit-camp_4_2", name: "Red Hollow", x: 300, z: 120 }, { id: "village_a", name: "Camcross", x: 5, z: 5 }];
    const radiant = { templateId: "clear_camp", vars: { place: "Camcross", camp: "Red Hollow", landmark: "site_bandit-camp_4_2" } };
    expect(questMarkers("j", def, state({ clear: { active: true } }), radiant, world({ places }))).toMatchObject([{ label: "Clear Red Hollow", x: 300 }]);
    expect(questMarkers("j", def, state({ report: { active: true } }), radiant, world({ places }))).toMatchObject([{ label: "Return to Camcross for your pay", x: 5 }]);
  });

  it("an inactive quest marks nothing", () => {
    expect(questMarkers("b", bounty, { ...state({ kill: { active: true } }), status: "completed" }, undefined, world({ actors: [{ key: "Bandit_1", x: 1, z: 1 }] }))).toEqual([]);
  });
});

describe("pointer", () => {
  it("points the way relative to where the player faces", () => {
    expect(bearingArrow(0)).toBe("↑");
    expect(bearingArrow(Math.PI / 2)).toBe("→");
    expect(bearingArrow(-Math.PI / 2)).toBe("←");
    expect(bearingArrow(Math.PI)).toBe("↓");
    const m = { questId: "b", label: "Kill 3 bandits", x: 100, z: 0 };
    expect(pointerText(m, { x: 0, z: 0 }, 0)).toBe("◆ Kill 3 bandits · 100 m →"); // east, facing north
    expect(pointerText(m, { x: 0, z: 0 }, Math.PI / 2)).toBe("◆ Kill 3 bandits · 100 m ↑"); // facing east
    expect(pointerText(m, { x: 98, z: 0 }, 0)).toBe("◆ Kill 3 bandits · here");
  });
});
