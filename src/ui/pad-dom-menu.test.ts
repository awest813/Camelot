import { describe, expect, it, vi } from "vitest";
import { padDomMenu } from "./pad-dom-menu";

describe("padDomMenu", () => {
  it("drives the open window: D-pad moves focus, A presses, B sends Escape", () => {
    document.body.innerHTML = `<div role="dialog" style="position:fixed"><button id="a">Resume</button><button id="b">Save</button></div>`;
    // jsdom has no layout: give the buttons an offsetParent.
    for (const el of Array.from(document.querySelectorAll<HTMLElement>("button, [role=dialog]"))) el.getClientRects = () => [{}] as never;
    expect(padDomMenu.active()).toBe(true);
    padDomMenu.move(1);
    expect(document.activeElement?.id).toBe("a");
    padDomMenu.move(1);
    expect(document.activeElement?.id).toBe("b");
    padDomMenu.move(1);
    expect(document.activeElement?.id, "wraps").toBe("a");
    const clicked = vi.fn();
    document.getElementById("a")!.addEventListener("click", clicked);
    padDomMenu.confirm();
    expect(clicked).toHaveBeenCalled();
    const esc = vi.fn();
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") esc(); });
    padDomMenu.back();
    expect(esc).toHaveBeenCalled();
    document.body.innerHTML = "";
    expect(padDomMenu.active()).toBe(false);
  });
});
