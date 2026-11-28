import { describe, it, expect, vi } from "vitest";
import { DialogueEngine } from "./dialogue-engine";
import { DialogueContext } from "./dialogue-types";

const makeContext = (overrides?: Partial<{
  flags: Record<string, boolean>;
  rep: number;
  invCount: number;
  skillLevel: number;
  activatedQuests: string[];
  consumedItems: Array<{ itemId: string; quantity: number }>;
  givenItems: Array<{ itemId: string; quantity: number }>;
}>): DialogueContext & { flags: Record<string, boolean>; rep: number } => {
  const state = {
    flags: { accepted: false, ...(overrides?.flags ?? {}) },
    rep: overrides?.rep ?? 0,
    questStatus: "active" as const,
    invCount: overrides?.invCount ?? 0,
    skillLevel: overrides?.skillLevel ?? 0,
    activatedQuests: overrides?.activatedQuests ?? [],
    failedQuests: [] as string[],
    consumedItems: overrides?.consumedItems ?? [],
    givenItems: overrides?.givenItems ?? [],
    emitEvent: vi.fn(),
  };

  return {
    flags: state.flags,
    rep: state.rep,
    getFlag: (flag) => Boolean(state.flags[flag]),
    setFlag: (flag, value) => {
      state.flags[flag] = value;
    },
    getFactionReputation: () => state.rep,
    adjustFactionReputation: (_factionId, amount) => {
      state.rep += amount;
    },
    getQuestStatus: () => state.questStatus,
    getInventoryCount: () => state.invCount,
    emitEvent: state.emitEvent,
    getSkillLevel: () => state.skillLevel,
    activateQuest: (questId) => { state.activatedQuests.push(questId); },
    failQuest: (questId) => { (state.failedQuests as string[]).push(questId); },
    consumeItem: (itemId, quantity) => {
      state.consumedItems.push({ itemId, quantity });
      return true;
    },
    giveItem: (itemId, quantity) => { state.givenItems.push({ itemId, quantity }); },
    _state: state,
  } as unknown as DialogueContext & { flags: Record<string, boolean>; rep: number };
};

