/**
 * Something allowed once per key per game day (e.g. Speechcraft for talking
 * to someone: once a day each, not for every greeting).
 */
export class OncePerDay {
  private readonly _lastDay = new Map<string, number>();

  /** True the first time `key` asks on this game day (time in game minutes). */
  public take(key: string, nowMinutes: number): boolean {
    const day = Math.floor(nowMinutes / (24 * 60));
    if (this._lastDay.get(key) === day) return false;
    this._lastDay.set(key, day);
    return true;
  }

  /** For a save: each key and the game day it last had its turn. */
  public toJSON(): Record<string, number> {
    return Object.fromEntries([...this._lastDay].sort(([a], [b]) => (a < b ? -1 : 1)));
  }

  /** From a save (anything not a key → day is ignored). */
  public load(data: unknown): void {
    this._lastDay.clear();
    if (!data || typeof data !== "object") return;
    for (const [k, d] of Object.entries(data)) if (typeof d === "number") this._lastDay.set(k, d);
  }
}
