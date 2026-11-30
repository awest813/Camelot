/**
 * Player settings as a kernel feature: the settings dialog (graphics tier,
 * difficulty, audio, look sensitivity, fullscreen on desktop), the always-on
 * gear button that opens it, and the credits.
 *
 * Inputs:   services settings-host, feedback, modal, gameplay.
 * Outputs:  the `settings` service.
 *
 * Extracted from game.ts (engine overhaul, Phase 1).
 */
import type { Feature, FeatureContext, ServiceRegistry } from "../../core/kernel";
import { createServiceKey } from "../../core/kernel";
import type { GraphicsSettingsUI, CameraSensitivity, Difficulty } from "../../ui/graphics-settings-ui";
import { LazyPanel } from "../../ui/lazy-panel";
import { CreditsUI } from "../../ui/credits-ui";
import { persistGraphicsTier, readSavedGraphicsTier, type QualityTier } from "../../systems/graphics-system";
import { FeedbackKey, GameplayKey, ModalKey, declareStateless } from "../services";
import type { ControlsPanelView } from "../../ui/controls-panel";
import { loadKeyRemap, saveKeyRemap, type KeyRemap } from "../../input/keybinds";

/** NPC damage to the player, by difficulty. */
export const DIFFICULTY_DAMAGE: Record<Difficulty, number> = { easy: 0.6, normal: 1.0, hard: 1.5 };
/** Mouse look: higher is slower (Babylon's angular sensibility). */
export const LOOK_SENSIBILITY: Record<CameraSensitivity, number> = { low: 1200, standard: 800, high: 500 };

export interface SettingsHostService {
  tier(): QualityTier;
  /** A new tier: the culling follows at once; the rest of it when the game next starts. */
  applyTier(tier: QualityTier): void;
  setDamageTaken(multiplier: number): void;
  readonly audio: { readonly isMuted: boolean; readonly masterVolume: number; toggleMute(): void; setMasterVolume(v: number): void };
  setLookSensibility(value: number): void;
  /** Desktop builds can toggle fullscreen. */
  toggleFullscreen: (() => void) | null;
  paused(): boolean;
  /** Put the controls on these keys (standard key → chosen key). */
  applyKeys?(remap: KeyRemap): void;
}

export interface SettingsService {
  /** The settings dialog (loaded the first time it opens). */
  readonly dialog: LazyPanel<GraphicsSettingsUI>;
  readonly credits: CreditsUI;
  readonly difficulty: Difficulty;
  /** Open the settings dialog (from the pause menu, or the gear button in play). */
  open(): void;
  openCredits(): void;
  /** Mute or unmute (the mute key too), remembered for next time. */
  setMuted(muted: boolean): void;
}

export const SettingsHostKey = createServiceKey<SettingsHostService>("settings-host");
export const SettingsKey = createServiceKey<SettingsService>("settings");

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** Where the player's settings live between sessions (the graphics tier has its own key). */
export const SETTINGS_PREFS_KEY = "camelot_settings_prefs";

export interface SettingsPrefs {
  difficulty?: Difficulty;
  sensitivity?: CameraSensitivity;
  volume?: number;
  muted?: boolean;
}

export function loadSettingsPrefs(): SettingsPrefs {
  try {
    const raw = typeof localStorage === "undefined" ? null : localStorage.getItem(SETTINGS_PREFS_KEY);
    const p = raw ? (JSON.parse(raw) as SettingsPrefs) : {};
    return {
      difficulty: p.difficulty && Object.hasOwn(DIFFICULTY_DAMAGE, p.difficulty) ? p.difficulty : undefined,
      sensitivity: p.sensitivity && Object.hasOwn(LOOK_SENSIBILITY, p.sensitivity) ? p.sensitivity : undefined,
      volume: typeof p.volume === "number" && p.volume >= 0 && p.volume <= 1 ? p.volume : undefined,
      muted: typeof p.muted === "boolean" ? p.muted : undefined,
    };
  } catch {
    return {};
  }
}

function saveSettingsPrefs(prefs: SettingsPrefs): void {
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(SETTINGS_PREFS_KEY, JSON.stringify(prefs));
  } catch { /* private mode, quota: the choice holds for this session */ }
}

export class SettingsFeature implements Feature {
  public readonly id = "settings";
  /** Loaded the first time it opens (out of the start-up bundle). */
  public readonly dialog = new LazyPanel<GraphicsSettingsUI>(async () => {
    const { GraphicsSettingsUI } = await import("../../ui/graphics-settings-ui");
    const d = new GraphicsSettingsUI();
    this._wire?.(d);
    return d;
  });
  private _wire: ((d: GraphicsSettingsUI) => void) | null = null;
  public readonly credits = new CreditsUI();
  /** The controls list (rebinding keys), loaded the first time it opens. */
  public readonly controls = new LazyPanel<ControlsPanelView>(async () => {
    const { ControlsPanelView } = await import("../../ui/controls-panel");
    return new ControlsPanelView();
  });
  private _difficulty: Difficulty = "normal";
  private _chosenTier: () => QualityTier = () => "medium" as QualityTier;
  private _sensitivity: CameraSensitivity = "standard";
  private _button: HTMLButtonElement | null = null;
  private _s: ServiceRegistry | null = null;

