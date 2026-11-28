import { describe, it, expect } from "vitest";
import "@babylonjs/core/Culling/ray"; // picking
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { Scene } from "@babylonjs/core/scene";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { MeshBuilder } from "./mesh-builder";
import { OcclusionFader } from "./occlusion-fader";

describe("OcclusionFader", () => {
  it("fades what stands between camera and speaker, hides an instance, and puts all back", () => {
    const scene = new Scene(new NullEngine());
    const speaker = MeshBuilder.CreateBox("speaker", { size: 1 }, scene);
    speaker.position.set(0, 1.5, 5);
    const post = MeshBuilder.CreateBox("post", { width: 0.4, height: 4, depth: 0.4 }, scene);
    post.position.set(0, 2, 2.5);
    const crateSrc = MeshBuilder.CreateBox("crate", { size: 1 }, scene);
    crateSrc.position.set(10, 0, 10);
    const crate = crateSrc.createInstance("crate_1");
    crate.position.set(0, 1.5, 3.8);
    const aside = MeshBuilder.CreateBox("aside", { size: 1 }, scene);
    aside.position.set(4, 1.5, 2.5);
    for (const m of scene.meshes) m.computeWorldMatrix(true);

    const fader = new OcclusionFader(scene);
    const from = new Vector3(0, 1.6, 0);
    fader.update(0.016, from, [new Vector3(0, 1.6, 5)], (m) => m === speaker);
    expect(post.visibility).toBeLessThan(0.5);
    expect(crate.isVisible, "an instance is hidden (it can't fade alone)").toBe(false);
    expect(aside.visibility, "not in the way").toBe(1);
    expect(speaker.visibility, "the speaker stays").toBe(1);

    // Turned away from the post (the camera moved): it comes back after a moment.
    fader.update(0.016, new Vector3(3, 1.6, 0), [new Vector3(3, 1.6, 5)], (m) => m === speaker);
    expect(post.visibility, "lingers a moment").toBeLessThan(0.5);
    fader.update(0.5, new Vector3(3, 1.6, 0), [new Vector3(3, 1.6, 5)], (m) => m === speaker);
    expect(post.visibility).toBe(1);

    fader.update(0.016, from, [new Vector3(0, 1.6, 5)], (m) => m === speaker);
    expect(fader.fadedCount).toBeGreaterThan(0);
    fader.restoreAll();
    expect(post.visibility).toBe(1);
    expect(crate.isVisible).toBe(true);
    expect(fader.fadedCount).toBe(0);
  });
});
