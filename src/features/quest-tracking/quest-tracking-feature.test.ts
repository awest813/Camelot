import { describe, expect, it, vi } from "vitest";
import { Kernel } from "../../core/kernel";
import { QuestGraphEngine } from "../../framework/quests/quest-graph-engine";
import { ActorsKey, FastTravelKey, PlayerKey, QuestTrackHostKey, QuestTrackKey, QuestsKey } from "../services";
import { QuestTrackingFeature } from "./quest-tracking-feature";

function setup() {
  const k = new Kernel();
  const engine = new QuestGraphEngine([
    { id: "talk", name: "Parley", nodes: [{ id: "t", description: "Speak with the Guard", triggerType: "talk", targetId: "Guard", requiredCount: 1 }] },
    { id: "bounty", name: "Bandit Bounty", nodes: [{ id: "k", description: "Kill 3 bandits", triggerType: "kill", targetId: "Bandit", requiredCount: 3 }] },
  ]);
  const npc = (key: string, x: number, z: number) => ({ key, isDead: false, mesh: { isEnabled: () => true, position: { x, z } } });
  const actors = [npc("Guard", 0, 50), npc("Bandit_1", 80, 0)];
  const pointer: (string | null)[] = [];
  k.services.provide(QuestsKey, { engine, apply: vi.fn() });
  k.services.provide(ActorsKey, { all: () => actors } as never);
  k.services.provide(FastTravelKey, { isDiscovered: () => true, discover: () => true, places: () => [] });
  k.services.provide(PlayerKey, { position: () => ({ x: 0, z: 0 }), level: () => 1, heading: () => 0 });
  k.services.provide(QuestTrackHostKey, { showPointer: (t) => pointer.push(t), refreshLog: vi.fn(), targetOf: (key) => (key.startsWith("Bandit") ? "Bandit" : key.split("_")[0]) });
  k.install(new QuestTrackingFeature());
  const tick = () => k.phases.run("ui", 0.25);
  return { k, engine, pointer, tick, track: k.services.get(QuestTrackKey) };
}

describe("QuestTrackingFeature", () => {
  it("follows the newest active quest, points the way under the compass, and marks the map", () => {
    const t = setup();
    t.engine.activateQuest("talk");
    t.engine.activateQuest("bounty");
    t.tick();
    expect(t.track.tracked()).toBe("bounty");
    expect(t.pointer.at(-1)).toBe("◆ Kill 3 bandits · 80 m →");
    expect(t.track.markers()).toEqual([{ questId: "bounty", label: "Kill 3 bandits", x: 80, z: 0 }]);
  });

  it("follows what the player chose, and saves only that choice", () => {
    const t = setup();
    t.engine.activateQuest("talk");
    t.engine.activateQuest("bounty");
    t.k.events.emit("ui:questTrack", { questId: "talk" });
    t.tick();
    expect(t.pointer.at(-1)).toBe("◆ Speak with the Guard · 50 m ↑");
    t.k.events.emit("ui:questTrack", { questId: null });
    t.tick();
    expect(t.track.tracked(), "nothing chosen: the newest active again").toBe("bounty");
  });

  it("a finished quest hands over to the next; none left, the pointer goes", () => {
    const t = setup();
    t.engine.activateQuest("bounty");
    t.tick();
    t.engine.applyEvent({ type: "kill", targetId: "Bandit", amount: 3 });
    t.tick();
    expect(t.track.tracked()).toBeNull();
    expect(t.pointer.at(-1)).toBeNull();
  });
});