  public install(ctx: FeatureContext): void {
    declareStateless(ctx, "settings are player preferences, kept in localStorage outside the save");
    const s = ctx.kernel.services;
    this._s = s;
    const host = () => s.get(SettingsHostKey);
    const notify = (t: string, ms: number) => s.get(FeedbackKey).notify(t, ms);
    // Back to play (or to the pause menu it was opened from).
    const back = () => { if (!host().paused()) s.get(ModalKey).restoreGameplay(); };
    this.credits.onClose = back;
    // The player's settings come back from the last session.
    const prefs = loadSettingsPrefs();
    // The preset picked last (it takes full effect at the next start), else the one running.
    const chosenTier = () => readSavedGraphicsTier() ?? host().tier();
    this._chosenTier = chosenTier;
    const remember = (change: SettingsPrefs) => { Object.assign(prefs, change); saveSettingsPrefs(prefs); };
    const setMuted = (muted: boolean) => {
      const audio = host().audio;
      if (audio.isMuted !== muted) audio.toggleMute();
      remember({ muted });
      notify(muted ? "Audio muted" : "Audio unmuted", 1500);
    };
    try {
      if (prefs.difficulty) { this._difficulty = prefs.difficulty; host().setDamageTaken(DIFFICULTY_DAMAGE[prefs.difficulty]); }
      if (prefs.sensitivity) { this._sensitivity = prefs.sensitivity; host().setLookSensibility(LOOK_SENSIBILITY[prefs.sensitivity]); }
      const audio = host().audio;
      if (prefs.volume !== undefined) audio.setMasterVolume(prefs.volume);
      if (prefs.muted !== undefined && audio.isMuted !== prefs.muted) audio.toggleMute();
      host().applyKeys?.(loadKeyRemap());
    } catch { /* a host still starting up: the dialog's choices apply as made */ }
    this._wire = (d) => {
      d.onTierSelect = (tier) => {
        if (tier === chosenTier()) return;
        persistGraphicsTier(tier);
        host().applyTier(tier);
      };
      d.onDifficultySelect = (difficulty) => {
        this._difficulty = difficulty;
        host().setDamageTaken(DIFFICULTY_DAMAGE[difficulty]);
        remember({ difficulty });
        notify(`Difficulty: ${cap(difficulty)}`, 2400);
      };
      d.onAudioMuteToggle = (muted) => setMuted(muted);
      d.onVolumeChange = (volume) => {
        // Choosing a volume is choosing to hear it (the panel shows it unmuted).
        const audio = host().audio;
        if (audio.isMuted) audio.toggleMute();
        audio.setMasterVolume(volume);
        remember({ volume, muted: false });
        notify(`Master volume: ${Math.round(volume * 100)}%`, 1500);
      };
      d.onCameraSensitivityChange = (sens) => {
        this._sensitivity = sens;
        host().setLookSensibility(LOOK_SENSIBILITY[sens]);
        remember({ sensitivity: sens });
        notify(`Look Sensitivity: ${cap(sens)}`, 1500);
      };
      d.onClose = back;
      d.onOpenControls = () => {
        this.controls.openWith((view) => view.open(loadKeyRemap(), (remap) => { saveKeyRemap(remap); host().applyKeys?.(remap); }, () => {}));
      };
      const full = host().toggleFullscreen;
      if (full) d.onToggleFullscreen = full;
    };
    const loaded = this.dialog.current;
    if (loaded) this._wire(loaded);

    // eslint-disable-next-line @typescript-eslint/no-this-alias -- getter below
    const self = this;
    ctx.provide(SettingsKey, {
      dialog: this.dialog,
      credits: this.credits,
      get difficulty() { return self._difficulty; },
      open: () => this._open(),
      openCredits: () => this.credits.show(),
      setMuted,
    });

    this._addGearButton();
    ctx.scope.add(() => {
      this._button?.remove();
      this._button = null;
      const d = this.dialog.current;
      if (d) {
        d.onTierSelect = d.onDifficultySelect = d.onAudioMuteToggle = null;
        d.onVolumeChange = d.onCameraSensitivityChange = d.onClose = null;
        d.onOpenControls = null;
      }
      this.controls.close();
      this._wire = null;
      this.credits.onClose = null;
      this._s = null;
    });
  }

  private _open(): void {
    const host = this._s?.get(SettingsHostKey);
    if (!host) return;
    void this.dialog.get().then((d) => d.show(this._chosenTier(), this._difficulty, host.audio.isMuted, host.audio.masterVolume, this._sensitivity));
  }

  /** A gear button (⚙) that is always on screen, so settings need no key. */
  private _addGearButton(): void {
    if (typeof document === "undefined") return;
    const btn = document.createElement("button");
    btn.className = "graphics-settings-btn";
    btn.setAttribute("aria-label", "Open settings");
    btn.textContent = "⚙";
    btn.addEventListener("click", () => {
      const s = this._s;
      if (!s || this.dialog.isVisible || this.credits.isVisible || !s.get(GameplayKey).canAct()) return;
      this._open();
      s.get(ModalKey).suspendGameplay();
    });
    document.body.appendChild(btn);
    this._button = btn;
  }
}