describe("DialogueEngine", () => {
  it("hasDialogue returns whether an id is registered", () => {
    const engine = new DialogueEngine([
      { id: "a", startNodeId: "n1", nodes: [{ id: "n1", speaker: "X", text: "Hi", choices: [] }] },
    ]);
    expect(engine.hasDialogue("a")).toBe(true);
    expect(engine.hasDialogue("missing")).toBe(false);
  });

  it("evaluates conditions and applies effects while traversing nodes", () => {
    const engine = new DialogueEngine([
      {
        id: "intro",
        startNodeId: "start",
        nodes: [
          {
            id: "start",
            speaker: "Guard",
            text: "Need something?",
            choices: [
              {
                id: "locked",
                text: "Special option",
                conditions: [{ type: "faction_min", factionId: "guard", min: 10 }],
                nextNodeId: "end",
              },
              {
                id: "accept",
                text: "I can help.",
                effects: [
                  { type: "set_flag", flag: "accepted", value: true },
                  { type: "faction_delta", factionId: "guard", amount: 5 },
                  { type: "emit_event", eventId: "quest:talk:Guard" },
                ],
                nextNodeId: "end",
              },
            ],
          },
          {
            id: "end",
            speaker: "Guard",
            text: "Good. Return when done.",
            choices: [{ id: "bye", text: "Bye", endsDialogue: true }],
          },
        ],
      },
    ]);

    const ctx = makeContext();
    const session = engine.createSession("intro", ctx);
    const startNode = session.getCurrentNode();
    expect(startNode?.choices.find((choice) => choice.id === "locked")?.isAvailable).toBe(false);

    const accepted = session.choose("accept");
    expect(accepted.success).toBe(true);
    expect(ctx.getFlag("accepted")).toBe(true);
    expect(ctx.getFactionReputation("guard")).toBe(5);

    const done = session.choose("bye");
    expect(done.success).toBe(true);
    expect(done.isComplete).toBe(true);
  });

  it("rejects unavailable choices", () => {
    const engine = new DialogueEngine([
      {
        id: "intro",
        startNodeId: "start",
        nodes: [
          {
            id: "start",
            speaker: "Guard",
            text: "No entry.",
            choices: [
              {
                id: "guarded",
                text: "Pass through.",
                conditions: [{ type: "flag", flag: "gate_open", equals: true }],
                endsDialogue: true,
              },
            ],
          },
        ],
      },
    ]);

    const session = engine.createSession("intro", makeContext());
    const result = session.choose("guarded");
    expect(result.success).toBe(false);
    expect(result.message).toContain("blocked");
  });

  it("blocks a choice when skill_min condition is not met", () => {
    const engine = new DialogueEngine([
      {
        id: "skill_check",
        startNodeId: "start",
        nodes: [
          {
            id: "start",
            speaker: "Sage",
            text: "Can you decipher this rune?",
            choices: [
              {
                id: "try_rune",
                text: "Let me try.",
                conditions: [{ type: "skill_min", skillId: "arcana", min: 3 }],
                endsDialogue: true,
              },
              {
                id: "decline",
                text: "Not today.",
                endsDialogue: true,
              },
            ],
          },
        ],
      },
    ]);

    const ctx = makeContext({ skillLevel: 1 });
    const session = engine.createSession("skill_check", ctx);
    const node = session.getCurrentNode();
    expect(node?.choices.find((c) => c.id === "try_rune")?.isAvailable).toBe(false);
    expect(node?.choices.find((c) => c.id === "decline")?.isAvailable).toBe(true);
  });

  it("allows a choice when skill_min condition is met", () => {
    const engine = new DialogueEngine([
      {
        id: "skill_check",
        startNodeId: "start",
        nodes: [
          {
            id: "start",
            speaker: "Sage",
            text: "Can you decipher this rune?",
            choices: [
              {
                id: "try_rune",
                text: "Let me try.",
                conditions: [{ type: "skill_min", skillId: "arcana", min: 3 }],
                endsDialogue: true,
              },
            ],
          },
        ],
      },
    ]);

    const ctx = makeContext({ skillLevel: 5 });
    const session = engine.createSession("skill_check", ctx);
    const result = session.choose("try_rune");
    expect(result.success).toBe(true);
  });

  it("activate_quest effect calls activateQuest on context", () => {
    const engine = new DialogueEngine([
      {
        id: "quest_start",
        startNodeId: "start",
        nodes: [
          {
            id: "start",
            speaker: "Elder",
            text: "I have a task for you.",
            choices: [
              {
                id: "accept",
                text: "I accept.",
                effects: [{ type: "activate_quest", questId: "q_elder_task" }],
                endsDialogue: true,
              },
            ],
          },
        ],
      },
    ]);

    const ctx = makeContext();
    const session = engine.createSession("quest_start", ctx);
    session.choose("accept");

    const state = (ctx as unknown as { _state: { activatedQuests: string[] } })._state;
    expect(state.activatedQuests).toContain("q_elder_task");
  });

  it("fail_quest effect calls failQuest on context", () => {
    const engine = new DialogueEngine([
      {
        id: "quest_fail",
        startNodeId: "start",
        nodes: [
          {
            id: "start",
            speaker: "Elder",
            text: "You have failed me.",
            choices: [
              {
                id: "accept_fate",
                text: "I understand.",
                effects: [{ type: "fail_quest", questId: "q_elder_task" }],
                endsDialogue: true,
              },
            ],
          },
        ],
      },
    ]);

    const ctx = makeContext();
    const session = engine.createSession("quest_fail", ctx);
    session.choose("accept_fate");

    const state = (ctx as unknown as { _state: { failedQuests: string[] } })._state;
    expect(state.failedQuests).toContain("q_elder_task");
  });

  it("consume_item effect calls consumeItem on context", () => {
    const engine = new DialogueEngine([
      {
        id: "trade",
        startNodeId: "start",
        nodes: [
          {
            id: "start",
            speaker: "Merchant",
            text: "That'll cost you a gem.",
            choices: [
              {
                id: "pay",
                text: "Here you go.",
                conditions: [{ type: "has_item", itemId: "gem", minQuantity: 1 }],
                effects: [{ type: "consume_item", itemId: "gem", quantity: 1 }],
                endsDialogue: true,
              },
            ],
          },
        ],
      },
    ]);

    const ctx = makeContext({ invCount: 2 });
    const session = engine.createSession("trade", ctx);
    session.choose("pay");

    const state = (ctx as unknown as { _state: { consumedItems: Array<{ itemId: string; quantity: number }> } })._state;
    expect(state.consumedItems).toEqual([{ itemId: "gem", quantity: 1 }]);
  });

  it("give_item effect calls giveItem on context", () => {
    const engine = new DialogueEngine([
      {
        id: "reward",
        startNodeId: "start",
        nodes: [
          {
            id: "start",
            speaker: "Captain",
            text: "Well done! Take this.",
            choices: [
              {
                id: "accept_reward",
                text: "Thank you.",
                effects: [{ type: "give_item", itemId: "health_potion", quantity: 2 }],
                endsDialogue: true,
              },
            ],
          },
        ],
      },
    ]);

    const ctx = makeContext();
    const session = engine.createSession("reward", ctx);
    session.choose("accept_reward");

    const state = (ctx as unknown as { _state: { givenItems: Array<{ itemId: string; quantity: number }> } })._state;
    expect(state.givenItems).toEqual([{ itemId: "health_potion", quantity: 2 }]);
  });

  // ── random_chance condition ─────────────────────────────────────────────────

  it("random_chance rolls from the host's random source when it gives one", () => {
    const def = {
      id: "coin", startNodeId: "start",
      nodes: [{ id: "start", speaker: "Gambler", text: "Heads?", choices: [
        { id: "win", text: "Win.", conditions: [{ type: "random_chance" as const, chance: 0.5 }], endsDialogue: true },
      ] }],
    };
    const low = new DialogueEngine([def]).createSession("coin", { ...makeContext(), random: () => 0.1 });
    const high = new DialogueEngine([def]).createSession("coin", { ...makeContext(), random: () => 0.9 });
    expect(low.getCurrentNode()?.choices.find(c => c.id === "win")?.isAvailable).toBe(true);
    expect(high.getCurrentNode()?.choices.find(c => c.id === "win")?.isAvailable).toBe(false);
  });

  it("random_chance: always blocks when chance is 0", () => {
    const engine = new DialogueEngine([
      {
        id: "luck",
        startNodeId: "start",
        nodes: [
          {
            id: "start",
            speaker: "Gambler",
            text: "Try your luck.",
            choices: [
              {
                id: "impossible",
                text: "Never wins.",
                conditions: [{ type: "random_chance", chance: 0 }],
                endsDialogue: true,
              },
            ],
          },
        ],
      },
    ]);
    const session = engine.createSession("luck", makeContext());
    // Evaluate many times — should always be unavailable at chance=0
    for (let i = 0; i < 20; i++) {
      const node = session.getCurrentNode();
      expect(node?.choices.find(c => c.id === "impossible")?.isAvailable).toBe(false);
    }
  });

  it("random_chance: always succeeds when chance is 1", () => {
    const engine = new DialogueEngine([
      {
        id: "luck",
        startNodeId: "start",
        nodes: [
          {
            id: "start",
            speaker: "Gambler",
            text: "Try your luck.",
            choices: [
              {
                id: "certain",
                text: "Always wins.",
                conditions: [{ type: "random_chance", chance: 1 }],
                endsDialogue: true,
              },
            ],
          },
        ],
      },
    ]);
    const session = engine.createSession("luck", makeContext());
    const result = session.choose("certain");
    expect(result.success).toBe(true);
  });

  it("random_chance: clamps out-of-range values (chance > 1 treated as 1)", () => {
    // Math.random() is always [0,1), so Math.random() < 2 is always true
    // and Math.random() < -1 is always false. The engine clamps to [0,1].
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    const engine = new DialogueEngine([
      {
        id: "luck",
        startNodeId: "start",
        nodes: [
          {
            id: "start",
            speaker: "Gambler",
            text: "Try your luck.",
            choices: [
              {
                id: "over",
                text: "Over 1.",
                conditions: [{ type: "random_chance", chance: 2 }],
                endsDialogue: true,
              },
              {
                id: "negative",
                text: "Below 0.",
                conditions: [{ type: "random_chance", chance: -1 }],
                endsDialogue: true,
              },
            ],
          },
        ],
      },
    ]);
    const session = engine.createSession("luck", makeContext());
    const node = session.getCurrentNode();
    // chance=2 clamped to 1 → always true; 0.5 < 1 = true
    expect(node?.choices.find(c => c.id === "over")?.isAvailable).toBe(true);
    // chance=-1 clamped to 0 → always false; 0.5 < 0 = false
    expect(node?.choices.find(c => c.id === "negative")?.isAvailable).toBe(false);
    vi.restoreAllMocks();
  });

  it("random_chance: rolls once per visit, so what's shown is what you get", () => {
    vi.spyOn(Math, "random").mockReturnValueOnce(0.3).mockReturnValueOnce(0.8);
    const engine = new DialogueEngine([
      {
        id: "luck",
        startNodeId: "start",
        nodes: [
          {
            id: "start",
            speaker: "Gambler",
            text: "Try your luck.",
            choices: [
              {
                id: "risky",
                text: "50/50 shot.",
                conditions: [{ type: "random_chance", chance: 0.5 }],
                endsDialogue: true,
              },
            ],
          },
        ],
      },
    ]);
    const session = engine.createSession("luck", makeContext());

    // First call: Math.random() = 0.3 → 0.3 < 0.5 → available
    const node1 = session.getCurrentNode();
    expect(node1?.choices.find(c => c.id === "risky")?.isAvailable).toBe(true);

    // Re-rendering the same visit doesn't re-roll (no flicker)…
    const node2 = session.getCurrentNode();
    expect(node2?.choices.find(c => c.id === "risky")?.isAvailable).toBe(true);
    // …and picking it uses the same roll.
    expect(session.choose("risky").success).toBe(true);
    expect(Math.random).toHaveBeenCalledTimes(1);

    vi.restoreAllMocks();
  });

  it("explains why a choice is locked in player terms", async () => {
    const { describeUnmet } = await import("./dialogue-engine");
    expect(describeUnmet({ type: "has_item", itemId: "gold_coins", minQuantity: 10 })).toBe("needs 10 gold coins");
    expect(describeUnmet({ type: "skill_min", skillId: "speechcraft", min: 40 })).toBe("needs speechcraft 40");
    expect(describeUnmet({ type: "faction_min", factionId: "village_guard", min: 20 })).toBe("needs standing 20 with village guard");
    const engine = new DialogueEngine([{
      id: "inn", startNodeId: "start",
      nodes: [{ id: "start", speaker: "Innkeeper", text: "A room?", choices: [
        { id: "pay", text: "Here you go.", conditions: [{ type: "has_item", itemId: "gold_coins", minQuantity: 10 }], endsDialogue: true },
      ] }],
    }]);
    const view = engine.createSession("inn", makeContext()).getCurrentNode()!;
    expect(view.choices[0]).toMatchObject({ isAvailable: false, blockedBy: "needs 10 gold coins" });
  });
});

