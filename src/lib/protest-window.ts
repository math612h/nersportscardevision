import { raceDateFor, type ServerKey } from './league-servers';
export type ProtestTiming = { protest_open_delay_hours?: number | null; protest_window_hours?: number | null };
export function protestWindow(division: ProtestTiming & { race_date?: string | null; am_race_date?: string | null }, league: ProtestTiming, server: ServerKey, now = Date.now()) {
  const start = raceDateFor(division, server);
  const ts = start ? Date.parse(start) : NaN;
  const opens = ts + Number(division.protest_open_delay_hours ?? league.protest_open_delay_hours ?? 1) * 3600000;
  const closes = opens + Number(division.protest_window_hours ?? league.protest_window_hours ?? 24) * 3600000;
  return { opens: Number.isFinite(opens) ? opens : null, closes: Number.isFinite(closes) ? closes : null, state: !Number.isFinite(ts) ? 'unscheduled' : now < opens ? 'before' : now >= closes ? 'closed' : 'open' } as const;
}
/** Names remain visible; only verified numeric Discord IDs produce mentions. */
export function discordParty(name: string, discordId?: string | null) {
  const safe = name.replace(/@/g, '@\u200b').replace(/[<>]/g, '');
  return /^\d{17,20}$/.test(discordId ?? '') ? `${safe} (<@${discordId}>)` : safe;
}
