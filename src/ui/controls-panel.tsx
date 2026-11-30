/**
 * Rebinding the controls: each role with its key; "Change", then press a
 * letter (Escape cancels). Choosing a letter another role holds swaps the
 * two. A Preact panel over the settings dialog.
 */
import { useEffect, useState } from "preact/hooks";
import { KEY_ROLES, currentKey, rebindRole, type KeyRemap } from "../input/keybinds";
import { ModalDialog } from "./preact/modal-dialog";
import { PanelHost } from "./preact/panel-host";

export function ControlsPanel(p: { remap: KeyRemap; onChange(remap: KeyRemap): void; onClose(): void }) {
  const [waiting, setWaiting] = useState<string | null>(null);
  const [note, setNote] = useState("");

  useEffect(() => {
    if (!waiting) return;
    // Capture, so the press goes to the choice and not to the game or the dialog.
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === "Escape") { setWaiting(null); setNote(""); return; }
      const k = e.key.toLowerCase();
      if (!/^[a-z]$/.test(k)) { setNote("Letters only: press a letter, or Escape to cancel."); return; }
      const holder = KEY_ROLES.find((r) => r.key !== waiting && currentKey(p.remap, r.key) === k);
      const label = KEY_ROLES.find((r) => r.key === waiting)?.label ?? waiting;
      p.onChange(rebindRole(p.remap, waiting, k));
      setNote(holder ? `${label} is now ${k.toUpperCase()}; ${holder.label} moved to ${currentKey(p.remap, waiting).toUpperCase()}.` : `${label} is now ${k.toUpperCase()}.`);
      setWaiting(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [waiting, p.remap]);

  return (
    <ModalDialog id="controls-title" title="Controls" className="craft-panel controls-panel" panelClassName="craft-panel__panel" onClose={p.onClose}>
      <ul class="controls-panel__list" aria-label="Controls">
        {KEY_ROLES.map((r) => {
          const key = currentKey(p.remap, r.key).toUpperCase();
          const isWaiting = waiting === r.key;
          return (
            <li key={r.key} class="controls-panel__row">
              <span class="controls-panel__label">{r.label}</span>
              <button type="button" class={`craft-panel__btn craft-panel__btn--small controls-panel__key${isWaiting ? " is-waiting" : ""}`}
                aria-label={isWaiting ? `${r.label}: press a key` : `${r.label}: ${key}. Change`}
                onClick={() => { setWaiting(r.key); setNote(`Press a letter for ${r.label} (Escape cancels).`); }}>
                {isWaiting ? "…" : key}
              </button>
            </li>
          );
        })}
      </ul>
      <p class="controls-panel__note" role="status" aria-live="polite">{note || "Keys are named by their place on a QWERTY keyboard. The number row, Space, Shift and the F-keys stay as they are; hints and the help screen (F1) name the standard keys."}</p>
      <div class="controls-panel__footer">
        <button type="button" class="craft-panel__btn" onClick={() => { p.onChange({}); setNote("Standard keys restored."); }}
          disabled={Object.keys(p.remap).length === 0}>Restore standard keys</button>
        <button type="button" class="craft-panel__btn craft-panel__btn--primary" onClick={p.onClose}>Done</button>
      </div>
    </ModalDialog>
  );
}

/** Opened over the settings dialog; redrawn as keys change. */
export class ControlsPanelView {
  private readonly _host = new PanelHost();
  private _open: { remap: KeyRemap; onChange(remap: KeyRemap): void; onClose(): void } | null = null;

  public get isOpen(): boolean { return this._open !== null; }
  public get isVisible(): boolean { return this.isOpen; }

  public open(remap: KeyRemap, onChange: (remap: KeyRemap) => void, onClose: () => void): void {
    this._open = {
      remap,
      onChange: (next) => { if (this._open) this._open.remap = next; onChange(next); this._render(); },
      onClose: () => { this.close(); onClose(); },
    };
    this._render();
  }

  public close(): void {
    this._open = null;
    this._host.hide();
  }

  private _render(): void {
    const o = this._open;
    if (o) this._host.show(<ControlsPanel remap={o.remap} onChange={o.onChange} onClose={o.onClose} />);
  }
}
