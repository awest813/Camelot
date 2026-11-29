/**
 * The quest the player follows: chosen in the quest log ("Follow"), or the
 * newest active one when none is. Its open steps are marked on the map and
 * pointed to under the compass ("◆ Kill 3 bandits · 120 m ↗").
 *
 * Inputs:   services quests, actors, fast-travel (places known), player,
 *           the host (pointer line, log redraw, quest target ids); events
 *           `ui:questTrack`, `quest:completed`.
 * Outputs:  the `quest-track` service (what is followed, its markers).
 * Saves:    which quest is followed.
 */
import type { Feature, FeatureContext } from "../../core/kernel";
import { questMarkers, pointerText, type QuestMarker } from "../../systems/quest-markers";
import { ActorsKey, FastTravelKey, PlayerKey, QuestTrackHostKey, QuestTrackKey, QuestsKey, ownSave } from "../services";

/** Seconds between looks (the pointer turns as the player does). */
const LOOK_EVERY = 0.2;

export class QuestTrackingFeature implements Feature {
  public readonly id = "quest-tracking";
  private _tracked: string | null = null;
  /** Chosen by the player (kept while it's active), not picked for them. */
  private _chosen = false;
  private _markers: QuestMarker[] = [];

  public install(ctx: FeatureContext): void {
    const s = ctx.kernel.services;
    const engine = () => s.tryGet(QuestsKey)?.engine ?? null;
    const isActive = (id: string | null) => !!id && engine()?.getQuestStatus(id) === "active";

    /** Follow the newest active quest when nothing active is followed. */
    const settle = () => {
      if (isActive(this._tracked)) return;
      const ids = engine()?.getActiveQuestIds() ?? [];
      const next = ids.length ? ids[ids.length - 1] : null;
      if (next !== this._tracked) { this._tracked = next; this._chosen = false; s.tryGet(QuestTrackHostKey)?.refreshLog(); }
    };

    const refresh = () => {
      settle();
      const e = engine(), id = this._tracked;
      const def = id ? e?.getQuestDefinition(id) : undefined;
      const state = id ? e?.getQuestState(id) : undefined;
      const host = s.tryGet(QuestTrackHostKey);
      if (!e || !id || !def || !state || !host) { this._markers = []; host?.showPointer(null); return; }
      const p = s.get(PlayerKey);
      const me = p.position();
      this._markers = questMarkers(id, def, state, e.getRadiantInstance(id), {
        actors: s.get(ActorsKey).all()
          .filter((n) => !n.isDead && n.mesh.isEnabled())
          .map((n) => ({ key: n.key, x: n.mesh.position.x, z: n.mesh.position.z })),
        places: s.tryGet(FastTravelKey)?.places?.() ?? [],
        targetOf: (key) => host.targetOf(key),
        player: me,
      });
      const near = this._markers.reduce<QuestMarker | null>((best, m) =>
        !best || (m.x - me.x) ** 2 + (m.z - me.z) ** 2 < (best.x - me.x) ** 2 + (best.z - me.z) ** 2 ? m : best, null);
      if (near && !host.indoors?.()) { host.showPointer(pointerText(near, me, p.heading?.() ?? 0)); return; }
      // Nowhere known yet (or indoors): say what the step is, at least.
      const open = def.nodes.find((n) => state.nodes[n.id]?.active && !state.nodes[n.id]?.completed);
      host.showPointer(open ? `◆ ${open.description}` : null);
    };

    ownSave(ctx, {
      key: "questTrack",
      save: () => (this._chosen && this._tracked ? { tracked: this._tracked } : {}),
      load: (data) => {
        const id = (data as { tracked?: unknown } | undefined)?.tracked;
        this._tracked = typeof id === "string" ? id : null;
        this._chosen = this._tracked !== null;
        refresh();
      },
    });

    ctx.provide(QuestTrackKey, {
      tracked: () => this._tracked,
      track: (id) => {
        this._tracked = id && isActive(id) ? id : null;
        this._chosen = this._tracked !== null;
        refresh();
        s.tryGet(QuestTrackHostKey)?.refreshLog();
      },
      markers: () => this._markers,
    });

    ctx.on("ui:questTrack", ({ questId }) => s.get(QuestTrackKey).track(questId));
    ctx.on("quest:completed", () => refresh());

    let wait = 0;
    ctx.system({ id: "quest-tracking.pointer", phase: "ui", update: (dt) => { wait -= dt; if (wait > 0) return; wait = LOOK_EVERY; refresh(); } });
    ctx.scope.add(() => s.tryGet(QuestTrackHostKey)?.showPointer(null));
  }
}
