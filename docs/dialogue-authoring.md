# Writing dialogue

Conversations are data: `src/framework/content/base-content.ts` (and mod bundles) hold
`dialogues`, each a set of nodes the engine (`src/framework/dialogue/dialogue-engine.ts`)
walks. Which NPC speaks which dialogue comes from its archetype's `dialogueId` (or, for
NPCs without one, `src/systems/dialogue-npc-resolve.ts`).

```ts
{
  id: "innkeeper_intro",
  startNodeId: "greet",
  nodes: [{
    id: "greet",
    speaker: "Innkeeper",              // the box shows the NPC's own name, not this
    text: "Welcome to the Broken Lantern. What'll it be?",
    variants: [                        // said instead: the first whose conditions all hold
      { conditions: [{ type: "has_bounty", equals: true }], text: "Keep your voice down, {player}." },
      { conditions: [{ type: "met_before", equals: true }], text: "{Welcome back|Good to see you}, {player}." },
    ],
    choices: [
      { id: "room", text: "A room, please.", nextNodeId: "room_reply",
        conditions: [{ type: "has_item", itemId: "gold_coins", minQuantity: 10 }],
        effects: [{ type: "consume_item", itemId: "gold_coins", quantity: 10 }] },
      { id: "leave", text: "Nothing for now.", endsDialogue: true },
    ],
  }],
}
```

## Text

Node text, variant text and choice text may hold:

- **Alternatives**, as in Ink: `{Morning|Good day|Well met}` says one of them, picked
  each time the line is said (from the game's seeded rolls, so a replay says the same).
- **Placeholders**: `{player}` (the hero's name), `{npc}` (the speaker's name) and
  `{timeOfDay}` (morning, afternoon, evening or night).

## Conditions

On a choice (it shows only if they hold) or a variant (it is said only if they hold):

| Condition | Holds when |
| --- | --- |
| `{ type: "flag", flag, equals }` | a story flag is (or isn't) set |
| `{ type: "met_before", equals }` | this NPC has (or hasn't) talked with the player before; they remember (saved) |
| `{ type: "time_of_day", is }` | `morning` (5–11), `day` (11–18), `evening` (18–22) or `night` |
| `{ type: "weather", is }` | `clear`, `overcast`, `foggy`, `rain` or `storm` |
| `{ type: "has_bounty", equals }` | the player has (or hasn't) a bounty anywhere |
| `{ type: "has_item", itemId, minQuantity }` | the player carries enough |
| `{ type: "skill_min", skillId, min }` | a skill is high enough |
| `{ type: "faction_min", factionId, min }` | standing with a faction is high enough |
| `{ type: "quest_status", questId, status }` | a quest is in that state |
| `{ type: "random_chance", chance }` | a roll, once per showing |

A choice that fails a condition on the story or the moment (flag, met_before,
time_of_day, weather, has_bounty) isn't offered at all. One that fails a condition the
player can do something about (items, skill, standing, a quest) shows locked, with what
it needs.

## Effects

On a choice: `set_flag`, `faction_delta`, `emit_event` (the game acts on these: `barter:open`,
`barter:haggle`, `rumor:tell`, `followers:hire`, `jobs:ask`, `pets:grant`, `trainer:train`, …),
`activate_quest`, `fail_quest`, `consume_item`, `give_item`.
