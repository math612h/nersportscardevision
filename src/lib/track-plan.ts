import { LMU_TRACKS } from "@/lib/tracks";

export type TrackMode = "fixed" | "tba" | "poll";
export type PollOption = { track: string; layout: string | null };

export type DivisionTrackFields = {
  track?: string | null;
  layout?: string | null;
  track_mode?: string | null;
  tba_reveal_at?: string | null;
  poll_options?: unknown;
  poll_opens_at?: string | null;
  poll_closes_at?: string | null;
  track_resolved_at?: string | null;
};

export function parsePollOptions(v: unknown): PollOption[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((o): o is { track: unknown; layout?: unknown } => !!o && typeof o === "object" && "track" in o)
    .map((o) => ({ track: String(o.track), layout: o.layout ? String(o.layout) : null }));
}

export type TrackDisplay =
  | { kind: "track"; track: string | null; layout: string | null; resolvedByPoll: boolean }
  | { kind: "tba"; revealAt: string | null }
  | { kind: "poll"; options: PollOption[]; phase: "upcoming" | "open" | "closed"; opensAt: string | null; closesAt: string | null };

/** What the public calendar should show for a division right now. */
export function divisionTrackDisplay(d: DivisionTrackFields, now = new Date()): TrackDisplay {
  const mode = d.track_mode ?? "fixed";
  if (mode === "tba" && !d.track) return { kind: "tba", revealAt: d.tba_reveal_at ?? null };
  if (mode === "poll" && !d.track) {
    const o = d.poll_opens_at ? new Date(d.poll_opens_at) : null;
    const c = d.poll_closes_at ? new Date(d.poll_closes_at) : null;
    const phase = o && now < o ? "upcoming" : c && now >= c ? "closed" : "open";
    return { kind: "poll", options: parsePollOptions(d.poll_options), phase, opensAt: d.poll_opens_at ?? null, closesAt: d.poll_closes_at ?? null };
  }
  return { kind: "track", track: d.track ?? null, layout: d.layout ?? null, resolvedByPoll: mode === "poll" };
}

/** Percentages that always sum to 100 (largest remainder). */
export function pollPercentages(votes: number[]): number[] {
  const total = votes.reduce((a, b) => a + b, 0);
  if (total === 0) return votes.map(() => 0);
  const raw = votes.map((v) => (v / total) * 100);
  const floor = raw.map(Math.floor);
  let rest = 100 - floor.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) { if (rest <= 0) break; floor[i] = (floor[i] ?? 0) + 1; rest--; }
  return floor;
}

export function trackKey(track: string, layout: string | null): string {
  const idx = LMU_TRACKS.findIndex((t) => t.name.toLowerCase() === track.toLowerCase());
  const t = LMU_TRACKS[idx];
  if (!t) return `0::${LMU_TRACKS[0]?.layouts[0] ?? ""}`;
  return `${idx}::${layout && t.layouts.includes(layout) ? layout : t.layouts[0]}`;
}

export function optionFromKey(key: string): PollOption {
  const [i, layout] = key.split("::");
  const t = LMU_TRACKS[Number(i)];
  return { track: t?.name ?? "", layout: layout || null };
}
