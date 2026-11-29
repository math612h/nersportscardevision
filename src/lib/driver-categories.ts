// Browser-safe category ordering shared by setup, standings and signup logic.
export const DRIVER_CATEGORIES = ["Pro", "Pro-Am", "Am", "Open"] as const;

export function categoryRank(category: string): number {
  switch (category.trim().toLowerCase().replace(/[\s_-]+/g, "")) {
    case "pro": return 0;
    case "proam": return 1;
    case "am": return 2;
    case "open": return 3;
    default: return 4;
  }
}

export function compareCategories(a: string, b: string): number {
  return categoryRank(a) - categoryRank(b) || a.localeCompare(b, "da");
}

/** Keep car classes in their existing order, sort categories inside each class. */
export function sortClassCategoryKeys(keys: string[], separator = " · "): string[] {
  const classes = new Map<string, number>();
  for (const key of keys) {
    const cls = key.split(separator)[0] ?? "";
    if (!classes.has(cls)) classes.set(cls, classes.size);
  }
  return [...keys].sort((a, b) => {
    const [ac = "", at = ""] = a.split(separator);
    const [bc = "", bt = ""] = b.split(separator);
    return (classes.get(ac) ?? 0) - (classes.get(bc) ?? 0) || compareCategories(at, bt);
  });
}

/** Three tiers use relative class rating; empty fields use the class percentile. */
export function threeTierCategory(input: {
  score: number | null;
  peerScores: number[];
  percentile: number | null;
}): "Pro" | "Pro-Am" | "Am" {
  let percentile = input.percentile;
  const ownScore = input.score;
  const peers = input.peerScores.filter(Number.isFinite);
  if (ownScore != null && Number.isFinite(ownScore) && peers.length >= 2) {
    const lower = peers.filter((score) => score < ownScore).length;
    const equal = peers.filter((score) => score === ownScore).length;
    percentile = 100 * (lower + equal / 2) / peers.length;
  }
  if (percentile == null || !Number.isFinite(percentile)) return "Am";
  if (percentile >= 200 / 3) return "Pro";
  if (percentile >= 100 / 3) return "Pro-Am";
  return "Am";
}