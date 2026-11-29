/** An item's facts in a line, for the inventory and the trader's table. */
import type { Item } from "../systems/inventory-system";

/** What an item does and weighs: "Damage 10 · Weight 3.5 · Value 80" (heals, armour, …). */
export function itemFacts(item: Item, withValue = true): string {
  const st = (item.stats ?? {}) as Record<string, unknown>;
  const n = (k: string) => (typeof st[k] === "number" && (st[k] as number) > 0 ? (st[k] as number) : 0);
  const facts: string[] = [];
  if (n("damage")) facts.push(`Damage ${n("damage")}`);
  if (n("armor")) facts.push(`Armour ${n("armor")}`);
  if (n("heal")) facts.push(`Restores ${n("heal")} health`);
  if (n("magicka")) facts.push(`Restores ${n("magicka")} magicka`);
  if (n("stamina")) facts.push(`Restores ${n("stamina")} stamina`);
  if (n("nutrition")) facts.push("Food");
  const ench = st.enchantment as { magnitude?: number } | undefined;
  if (ench && typeof ench.magnitude === "number") facts.push(`Enchanted (+${ench.magnitude})`);
  if (typeof item.weight === "number" && item.weight > 0) facts.push(`Weight ${Math.round(item.weight * 10) / 10}`);
  if (withValue && n("value")) facts.push(`Value ${n("value")}`);
  return facts.join(" · ");
}
