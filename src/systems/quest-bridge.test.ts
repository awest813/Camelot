import { describe, expect, it, vi } from "vitest";
import { FrameworkRuntime } from "../framework/runtime/framework-runtime";
import { frameworkBaseContent } from "../framework/content/base-content";
import { STARTER_QUESTS } from "../content/starting-area";
import { QuestBridge } from "./quest-bridge";
import { GameEventBus } from "./event-bus";

function setup(carried: Record<string, number> = {}) {
  const fw = new FrameworkRuntime({ ...frameworkBaseContent, quests: [...frameworkBaseContent.quests, ...STARTER_QUESTS] });
  const notes: string[] = [];
  const xp: number[] = [];
  const pack = { count: (id: string) => carried[id] ?? 0, addGold: vi.fn(), give: vi.fn() };
  const bridge = new QuestBridge({
    framework: () => fw, refreshLog: vi.fn(), events: () => new GameEventBus(), pack: pack as never,
    addXp: (n) => xp.push(n), addFame: vi.fn(), notify: (t) => notes.push(t), markDirty: vi.fn(),
  });
  fw.setDialogueHostHooks({ onDialogueQuest: (c) => bridge.fromDialogue(c) });
  return { fw, bridge, notes, xp, carried };
}

describe("QuestBridge", () => {
  it("a quest finished in conversation pays its rewards, like any other", () => {
    const t = setup();
    t.fw.questEngine.activateQuest("quest_guard_resolution");
    const session = t.fw.createDialogueSession("guard_intro");
    session.choose("friendly_greeting");
    session.choose("accept_job"); // "I'll handle it."
    expect(t.fw.questEngine.getQuestState("quest_guard_resolution")!.nodes.talk_to_guard.completed).toBe(true);
    t.bridge.apply("kill", "RuinGuard");
    expect(t.fw.questEngine.getQuestStatus("quest_guard_resolution")).toBe("completed");
    expect(t.xp).toContain(100);
    expect(t.notes.some((n) => /Quest Complete: Guard Resolution/.test(n))).toBe(true);
  });

  it("what the player already carries counts toward a 'pick up' step when it opens", () => {
    const t = setup({ bandit_token: 2 });
    t.fw.questEngine.activateQuest("quest_bandit_bounty");
    for (let i = 0; i < 3; i++) t.bridge.apply("kill", "Bandit");
    expect(t.fw.questEngine.getQuestStatus("quest_bandit_bounty")).toBe("completed");
  });

  it("a health potion bought counts for A Draught in Reserve", () => {
    const t = setup();
    t.fw.questEngine.activateQuest("quest_collect_potions");
    t.carried.potion_hp_01 = 1;
    t.bridge.creditCarried();
    expect(t.fw.questEngine.getQuestStatus("quest_collect_potions")).toBe("completed");
  });

  it("a story quest says how it's going, and what comes next", () => {
    const t = setup();
    t.fw.questEngine.activateQuest("quest_bandit_bounty");
    t.bridge.apply("kill", "Bandit");
    expect(t.notes.at(-1)).toMatch(/Bandit Bounty: .*\(1\/3\)/);
    t.bridge.apply("kill", "Bandit");
    t.bridge.apply("kill", "Bandit");
    expect(t.notes.some((n) => /Bandit Bounty: Pick up a bandit token/.test(n))).toBe(true);
  });
});
