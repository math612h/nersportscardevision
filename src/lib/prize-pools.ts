import type { EventSettings } from "./tracks";

export type PodiumPrize = { text: string; position: number };
export type PrizePool = {
  id: string;
  sponsor_id: string | null;
  sponsor_name: string | null;
  podium: PodiumPrize[];
  raffle: string[];
};

export function prizePools(settings: EventSettings): PrizePool[] {
  if (settings.prize_pools) return settings.prize_pools;
  return [{
    id: "legacy", sponsor_id: null, sponsor_name: null,
    podium: (settings.podium_prizes ?? []).map((text, i) => ({ text, position: i + 1 })),
    raffle: settings.raffle_prizes ?? [],
  }];
}

export function prizeCount(settings: EventSettings): number {
  return prizePools(settings).reduce((total, pool) => total +
    pool.podium.filter((p) => p.text.trim()).length + pool.raffle.filter((p) => p.trim()).length, 0);
}

export function groupedPrizePools(settings: EventSettings, sponsors: { id: string; name: string }[]) {
  const groups = new Map<string, { id: string; name: string; podium: PodiumPrize[]; raffle: string[] }>();
  for (const pool of prizePools(settings)) {
    const key = pool.sponsor_id ?? "none";
    const group = groups.get(key) ?? {
      id: key,
      name: sponsors.find((s) => s.id === pool.sponsor_id)?.name ?? pool.sponsor_name ?? (pool.sponsor_id ? "Tidligere sponsor" : "Uden sponsor"),
      podium: [], raffle: [],
    };
    group.podium.push(...pool.podium.filter((p) => p.text.trim()));
    group.raffle.push(...pool.raffle.filter((p) => p.trim()));
    groups.set(key, group);
  }
  return [...groups.values()].filter((group) => group.podium.length || group.raffle.length);
}

export function withPrizePools(settings: EventSettings, pools: PrizePool[]): EventSettings {
  const podium = pools.flatMap((pool) => pool.podium);
  const max = Math.max(0, ...podium.map((p) => p.position));
  return { ...settings, prize_pools: pools,
    podium_prizes: Array.from({ length: max }, (_, i) => podium.filter((p) => p.position === i + 1).map((p) => p.text).join(" + ")),
    raffle_prizes: pools.flatMap((pool) => pool.raffle),
  };
}

export function movePrize(pools: PrizePool[], from: string, to: string, kind: "podium" | "raffle", index: number): PrizePool[] {
  const source = pools.find((p) => p.id === from);
  if (!source || from === to || !pools.some((p) => p.id === to)) return pools;
  if (kind === "podium") {
    const prize = source.podium[index];
    if (!prize) return pools;
    return pools.map((p) => p.id === from ? { ...p, podium: p.podium.filter((_, i) => i !== index) } : p.id === to ? { ...p, podium: [...p.podium, prize] } : p);
  }
  const prize = source.raffle[index];
  if (prize === undefined) return pools;
  return pools.map((p) => p.id === from ? { ...p, raffle: p.raffle.filter((_, i) => i !== index) } : p.id === to ? { ...p, raffle: [...p.raffle, prize] } : p);
}
