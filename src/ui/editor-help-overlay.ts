import type { MapValidationReport } from "../systems/map-editor-system";

const BASE_CONTROLS: readonly string[] = [
  "WASD: Move · Mouse: Look · Space: Jump · Shift (hold): Sprint",
  "Left Click: Attack · Right Click (hold): Block · E: Interact (talk / take / open) · Shift+E: Power Attack",
  "F: Dodge Roll · R (hold): Draw Bow, release to fire",
  "I: Inventory · Tab: Character Sheet · J: Quest Log · K: Skills · U: Attributes",
  "Q: Cast Spell · Z: Cycle Spells · X: Spellmaking · L: Alchemy · B: Enchanting · Shift+B: Smithing · T: Wait",
  "V: Heritage power · Shift+V: Omen power · H: Fame / Status · Y: Fast Travel Menu (Recall) · M: Map · Shift+M: Mark · F7: Mute",
  "N: Words of the Old Tongue · Shift+N: Speak the word · Great deeds bring awen",
  "C: Crouch (sneak) · E while undetected: Pickpocket · P: Pets · G: Followers",
  "O: Mount / Dismount · Shift+O: Saddlebag (mounted) · Buy horses from a village ostler",
  "Shift+1–3: Melee stance · Shift+4–6: Magic stance · CapsLock: Auto-run",
  "1–0: Quick Slots (F8: list) · F4: Toggle POV · F5/F9: Save/Load · F3: Debug Overlay",
  "In the pack: Shift+click to drop · At a trader: Shift+click to buy or sell a stack · Quest log: Follow marks a quest on the map and compass",
  "PrintScreen: Screenshot",
];

const EDITOR_CONTROLS: readonly string[] = [
  "F2: Toggle Map Editor",
  "N: Place Entity · T: Cycle Placement Type · D: Duplicate Selected",
  "G: Cycle Gizmo (Position/Rotation/Scale)",
  "P: New Patrol Group",
  "H: Cycle Terrain Tool · [ / ]: Sculpt Step",
  "F: Frame Selected · Shift+F: Frame All",
  "L: Toggle Layers Panel · Ctrl+M: Scene Notes",
  "Ctrl+Z: Undo · Ctrl+Y: Redo",
  "F6: Import Map · F7: Toggle Validation Panel",
  "F10: Open Quest Creator",
  "Shift+F10: Open NPC Creator",
  "F11: Open Editor Hub",
  "F12: Open Dialogue Creator",
  "Shift+F12: Open Item Creator",
  "Shift+F9: Open Faction Creator",
  "Shift+F8: Open Loot Table Creator",
  "Shift+F11: Open Spawn Creator",
  "Shift+F7: Open Content Bundle Dashboard",
  "Shift+F6: Open Asset Browser",
  "Shift+F5: Open Bundle Merge Assistant",
  "Ctrl+Shift+M: Open Mod Manifest Editor",
  "Esc: Exit Editor",
];

export const buildHelpOverlayLines = (isEditorEnabled: boolean): string[] => {
  if (!isEditorEnabled) {
    return ["Gameplay Controls", ...BASE_CONTROLS, "", "F1: Toggle this help overlay"];
  }

  return [
    "Editor Controls",
    ...EDITOR_CONTROLS,
    "",
    "Gameplay controls still work outside editor-only bindings.",
    "F1: Toggle this help overlay",
  ];
};

export const summarizeValidationReport = (report: MapValidationReport): string => {
  if (report.isValid) return "Map validation passed: no issues found.";

  const topCodes = new Map<string, number>();
  for (const issue of report.issues) {
    topCodes.set(issue.code, (topCodes.get(issue.code) ?? 0) + 1);
  }

  const summary = Array.from(topCodes.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([code, count]) => `${code} (${count})`)
    .join(", ");

  return `Map validation found ${report.issues.length} issue(s): ${summary}.`;
};
