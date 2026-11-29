import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Ray } from "@babylonjs/core/Culling/ray";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Scene } from "@babylonjs/core/scene";
import { NPC, AIState } from "../entities/npc";
import { Player } from "../entities/player";
import { UIManager } from "../ui/ui-manager";
import type { GameEventBus } from "./event-bus";

export type MovementMode = "crouching" | "walking" | "running";

export interface StealthSnapshot {
  isCrouching: boolean;
  /** Seconds left unseen (Fade, the Unseen draught, the Under the Hill omen). */
  unseenSeconds?: number;
}

/** Detection field-of-view half-angle: 36° → 72° total cone. */
const DETECTION_CONE_HALF_ANGLE = Math.PI / 5;
const DETECTION_CONE_DOT = Math.cos(DETECTION_CONE_HALF_ANGLE);
/** Base sight range in full daylight while standing. */
const BASE_SIGHT_RANGE = 20;
/** Hearing radius when running. */
const HEAR_RANGE_RUNNING = 15;
/** Hearing radius when walking normally. */
const HEAR_RANGE_WALKING = 7;
/** Hearing radius when crouching (sneaking). */
const HEAR_RANGE_CROUCHING = 3;
/** How fast detection builds (units per second) when player is visible. */
const SIGHT_DETECTION_RATE = 60;
/** How fast detection builds (units per second) when player is audible only. */
const HEAR_DETECTION_RATE = 40;
/** How fast detection decays (units per second) when undetectable. */
const DETECTION_DECAY_RATE = 30;
/** How fast a transient noise level decays per second (linear). */
const NOISE_DECAY_RATE = 1.5;
/** Maximum hearing-range multiplier added by full noise (noiseLevel = 1). */
const NOISE_HEAR_RANGE_BONUS = 8;
/** Detection level below which a sneak attack against an NPC is valid. */
const SNEAK_ATTACK_MAX_DETECTION = 30;
/** Detection level at which an NPC starts investigating a suspicious position. */
const PARTIAL_DETECTION_THRESHOLD = 50;

/**
 * Manages player stealth, NPC detection cones/hearing, and sneaking feedback.
 *
 * Detection model:
 *   - Each living NPC has a vision cone (72°) and a hearing radius.
 *   - Night / low ambient light reduces sight range proportionally.
 *   - `shadowFactor` [0-1] further reduces NPC sight range independently of
 *     ambient intensity (e.g., player standing in a shadow or bush).
 *   - Crouching halves visual detection range and uses the smaller hearing radius.
 *   - Running enlarges the hearing radius.
 *   - A transient `noiseLevel` [0-1] (raised by `pushNoise()`) temporarily
 *     widens the hearing radius — useful for events like drawing a bow.
 *   - `detectionLevel` [0-100] per NPC builds when the player is in detection zone.
 *   - When detectionLevel reaches 100 the NPC transitions to ALERT.
 *   - Levels decay once the player leaves the detection zone.
 *
 * Integration:
 *   1. Call `update(deltaTime, ambientIntensity)` every game frame.
 *   2. Call `toggleCrouch()` when the player presses the crouch key.
 *   3. Set `movementMode` to "running" while the player is sprinting.
 *   4. Read `overallDetection` and `stealthLabel` to drive the HUD eye icon.
 *   5. Call `pushNoise(level, duration)` when the player makes an audible action.
 *   6. Set `shadowFactor` each frame to reflect how well-lit the player's position is.
 */
/** Within this many metres of someone who hasn't spotted you, crouching teaches Sneak. */
const SNEAK_PAST_RADIUS = 15;

export class StealthSystem {
  /** Where this system reports what happened (the game's event bus). */
  public events: GameEventBus | null = null;

  private _player: Player;
  private _npcs: NPC[];
  private _ui: UIManager;
  private _scene: Scene | null;

  public isCrouching: boolean = false;
  public movementMode: MovementMode = "walking";

  private _detectionLevels: Map<NPC, number> = new Map();

  private _scratchVec = new Vector3();
  private _scratchDir = new Vector3();
  private _scratchRayOrigin = new Vector3();
  private _scratchRay = new Ray(new Vector3(), new Vector3(), 0);
  private _raycastFrameCounter: number = 0;

  /**
   * Shadow coverage of the player's position [0-1].
   * 0 = fully in shadow (reduced NPC sight range), 1 = fully illuminated.
   * Update every frame from the environment (lighting, time of day, cover).
   */
  public shadowFactor: number = 1.0;

  /** Current transient noise level [0-1].  Decays automatically each update. */
  private _noiseLevel: number = 0;

  /**
   * Scene is optional for headless tests; without one, sight checks skip raycast
   * occlusion and treat an in-cone target as visible.
   */
  constructor(player: Player, npcs: NPC[], ui: UIManager, scene: Scene | null = null) {
    this._player = player;
    this._npcs = npcs;
    this._ui = ui;
    this._scene = scene;
  }

  // ── NPC list hot-swap ─────────────────────────────────────────────────────

  public get npcs(): NPC[] {
    return this._npcs;
  }

