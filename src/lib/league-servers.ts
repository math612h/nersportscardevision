// Season server setup: which classes race on server 1 vs server 2 and when.
export type ServerKey = "server1" | "server2";
export type ServerSetup = { server1_name: string; server2_name: string; server2_classes: string[] };

export const classKey = (carClass: string | null | undefined, category: string | null | undefined) =>
  `${(carClass ?? "").trim()}|${(category ?? "").trim()}`;

export function parseServerSetup(raw: unknown): ServerSetup {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const s1 = typeof r["server1_name"] === "string" && r["server1_name"].trim() ? r["server1_name"].trim() : "Pro-serveren";
  const s2 = typeof r["server2_name"] === "string" && r["server2_name"].trim() ? r["server2_name"].trim() : "Am-serveren";
  const cls = Array.isArray(r["server2_classes"]) ? r["server2_classes"].filter((x): x is string => typeof x === "string") : [];
  return { server1_name: s1, server2_name: s2, server2_classes: cls };
}

/** A class is on server 2 if listed exactly, or if its whole car class is listed ("LMGT3|"). */
export function serverForClass(setup: ServerSetup, carClass: string | null | undefined, category: string | null | undefined): ServerKey {
  const exact = classKey(carClass, category);
  const whole = classKey(carClass, "");
  return setup.server2_classes.includes(exact) || setup.server2_classes.includes(whole) ? "server2" : "server1";
}

export function serverName(setup: ServerSetup, key: ServerKey) {
  return key === "server2" ? setup.server2_name : setup.server1_name;
}

export type ResultServerScope = ServerKey | "both";
export type ResultUploadServer = "pro" | "am" | "both";
export function resultUploadOptions(setup: ServerSetup) {
  const options: Array<{ server: ResultUploadServer; scope: ResultServerScope; name: string }> = [
    { server: "pro", scope: "server1", name: setup.server1_name },
  ];
  if (setup.server2_classes.length > 0) options.push(
    { server: "am", scope: "server2", name: setup.server2_name },
    { server: "both", scope: "both", name: "Samlet felt" },
  );
  return options;
}
export function resultInScope(setup: ServerSetup, row: ServerRaceRow, scope: ResultServerScope) {
  return scope === "both" || serverForResult(setup, row) === scope;
}

/** Race start for a server; server 2 falls back to the shared date when it has none. */
export function raceDateFor(div: { race_date?: string | null; am_race_date?: string | null }, key: ServerKey): string | null {
  return key === "server2" ? (div.am_race_date ?? div.race_date ?? null) : (div.race_date ?? null);
}

export function hasSplitDates(div: { race_date?: string | null; am_race_date?: string | null }) {
  return !!div.am_race_date && div.am_race_date !== div.race_date;
}

/** Latest start of any server: the division is "upcoming" until this passes. */
export function lastStart(div: { race_date?: string | null; am_race_date?: string | null }): string | null {
  const a = div.race_date ? Date.parse(div.race_date) : NaN;
  const b = div.am_race_date ? Date.parse(div.am_race_date) : NaN;
  const m = Math.max(isNaN(a) ? -Infinity : a, isNaN(b) ? -Infinity : b);
  return Number.isFinite(m) ? new Date(m).toISOString() : null;
}

export type ServerRaceRow = { car_class?: string | null; driver_category?: string | null; source_server?: string | null; server_key?: string | null };
export function serverForResult(setup: ServerSetup, row: ServerRaceRow): ServerKey {
  if (row.server_key === 'server2' || row.source_server === 'am') return 'server2';
  if (row.server_key === 'server1' || row.source_server === 'pro') return 'server1';
  return serverForClass(setup, row.car_class, row.driver_category);
}
export function raceDateForResult(setup: ServerSetup, division: { race_date?: string | null; am_race_date?: string | null }, row: ServerRaceRow) {
  return raceDateFor(division, serverForResult(setup, row));
}
/** Shared dates produce one schedule line, split dates retain each server's name. */
export function serverSchedule(setup: ServerSetup, division: { name: string; race_date?: string | null; am_race_date?: string | null }) {
  return (hasSplitDates(division) ? ['server1', 'server2'] as const : ['server1'] as const).map(key => ({ name: hasSplitDates(division) ? `${division.name} · ${serverName(setup, key)}` : `${division.name} · ${setup.server1_name} / ${setup.server2_name}`, date: raceDateFor(division, key), server: key }));
}
