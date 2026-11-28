import type { DialogueContext, DialogueWorld, TimeOfDay } from "./dialogue-types";
import { readableName } from "../../core/readable-name";

/** The hour as a word: morning (5–11), day (11–18), evening (18–22), night. */
export function timeOfDayOf(hour: number): TimeOfDay {
  if (hour >= 5 && hour < 11) return "morning";
  if (hour >= 11 && hour < 18) return "day";
  if (hour >= 18 && hour < 22) return "evening";
  return "night";
}

/**
 * What a conversation with `speaker` knows: whether you have met before (they
 * remember: a story flag, saved), and the world as it stands each time a
 * line is said.  Meeting is recorded as the talk begins.
 */
export function speakerContext(
  flags: { getFlag(flag: string): boolean; setFlag(flag: string, value: boolean): void },
  speaker: string,
  now: () => { hour: number; weather: string; hasBounty: boolean; playerName: string },
): Pick<DialogueContext, "metBefore" | "world"> {
  const flag = `met:${speaker}`;
  const metBefore = flags.getFlag(flag);
  flags.setFlag(flag, true);
  const speakerName = readableName(speaker);
  return {
    metBefore,
    world: (): DialogueWorld => {
      const w = now();
      return { timeOfDay: timeOfDayOf(w.hour), weather: w.weather, hasBounty: w.hasBounty, playerName: w.playerName, speakerName };
    },
  };
}