  public set npcs(value: NPC[]) {
    this._npcs = value;
  }

  public removeNPC(npc: NPC): void {
    const idx = this._npcs.indexOf(npc);
    if (idx !== -1) {
      this._npcs.splice(idx, 1);
    }
    this._detectionLevels.delete(npc);
  }

  // ── Noise ─────────────────────────────────────────────────────────────────

  /**
   * Temporarily raise the noise level, widening NPC hearing ranges.
   * Multiple calls keep the highest value (never below current level).
   * The noise level decays automatically at NOISE_DECAY_RATE per second
   * during `update()` — the `_duration` parameter is reserved for future use.
   * @param level     Noise intensity [0-1].
   * @param _duration Reserved for a future explicit duration-based decay path.
   *                  Currently unused; noise always decays by NOISE_DECAY_RATE.
   */
  public pushNoise(level: number, _duration?: number): void {
    this._noiseLevel = Math.min(1, Math.max(this._noiseLevel, level));
  }

  /** Read-only access to the current transient noise level [0-1]. */
  public get noiseLevel(): number {
    return this._noiseLevel;
  }

  // ── Crouch toggle ─────────────────────────────────────────────────────────

  /**
   * Toggle crouch state.  Updates `player.baseSpeed` which Player.update()
   * then applies (together with any encumbrance modifier) each frame.
   * Also directly sets `camera.speed` for immediate feedback in frames where
   * Player.update() has not yet run (e.g. in test environments).
   * Returns the new isCrouching value.
   */
  public toggleCrouch(): boolean {
    this.isCrouching = !this.isCrouching;
    if (this.isCrouching) {
      this.movementMode = "crouching";
      this._player.baseSpeed = 0.25;
      this._player.camera.speed = 0.25;
    } else {
      this.movementMode = "walking";
      this._player.baseSpeed = 0.5;
      this._player.camera.speed = 0.5;
    }
    return this.isCrouching;
  }

  // ── Detection aggregates ──────────────────────────────────────────────────

  /** Highest detection level across all nearby NPCs, 0-100. */
  public get overallDetection(): number {
    let max = 0;
    for (const level of this._detectionLevels.values()) {
      if (level > max) max = level;
    }
    return max;
  }

  /** Text label for the stealth HUD eye icon. */
  public get stealthLabel(): "Hidden" | "Caution" | "Detected" {
    const d = this.overallDetection;
    if (d <= 0)  return "Hidden";
    if (d < 80)  return "Caution";
    return "Detected";
  }

  // ── Main update ───────────────────────────────────────────────────────────

  /**
   * Update detection levels for all NPCs.
   * @param deltaTime       Frame time in seconds.
   * @param ambientIntensity World ambient intensity [0-1] from TimeSystem.
   */
  /** Seconds the player stays unseen and unheard (the Under the Hill omen). */
  public unseenSeconds = 0;
  /** How many NPCs near you haven't spotted you: who you're sneaking past (Sneak is learnt only then). */
  public sneakingPast = 0;
  /** Each NPC's last line-of-sight raycast: true when nothing stood between. */
  private readonly _clearSight = new WeakMap<NPC, boolean>();

  public update(deltaTime: number, ambientIntensity: number = 1.0): void {
    if (this.unseenSeconds > 0) this.unseenSeconds = Math.max(0, this.unseenSeconds - deltaTime);
    // Decay transient noise level
    this._noiseLevel = Math.max(0, this._noiseLevel - NOISE_DECAY_RATE * deltaTime);

    // Throttle raycast-heavy sight checks: each NPC raycasts every 3rd update,
    // phase-staggered by its list index so occlusion rays spread evenly across
    // frames instead of bursting on a single tick.
    this._raycastFrameCounter++;
    let sneakingPast = 0;

    for (let i = 0; i < this._npcs.length; i++) {
      const npc = this._npcs[i];
      if (npc.isDead || npc.aiState === AIState.ATTACK || npc.aiState === AIState.CHASE) {
        this._detectionLevels.delete(npc);
        continue;
      }

      const shouldRaycast = (this._raycastFrameCounter + i) % 3 === 0;
      const canSee  = this._canNPCSee(npc, ambientIntensity, shouldRaycast);
      const canHear = this._canNPCHear(npc);
      const wasFullyDetected = (this._detectionLevels.get(npc) ?? 0) >= 100;

      if (!wasFullyDetected && Vector3.DistanceSquared(npc.mesh.position, this._player.camera.position) <= SNEAK_PAST_RADIUS * SNEAK_PAST_RADIUS) sneakingPast++;
      if (canSee || canHear) {
        const rate = canSee ? SIGHT_DETECTION_RATE : HEAR_DETECTION_RATE;
        const prev = this._detectionLevels.get(npc) ?? 0;
        const next = Math.min(100, prev + rate * deltaTime);
        this._detectionLevels.set(npc, next);

        if (prev < PARTIAL_DETECTION_THRESHOLD && next >= PARTIAL_DETECTION_THRESHOLD && next < 100) {
          this.events?.emit("stealth:noticed", { npc, playerPos: this._player.camera.position.clone() });
        }

        // Being seen only turns hostile-on-sight NPCs (or provoked ones);
        // a villager noticing you keeps its detection level (witness, pickpocket)
        // but does not draw a weapon.
        if (!wasFullyDetected && next >= 100 && (npc.hostileOnSight !== false || npc.provoked)) {
          npc.aiState = AIState.ALERT;
          npc.alertTimer = 0; // the moment's hesitation before the chase, from now
          npc.isAggressive = true;
          this.events?.emit("stealth:detected", { npcName: npc.key, displayName: npc.displayName });
        }
      } else {
        const prev = this._detectionLevels.get(npc) ?? 0;
        const next = Math.max(0, prev - DETECTION_DECAY_RATE * deltaTime);
        this._detectionLevels.set(npc, next);
      }
    }
    this.sneakingPast = sneakingPast;
  }

