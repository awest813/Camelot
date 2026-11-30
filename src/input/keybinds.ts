/**
 * Rebinding the controls: the player moves a key's whole role to another
 * letter. A role is everything the standard key does — E is Interact and,
 * with Shift, the power attack; B is Enchanting and, with Shift, the forge —
 * so moving E moves both. W, A, S and D move the player. Choosing a letter
 * another role holds swaps the two. Letters only (the number row, Space,
 * Shift and the F-keys stay as they are); keys are named by their place on a
 * QWERTY keyboard (see physical-keys.ts), whatever the layout.
 *
 * The remap ({ standard key → chosen key }) is kept in the browser.
 */
import { DEFAULT_BINDINGS, type InputBinding } from "../adapters/babylon/babylon-input-adapter";

/** A rebindable role: its standard key, and what it does (for the controls list). */
export interface KeyRole {
  key: string;
  label: string;
}

/** The roles that can move, by standard key (lowercase letters). */
export const KEY_ROLES: readonly KeyRole[] = [
  { key: "w", label: "Move forward" },
  { key: "s", label: "Move back" },
  { key: "a", label: "Move left" },
  { key: "d", label: "Move right" },
  { key: "e", label: "Interact · Shift: power attack" },
  { key: "q", label: "Cast spell (hold to charge a staff)" },
  { key: "r", label: "Draw bow (release to loose)" },
  { key: "f", label: "Dodge roll" },
  { key: "c", label: "Crouch (sneak)" },
  { key: "z", label: "Cycle spells" },
  { key: "v", label: "Heritage power · Shift: omen power" },
  { key: "n", label: "Words of the Old Tongue · Shift: speak the word" },
  { key: "i", label: "Inventory" },
  { key: "j", label: "Quest log" },
  { key: "k", label: "Skills" },
  { key: "u", label: "Attributes" },
  { key: "m", label: "Map · Shift: mark this place" },
  { key: "l", label: "Alchemy" },
  { key: "b", label: "Enchanting · Shift: smithing" },
  { key: "x", label: "Spellmaking" },
  { key: "y", label: "Fast travel" },
  { key: "t", label: "Wait" },
  { key: "g", label: "Followers" },
  { key: "p", label: "Pets" },
  { key: "o", label: "Mount / dismount · Shift: saddlebag" },
  { key: "h", label: "Fame and status" },
];

/** Standard key → chosen key (only the moved ones). */
export type KeyRemap = Readonly<Record<string, string>>;

export const KEYBINDS_STORAGE_KEY = "camelot_keybinds";

const isLetter = (k: string) => /^[a-z]$/.test(k);

/** The key each role is on now. */
export function currentKey(remap: KeyRemap, role: string): string {
  return remap[role] ?? role;
}

/**
 * Move `role` to `key`; a role already on `key` takes `role`'s old key in
 * exchange. Returns the new remap (standard keys left out).
 */
export function rebindRole(remap: KeyRemap, role: string, key: string): KeyRemap {
  const k = key.toLowerCase();
  if (!isLetter(k) || !KEY_ROLES.some((r) => r.key === role)) return remap;
  const old = currentKey(remap, role);
  const next: Record<string, string> = { ...remap };
  // A letter no role uses (the free ones) is simply taken; one in use swaps.
  const holder = KEY_ROLES.find((r) => r.key !== role && currentKey(remap, r.key) === k);
  if (holder) next[holder.key] = old;
  next[role] = k;
  for (const [r, v] of Object.entries(next)) if (r === v) delete next[r];
  return next;
}

/** The bindings with each moved role's keys changed (Shift variants move with them). */
export function applyRemap(bindings: readonly InputBinding[], remap: KeyRemap): InputBinding[] {
  if (Object.keys(remap).length === 0) return [...bindings];
  return bindings.map((b) => {
    const k = b.key.toLowerCase();
    const to = isLetter(k) ? remap[k] : undefined;
    return to ? { ...b, key: b.key === b.key.toUpperCase() ? to.toUpperCase() : to } : b;
  });
}

/** The key code a camera move key listens for (W is 87). */
export const keyCodeOf = (letter: string): number => letter.toUpperCase().charCodeAt(0);

/** The remap kept in the browser (junk ignored). */
export function loadKeyRemap(): KeyRemap {
  try {
    const raw = typeof localStorage === "undefined" ? null : localStorage.getItem(KEYBINDS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    let remap: KeyRemap = {};
    for (const [role, key] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof key === "string") remap = rebindRole(remap, role, key);
    }
    return remap;
  } catch {
    return {};
  }
}

export function saveKeyRemap(remap: KeyRemap): void {
  try { localStorage.setItem(KEYBINDS_STORAGE_KEY, JSON.stringify(remap)); } catch { /* storage full or blocked: this session only */ }
}

/** The camera's move keys (key codes; the arrow keys stay as they are). */
export interface MoveKeys { keysUp: number[]; keysDown: number[]; keysLeft: number[]; keysRight: number[] }

/** Put the game's controls on the remap's keys: the bindings, and the camera's W/A/S/D. */
export function applyKeys(input: { rebind(b: readonly InputBinding[]): void }, camera: MoveKeys | null, remap: KeyRemap): void {
  input.rebind(applyRemap(DEFAULT_BINDINGS, remap));
  if (!camera) return;
  const letters = (codes: number[]) => codes.filter((c) => c < 65 || c > 90); // keep the arrows
  const set = (arr: number[], role: string) => { const keep = letters(arr); arr.length = 0; arr.push(...keep, keyCodeOf(currentKey(remap, role))); };
  set(camera.keysUp, "w");
  set(camera.keysDown, "s");
  set(camera.keysLeft, "a");
  set(camera.keysRight, "d");
}
