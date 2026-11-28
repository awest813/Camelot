const COMPASS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"] as const;

/** Which way (dx, dz) points, as a word (north is +z). */
export function compassWord(dx: number, dz: number): string {
  const sector = Math.round(Math.atan2(dx, dz) / (Math.PI / 4));
  return COMPASS[((sector % 8) + 8) % 8];
}

/** A distance in metres as folk would say it. */
export function roughDistance(metres: number): string {
  if (metres < 350) return "a short walk";
  if (metres < 900) return "half a mile or so";
  if (metres < 2000) return "about a mile";
  return `some ${Math.round(metres / 1600)} miles`;
}