  private _canNPCSee(npc: NPC, ambientIntensity: number, shouldRaycast: boolean): boolean {
    if (npc.isDead || this.unseenSeconds > 0) return false;

    const playerPos = this._player.camera.position;
    const npcPos    = npc.mesh.position;

    playerPos.subtractToRef(npcPos, this._scratchVec);
    const dist = this._scratchVec.length();

    const shadowClamped = Math.max(0, Math.min(1, this.shadowFactor));
    let sightRange = BASE_SIGHT_RANGE
      * Math.max(0.1, ambientIntensity)
      * Math.max(0.1, shadowClamped);
    if (this.isCrouching) sightRange *= 0.5;

    if (dist > sightRange) return false;

    const npcForward = npc.mesh.getDirection
      ? npc.mesh.getDirection(this._scratchDir.set(0, 0, 1))
      : new Vector3(0, 0, 1);

    const toPlayerNorm = this._scratchVec.normalize();
    const dot = Vector3.Dot(npcForward, toPlayerNorm);

    if (dot < DETECTION_CONE_DOT) return false;

    if (!this._scene) return true;

    // Between its raycasts (every 3rd update) an NPC keeps the last answer:
    // a wall between you stays a wall (it used to see through it two updates in three).
    if (!shouldRaycast) return this._clearSight.get(npc) ?? true;

    this._scratchRayOrigin.set(npcPos.x, npcPos.y + 1.3, npcPos.z);
    this._scratchRay.origin.copyFrom(this._scratchRayOrigin);
    this._scratchRay.direction.copyFrom(toPlayerNorm);
    this._scratchRay.length = dist;

    // Anything in the way will do (fastCheck: the first hit, not the nearest).
    const hit = this._scene.pickWithRay(this._scratchRay, (mesh: AbstractMesh) => {
        return mesh.checkCollisions && mesh !== npc.mesh && mesh.name !== "player_camera_helper";
    }, true);

    const clear = !hit || !hit.hit;
    this._clearSight.set(npc, clear);
    return clear;
  }

  private _canNPCHear(npc: NPC): boolean {
    if (npc.isDead || this.unseenSeconds > 0) return false;

    const dist = Vector3.Distance(this._player.camera.position, npc.mesh.position);

    const baseHearRange =
      this.movementMode === "running"   ? HEAR_RANGE_RUNNING :
      this.movementMode === "crouching" ? HEAR_RANGE_CROUCHING :
      HEAR_RANGE_WALKING;

    // Transient noise widens the effective hearing range
    const hearRange = baseHearRange + this._noiseLevel * NOISE_HEAR_RANGE_BONUS;

    return dist <= hearRange;
  }

  // ── Query ─────────────────────────────────────────────────────────────────

  /** Current detection level for a specific NPC, 0-100. */
  public getDetectionLevel(npc: NPC): number {
    return this._detectionLevels.get(npc) ?? 0;
  }

  /**
   * Returns true if the player can perform a sneak attack against `npc`.
   *
   * Conditions:
   *   - Player is crouching.
   *   - NPC is alive and not already in combat (ATTACK / CHASE).
   *   - NPC's detection level is below SNEAK_ATTACK_MAX_DETECTION (< 30).
   */
  public canSneakAttack(npc: NPC): boolean {
    if (!this.isCrouching) return false;
    if (npc.isDead) return false;
    if (npc.aiState === AIState.ATTACK || npc.aiState === AIState.CHASE) return false;
    return this.getDetectionLevel(npc) < SNEAK_ATTACK_MAX_DETECTION;
  }

  // ── Persistence ───────────────────────────────────────────────────────────

  public getSaveState(): StealthSnapshot {
    return { isCrouching: this.isCrouching, ...(this.unseenSeconds > 0 ? { unseenSeconds: this.unseenSeconds } : {}) };
  }

  public restoreFromSave(snapshot: StealthSnapshot): void {
    const unseen = snapshot?.unseenSeconds;
    this.unseenSeconds = typeof unseen === "number" && Number.isFinite(unseen) ? Math.max(0, unseen) : 0;
    if (snapshot?.isCrouching && !this.isCrouching) {
      this.toggleCrouch();
    } else if (!snapshot?.isCrouching && this.isCrouching) {
      this.toggleCrouch();
    }
  }
}
