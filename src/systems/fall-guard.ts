/**
 * Out of the world and back: the player's last steady footing is kept, and
 * one who falls far below the world (through a gap while the ground under
 * them streams in, or out of a room) is set back down there.
 */
import { Vector3 } from "@babylonjs/core/Maths/math.vector";

/** Below this, the player has fallen out of the world. */
export const PLAYER_FELL_OUT_Y = -30;
/** Seconds between looks at the footing. */
const LOOK_EVERY = 1;
/** How far (metres, across the ground) the last footing may be and still be the place to go back to. */
const NEAR = 120;
/** Where one with no footing nearby is set down from (above the terrain). */
const DROP_IN_Y = 30;
/** How little the height may change over a look to count as steady footing. */
const STEADY = 0.6;

export class FallGuard {
  private readonly _safe = new Vector3(0, 2, 0);
  private _hasSafe = false;
  private _wait = 0;
  private _lastY = Number.NaN;

  /** Each step, with the player's position; true when it set them back. */
  public update(dt: number, at: Vector3): boolean {
    if (at.y < PLAYER_FELL_OUT_Y) {
      // The last footing, if it was near (else, after a journey, above here:
      // the ground under it will be there by the time they land).
      const near = this._hasSafe && (this._safe.x - at.x) ** 2 + (this._safe.z - at.z) ** 2 < NEAR * NEAR;
      if (near) at.copyFrom(this._safe); else at.set(at.x, DROP_IN_Y, at.z);
      at.y += 1;
      this._lastY = Number.NaN;
      return true;
    }
    this._wait -= dt;
    if (this._wait > 0) return false;
    this._wait = LOOK_EVERY;
    if (Math.abs(at.y - this._lastY) < STEADY && at.y > PLAYER_FELL_OUT_Y + 20) {
      this._safe.copyFrom(at);
      this._hasSafe = true;
    }
    this._lastY = at.y;
    return false;
  }

}