describe("DialogueEngine — lines that fit the moment", () => {
  const greeting: import("./dialogue-types").DialogueDefinition = {
    id: "inn",
    startNodeId: "greet",
    nodes: [{
      id: "greet", speaker: "Innkeeper", text: "Welcome, traveler.",
      variants: [
        { conditions: [{ type: "has_bounty", equals: true }], text: "Keep your voice down, {player}." },
        { conditions: [{ type: "met_before", equals: true }, { type: "time_of_day", is: "night" }], text: "Still up, {player}?" },
        { conditions: [{ type: "weather", is: "rain" }], text: "Shake off the rain." },
        { conditions: [{ type: "met_before", equals: true }], text: "{Welcome back|Good to see you}, {player}. Good {timeOfDay}." },
      ],
      choices: [
        { id: "stay", text: "A room, please.", endsDialogue: true },
        { id: "lie_low", text: "Hide me.", endsDialogue: true, conditions: [{ type: "has_bounty", equals: true }] },
      ],
    }],
  };
  const talk = (world: Partial<import("./dialogue-types").DialogueWorld>, metBefore: boolean, roll = 0) => {
    const ctx = { ...makeContext(), metBefore, random: () => roll, world: () => ({ timeOfDay: "day", weather: "clear", hasBounty: false, playerName: "Gawain", speakerName: "Innkeeper", ...world }) };
    return new DialogueEngine([greeting]).createSession("inn", ctx as never).getCurrentNode()!;
  };

  it("the first line whose conditions hold is said; else the node's own", () => {
    expect(talk({}, false).text).toBe("Welcome, traveler.");
    expect(talk({ hasBounty: true }, true).text).toBe("Keep your voice down, Gawain.");
    expect(talk({ timeOfDay: "night" }, true).text).toBe("Still up, Gawain?");
    expect(talk({ weather: "rain" }, false).text).toBe("Shake off the rain.");
  });

  it("{a|b} picks one (from the host's rolls); {player} and {timeOfDay} fill in", () => {
    expect(talk({}, true, 0).text).toBe("Welcome back, Gawain. Good afternoon.");
    expect(talk({ timeOfDay: "morning" }, true, 0.99).text).toBe("Good to see you, Gawain. Good morning.");
  });

  it("a choice gated on the moment isn't offered when it doesn't hold", () => {
    expect(talk({}, false).choices.map((c) => c.id)).toEqual(["stay"]);
    expect(talk({ hasBounty: true }, false).choices.map((c) => c.id)).toEqual(["stay", "lie_low"]);
  });
});

describe("speakerContext — they remember you", () => {
  it("the first talk is a first meeting; after it, met before", async () => {
    const { speakerContext, timeOfDayOf } = await import("./dialogue-world");
    const flags = new Map<string, boolean>();
    const store = { getFlag: (f: string) => flags.get(f) ?? false, setFlag: (f: string, v: boolean) => { flags.set(f, v); } };
    const now = () => ({ hour: 21, weather: "clear", hasBounty: false, playerName: "Gawain" });
    expect(speakerContext(store, "Innkeeper_3", now).metBefore).toBe(false);
    const second = speakerContext(store, "Innkeeper_3", now);
    expect(second.metBefore).toBe(true);
    expect(second.world!().timeOfDay).toBe("evening");
    expect(second.world!().speakerName).toBe("Innkeeper");
    expect(speakerContext(store, "Smith_4", now).metBefore, "someone else hasn't met you").toBe(false);
    expect([timeOfDayOf(6), timeOfDayOf(12), timeOfDayOf(19), timeOfDayOf(2)]).toEqual(["morning", "day", "evening", "night"]);
  });
});
