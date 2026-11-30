import { describe, expect, it } from "vitest";
import { ControlsPanelView } from "./controls-panel";
import type { KeyRemap } from "../input/keybinds";

describe("ControlsPanelView", () => {
  it("Change, then a letter: the role moves and the other takes its key; Restore puts them back", async () => {
    const view = new ControlsPanelView();
    let remap: KeyRemap = {};
    view.open(remap, (r) => { remap = r; }, () => {});
    const btn = () => Array.from(document.querySelectorAll<HTMLButtonElement>(".controls-panel__key")).find((b) => b.getAttribute("aria-label")?.startsWith("Inventory"))!;
    btn().click();
    await new Promise((r) => setTimeout(r, 20)); // the panel listens once drawn
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "g", bubbles: true }));
    await new Promise((r) => setTimeout(r, 0));
    expect(remap).toEqual({ i: "g", g: "i" });
    expect(btn().textContent).toBe("G");
    Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find((b) => b.textContent === "Restore standard keys")!.click();
    expect(remap).toEqual({});
    view.close();
  });
});
