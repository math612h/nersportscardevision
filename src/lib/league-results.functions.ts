import { parseServerSetup, raceDateForResult, serverForResult } from "./league-servers";
import { createServerFn } from "@tanstack/react-start";
import { raceStatusFor } from "@/lib/result-status";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { parseLmuRaceFileServer } from "@/lib/lmu-parser-server";
import { normalizeCarClass, nameSimilarity } from "@/lib/lmu-parser";
import { joinerEligibilityByKey } from "@/lib/joiner-eligibility";

const inputSchema = z.object({
  leagueId: z.string().uuid(),
  divisionId: z.string().uuid(),
  xml: z.string().min(50).max(5_000_000),
  round: z.number().int().min(1).max(99).optional(),
  sessionType: z.enum(["race", "qualifying"]).default("race"),
  serverKey: z.enum(["server1", "server2"]).optional(),
});

type Matched = {
  user_id: string;
  driver_name: string;
  car_class: string;
  car_model: string | null;
  best_lap_ms: number | null;
  finish_ms: number | null;
  finished: boolean;
  position: number | null;
  laps: number | null;
  car_number: number | null;
  driver_category: string | null;
};

type StoredRaceRow = Record<string, unknown> & {
  user_id?: string;
  car_class?: string;
  driver_category?: string;
  class_position?: number;
  source_position?: number | null;
  finish_time_ms?: number;
  effective_ms?: number;
  laps?: number | null;
  points?: number;
  penalty_seconds?: number;
  penalty_points?: number;
  dns?: boolean;
  dnf?: boolean;
  dsq?: boolean;
  finished?: boolean;
  status?: string | null;
  joiner?: boolean;
};

// Fjern dobbeltrækker pr. kører+klasse: et rigtigt resultat erstatter en
// forældet DNS-række, og en DNS-række erstatter en forældet tiltrædelsesrække.
// Opstår fx når en kører genindmeldes efter en udmeldelse.
function dedupeStoredRaceRows(source: StoredRaceRow[]): StoredRaceRow[] {
  const rank = (r: StoredRaceRow) => (r.joiner ? 2 : r.dns || r.status === "dns" ? 1 : 0);
  const best = new Map<string, { row: StoredRaceRow; rank: number }>();
  const out: StoredRaceRow[] = [];
  for (const row of source) {
    const key = row.user_id && row.car_class ? `${row.user_id}|${row.car_class}` : null;
    if (!key) { out.push(row); continue; }
    const rk = rank(row);
    const cur = best.get(key);
    if (!cur) {
      best.set(key, { row, rank: rk });
      out.push(row);
    } else if (rk < cur.rank) {
      // Erstat den tidligere (dårligere) række på dens plads i outputtet.
      const i = out.indexOf(cur.row);
      if (i >= 0) out[i] = row;
      best.set(key, { row, rank: rk });
    }
  }
  return out;
}

function recalculateStoredRaceRows(
  source: StoredRaceRow[],
  pointsTable: number[],
  minFinishPercent: number,
  currentCategoryByUserClass: Map<string, string>,
) {
  const rows: StoredRaceRow[] = dedupeStoredRaceRows(source).map((row): StoredRaceRow => {
    // Tiltrædelsesrækker (joiner) røres aldrig af genberegning.
    if (row.joiner) return { ...row };
    const category = row.user_id && row.car_class
      ? currentCategoryByUserClass.get(`${row.user_id}|${row.car_class}`)
      : undefined;
    const finishMs = Number(row.finish_time_ms ?? 0);
    const penaltySeconds = Math.max(0, Number(row.penalty_seconds ?? 0));
    return {
      ...row,
      ...(category ? { driver_category: category } : {}),
      effective_ms: finishMs > 0 && !row.dnf && !row.dns
        ? finishMs + penaltySeconds * 1000
        : 0,
      class_position: 0,
      points: 0,
      finished: row.finished ?? (finishMs > 0 && !row.dnf && !row.dns),
      status: row.status ?? null,
    };
  });

  const groups = new Map<string, typeof rows>();
  for (const row of rows) {
    const key = `${row.car_class ?? ""}|${row.driver_category ?? ""}`;
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }

  for (const group of groups.values()) {
    const active = group.filter((row) =>
      !row.dns && (
        Number(row.source_position ?? 0) > 0 ||
        Number(row.effective_ms ?? 0) > 0 ||
        Number(row.laps ?? 0) > 0
      ),
    );
    active.sort((a, b) => {
      const laps = Number(b.laps ?? 0) - Number(a.laps ?? 0);
      if (laps !== 0) return laps;
      const aTime = Number(a.effective_ms ?? 0);
      const bTime = Number(b.effective_ms ?? 0);
      if (aTime > 0 && bTime > 0) return aTime - bTime;
      if (aTime > 0) return -1;
      if (bTime > 0) return 1;
      return Number(a.source_position ?? Number.MAX_SAFE_INTEGER) - Number(b.source_position ?? Number.MAX_SAFE_INTEGER);
    });

    const maxLaps = Math.max(0, ...active.map((row) => Number(row.laps ?? 0)));
    const minLaps = minFinishPercent > 0 && maxLaps > 0
      ? Math.ceil(maxLaps * minFinishPercent / 100)
      : 0;
    const eligible = active.filter((row) =>
      !row.dsq && (minLaps === 0 || Number(row.laps ?? 0) >= minLaps),
    );
    for (const row of group) {
      if (row.joiner) continue;
      row.status = raceStatusFor(
        { dns: row.dns, dnf: row.dnf, dsq: row.dsq, laps: row.laps, finished: row.finished },
        minLaps,
      );
    }
    eligible.forEach((row, index) => {
      row.class_position = index + 1;
      // Gem BRUTTO-point. Straffepoint trækkes fra i visningerne, så de aldrig
      // bliver trukket to gange.
      row.points = Math.max(0, Number(pointsTable[index] ?? 0));
    });

  }

  return rows;
}

async function syncStoredRaceRowsToLeagueResults(
  supabaseAdmin: any,
  divisionId: string,
  rows: StoredRaceRow[],
  leagueId?: string,
) {
  for (const row of rows) {
    if (row.joiner) continue;
    if (!row.user_id || !row.car_class || Number(row.class_position ?? 0) <= 0) continue;
    const { error } = await supabaseAdmin
      .from("league_results")
      .update({
        position: Number(row.class_position),
        points: Number(row.points ?? 0),
        time_penalty_ms: Math.round(Math.max(0, Number(row.penalty_seconds ?? 0)) * 1000),
        points_penalty: Math.max(0, Number(row.penalty_points ?? 0)),
        dsq: !!row.dsq,
        status: row.status ?? null,
      })
      .eq("division_id", divisionId)
      .eq("session_type", "race")
      .eq("user_id", row.user_id)
      .eq("car_class", row.car_class);
    if (error) throw new Error(error.message);
  }

  // Tiltrædelsesrækker har ingen placering og kan derfor ikke UPDATEs —
  // de synkes i stedet som delete + insert af status "joiner".
  if (leagueId) {
    const { error: delErr } = await supabaseAdmin
      .from("league_results")
      .delete()
      .eq("division_id", divisionId)
      .eq("session_type", "race")
      .eq("status", "joiner");
    if (delErr) throw new Error(delErr.message);
    const pending = rows.filter((row) => row.joiner && row.user_id && row.car_class);
    if (pending.length > 0) {
      // track er NOT NULL — find afdelingens bane/layout/runde fra en
      // eksisterende resultatrække, ellers fra selve afdelingen.
      const { data: sample } = await supabaseAdmin
        .from("league_results")
        .select("track,layout,round")
        .eq("division_id", divisionId)
        .limit(1)
        .maybeSingle();
      let track: string | null = sample?.track ?? null;
      let layout: string | null = sample?.layout ?? null;
      let round: number | null = sample?.round ?? null;
      if (!track) {
        const { data: div } = await supabaseAdmin
          .from("divisions")
          .select("name,track,layout,settings")
          .eq("id", divisionId)
          .maybeSingle();
        const ds = ((div as any)?.settings ?? {}) as Record<string, any>;
        track = (div as any)?.track ?? ds.track ?? (div as any)?.name ?? "Ukendt";
        layout = layout ?? (div as any)?.layout ?? ds.layout ?? null;
      }
      const joinerRows = pending.map((row) => ({
        user_id: row.user_id,
        league_id: leagueId,
        division_id: divisionId,
        car_class: row.car_class,
        position: null,
        points: Math.max(0, Number(row.points ?? 0)),
        session_type: "race",
        status: "joiner",
        track,
        layout,
        round,
      }));
      const { error: insErr } = await supabaseAdmin.from("league_results").insert(joinerRows);
      if (insErr) throw new Error(insErr.message);
    }
  }
}

// =============================================================
// Tiltrædelsespoint: kørere der tilmelder sig efter sæsonstart (eller
// skifter klasse) får ligaens joiner_points for hver allerede afholdte
// afdeling, hvor de ikke har et resultat i klassen. Rækkerne gemmes i
// afdelingens settings.results med joiner: true og synkes til
// league_results med status "joiner". Idempotent: opretter kun
// manglende rækker, fjerner overflødige, og opdaterer pointværdien.
// =============================================================
export async function ensureJoinerPoints(
  supabaseAdmin: any,
  leagueId: string,
  opts?: { userId?: string },
) {
  const { data: league, error: lErr } = await supabaseAdmin
    .from("leagues").select("id,points_system,server_setup").eq("id", leagueId).maybeSingle();
  if (lErr) throw new Error(lErr.message);
  if (!league) return { added: 0 };
  const joinerPoints = Math.max(0, Number((league.points_system as any)?.joiner_points ?? 8));
  if (joinerPoints <= 0) return { added: 0 };

  let entriesQuery = supabaseAdmin
    .from("entries")
    .select("user_id,driver_name,car_class,driver_category,car_number,created_at,division_id,waitlist")
    .eq("league_id", leagueId)
    .is("withdrawn_at", null)
    .eq("waitlist", false);
  if (opts?.userId) entriesQuery = entriesQuery.eq("user_id", opts.userId);
  const [{ data: entries, error: eErr }, { data: divisions, error: dErr }] = await Promise.all([
    entriesQuery,
    supabaseAdmin
      .from("divisions")
      .select("id,league_id,race_date,am_race_date,created_at,settings")
      .eq("league_id", leagueId),
  ]);
  if (eErr) throw new Error(eErr.message);
  if (dErr) throw new Error(dErr.message);

  const divInfo: { div: any; settings: any; results: StoredRaceRow[]; raceTs: number | null }[] = (divisions ?? []).map((div: any) => {
    const settings = ((div.settings as any) ?? {});
    const results: StoredRaceRow[] = Array.isArray(settings.results) ? settings.results : [];
    const raceTsRaw = div.race_date ?? settings.completed_at ?? div.created_at ?? null;
    const t = raceTsRaw ? new Date(raceTsRaw).getTime() : NaN;
    return { div, settings, results, raceTs: Number.isFinite(t) ? t : null };
  });
  // Reserver (tilmelding knyttet til én afdeling) får tiltrædelsespoint for
  // alle tidligere afdelinger, når de faktisk har kørt deres afdeling.
  const setup = parseServerSetup(league.server_setup);
  const perEntryDate = (d: any, e: any) => {
    const row = d.results.find((r: any) => r.user_id === e.user_id && r.car_class === e.car_class && !r.joiner) ?? e;
    const date = raceDateForResult(setup, d.div, row);
    return date ? Date.parse(date) : d.raceTs;
  };
  const eligibleFrom = joinerEligibilityByKey(
    (entries ?? []) as any[],
    divInfo.map((d) => ({ id: d.div.id, raceTs: d.raceTs, results: d.results as any, raceTsByUserClass: new Map((entries ?? []).map((e: any) => [`${e.user_id}|${e.car_class}`, perEntryDate(d, e)])) })),
  );
  // Detaljer (navn, kategori, nummer) — foretræk ligatilmeldingen frem for reservepladsen.
  const entryByKey = new Map<string, any>();
  for (const e of (entries ?? []) as any[]) {
    const key = `${e.user_id}|${e.car_class}`;
    const cur = entryByKey.get(key);
    if (!cur || (cur.division_id && !e.division_id)) entryByKey.set(key, e);
  }

  let added = 0;
  for (const { div, settings, results, raceTs } of divInfo) {
    if (results.length === 0) continue; // afdelingen er ikke afholdt endnu
    if (raceTs == null) continue;

    const realRows = results.filter((r) => !r.joiner);
    const realKeys = new Set(realRows.map((r) => `${r.user_id}|${r.car_class}`));
    const wanted = new Map<string, StoredRaceRow>();
    for (const [key, fromTs] of eligibleFrom) {
      if (realKeys.has(key)) continue;
      const e = entryByKey.get(key);
      if (!e) continue;
      const ownRaceTs = perEntryDate({ div, results, raceTs }, e);
      if (ownRaceTs == null || fromTs <= ownRaceTs || ownRaceTs > Date.now()) continue;
      if (!realRows.some(r => serverForResult(setup, r) === serverForResult(setup, e))) continue;
      wanted.set(key, {
        joiner: true,
        user_id: e.user_id,
        driver_name: e.driver_name ?? "",
        car_class: e.car_class,
        driver_category: e.driver_category ?? null,
        car_number: e.car_number ?? null,
        class_position: null as any,
        position: null as any,
        laps: null,
        best_lap_ms: null,
        points: joinerPoints,
        penalty_seconds: 0,
        penalty_points: 0,
        dns: false,
        dnf: false,
        dsq: false,
        finished: false,
        status: "joiner",
      });
    }

    // Behold kun de eksisterende joiner-rækker der stadig er gyldige,
    // og opdatér deres point til ligaens aktuelle værdi.
    // Ved bruger-scoped kald (fx lige efter en tilmelding) røres andre
    // brugeres joiner-rækker aldrig — ellers ville enhver tilmelding
    // slette alle andres tiltrædelsespoint.
    const keptJoiners = results
      .filter((r) => {
        if (!r.joiner) return false;
        if (opts?.userId && r.user_id !== opts.userId) return true;
        return wanted.has(`${r.user_id}|${r.car_class}`);
      })
      .map((r) => ({ ...r, points: joinerPoints, status: "joiner" }));
    const keptKeys = new Set(keptJoiners.map((r) => `${r.user_id}|${r.car_class}`));
    const newJoiners = Array.from(wanted.values()).filter((r) => !keptKeys.has(`${r.user_id}|${r.car_class}`));
    added += newJoiners.length;

    const removedCount = results.filter((r) => r.joiner).length - keptJoiners.length;
    if (newJoiners.length === 0 && removedCount === 0
      && keptJoiners.every((r) => Number(r.points) === joinerPoints)) continue;

    const next = [...realRows, ...keptJoiners, ...newJoiners];
    const { error: uErr } = await supabaseAdmin
      .from("divisions")
      .update({ settings: { ...settings, results: next as any } })
      .eq("id", div.id);
    if (uErr) throw new Error(uErr.message);
    await syncStoredRaceRowsToLeagueResults(supabaseAdmin, div.id, next, leagueId);
  }
  return { added };
}

// Kaldes efter en almindelig bruger tilmelder sig en liga — tildeler
// tiltrædelsespoint for allerede afholdte afdelinger i den valgte klasse.
export const ensureMyJoinerPoints = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ leagueId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return await ensureJoinerPoints(supabaseAdmin, data.leagueId, { userId: context.userId });
  });

// Admin: tildel/ret tiltrædelsespoint for hele ligaen (fx efter at
// stillingseditoren har gemt en afdeling, så reserver der kørte får point).
export const ensureLeagueJoinerPoints = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ leagueId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return await ensureJoinerPoints(supabaseAdmin, data.leagueId);
  });

async function matchDriversFromXml(
  xml: string,
  leagueId: string,
): Promise<{ matched: Matched[]; unmatched: string[]; track: string; layout: string | null }> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const [{ data: entries, error: eErr }, { data: allProfiles, error: pErr }] = await Promise.all([
    supabaseAdmin
      .from("entries")
      .select("user_id,driver_name,car_class,car_number,driver_category,waitlist")
      .is("withdrawn_at", null)
      .eq("league_id", leagueId),

    supabaseAdmin.from("profiles").select("id, lmu_name").not("lmu_name", "is", null),
  ]);
  if (eErr) throw new Error(eErr.message);
  if (pErr) throw new Error(pErr.message);

  const validEntries = (entries ?? []).filter((e: any) => !e.waitlist);
  const entryUserIds = new Set(validEntries.map((e: any) => e.user_id as string));
  const normalizeDriverName = (name?: string | null) =>
    (name ?? "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\s+/g, " ")
      .trim();
  const entryByDriverAndClass = new Map<string, string>();
  for (const e of validEntries as any[]) {
    const key = `${normalizeDriverName(e.driver_name)}|${normalizeCarClass(e.car_class)}`;
    if (e.driver_name && e.user_id && !entryByDriverAndClass.has(key)) entryByDriverAndClass.set(key, e.user_id);
  }
  const entryByUserClass = new Map<string, { car_number: number | null; driver_category: string | null }>();
  for (const e of validEntries as any[]) {
    entryByUserClass.set(`${e.user_id}|${normalizeCarClass(e.car_class)}`, {
      car_number: (e as any).car_number ?? null,
      driver_category: (e as any).driver_category ?? null,
    });
  }

  const parsed = parseLmuRaceFileServer(xml);
  const matched: Matched[] = [];
  const unmatched: string[] = [];
  for (const d of parsed.drivers) {
    const dn = d.name.trim().toLowerCase();
    let matchId: string | null = null;
    const exact = (allProfiles ?? []).find((p) => (p.lmu_name ?? "").trim().toLowerCase() === dn);
    if (exact) matchId = exact.id;
    else {
      let best = 0;
      for (const p of allProfiles ?? []) {
        const s = nameSimilarity(d.name, p.lmu_name ?? "");
        if (s >= 0.85 && s > best) { best = s; matchId = p.id; }
      }
    }
    const normalizedClass = normalizeCarClass(d.carClass);
    if (!matchId || !entryUserIds.has(matchId)) {
      matchId = entryByDriverAndClass.get(`${normalizeDriverName(d.name)}|${normalizedClass}`) ?? null;
    }
    if (!matchId || !entryUserIds.has(matchId)) { unmatched.push(d.name); continue; }
    const ent = entryByUserClass.get(`${matchId}|${normalizedClass}`);
    matched.push({
      user_id: matchId,
      driver_name: d.name,
      car_class: normalizedClass,
      car_model: d.carModel,
      best_lap_ms: d.bestLapMs,
      finish_ms: d.finishMs,
      finished: d.finished,
      position: d.position,
      laps: d.laps,
      car_number: ent?.car_number ?? null,
      driver_category: ent?.driver_category ?? null,
    });
  }
  return { matched, unmatched, track: parsed.track, layout: parsed.layout };
}

async function assertAdmin(userId: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: roles } = await supabaseAdmin
    .from("user_roles")
    .select("role")
    .eq("user_id", userId);
  if (!(roles ?? []).some((r: { role: string }) => r.role === "admin")) {
    throw new Error("Kun admins kan håndtere liga-resultater.");
  }
}

// Protester må også afgøres af stewards.
async function assertAdminOrSteward(userId: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: roles } = await supabaseAdmin
    .from("user_roles")
    .select("role")
    .eq("user_id", userId);
  if (!(roles ?? []).some((r: { role: string }) => r.role === "admin" || r.role === "steward")) {
    throw new Error("Kun admins og stewards kan afgøre protester.");
  }
}

// =============================================================
// Preview: parse XML + match drivers, NO writes.
// =============================================================
export const previewLeagueRaceResult = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => inputSchema.parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.userId);
    const { matched, unmatched, track, layout } = await matchDriversFromXml(data.xml, data.leagueId);
    return {
      track,
      layout,
      sessionType: data.sessionType,
      unmatched,
      rows: matched,
    };
  });

// =============================================================
// Publish: receives already-edited rows + penalties, writes results.
// Client is authoritative for positions/points (it recomputes live in UI).
// =============================================================
const publishRowSchema = z.object({
  user_id: z.string().uuid(),
  driver_name: z.string(),
  car_class: z.string(),
  car_model: z.string().nullable().optional(),
  car_number: z.number().int().nullable().optional(),
  driver_category: z.string().nullable().optional(),
  best_lap_ms: z.number().int().nullable().optional(),
  finish_ms: z.number().int().nullable().optional(),
  laps: z.number().int().nullable().optional(),
  position: z.number().int().min(1).max(999),
  points: z.number(),
  time_penalty_ms: z.number().int().min(0).default(0),
  position_penalty: z.number().int().min(0).default(0),
  points_penalty: z.number().min(0).default(0),
  dsq: z.boolean().default(false),
  dnf: z.boolean().default(false),
});

const publishSchema = z.object({
  leagueId: z.string().uuid(),
  divisionId: z.string().uuid(),
  track: z.string(),
  layout: z.string().nullable().optional(),
  round: z.number().int().min(1).max(99).optional(),
  serverKey: z.enum(["server1", "server2"]).optional(),
  sessions: z.array(z.object({
    sessionType: z.enum(["race", "qualifying"]),
    rows: z.array(publishRowSchema),
  })).min(1),
});

export const publishLeagueRaceResult = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => publishSchema.parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: division, error: dErr } = await supabaseAdmin.from("divisions").select("league_id,leagues(server_setup)").eq("id",data.divisionId).single();
    if (dErr) throw dErr;
    if (division.league_id !== data.leagueId) throw new Error("Afdeling tilhører ikke ligaen.");
    const setup = parseServerSetup(division.leagues?.server_setup);
    const keys = new Set(data.sessions.flatMap(session => session.rows.map(row => serverForResult(setup,row))));
    if (!data.serverKey && keys.size > 1) throw new Error("Vælg én server pr. upload.");
    const server = data.serverKey ?? [...keys][0] ?? "server1";
    const race = data.sessions.find(session => session.sessionType === "race")?.rows.map(r => ({
      ...r, class_position: r.position, source_position: r.position, finish_time_ms: r.finish_ms ?? 0,
      penalty_seconds: r.time_penalty_ms / 1000, penalty_points: r.points_penalty,
      server_key: server, status: r.dsq ? "dsq" : r.dnf ? "ret" : "classified",
    }));
    const quali = data.sessions.find(session => session.sessionType === "qualifying")?.rows.map(r => ({ ...r, class_position: r.position, server_key: server }));
    const { error } = await supabaseAdmin.rpc("save_server_results", { _division: data.divisionId, _server: server, _race: race ?? null, _quali: quali ?? null, _round: data.round });
    if (error) throw error;
    await ensureJoinerPoints(supabaseAdmin,data.leagueId);
    return { ok: true };
  });

// =============================================================
// LEGACY: kept for backward compat. Same behaviour as før.
// =============================================================
export const uploadLeagueRaceResult = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => inputSchema.parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const [{ data: league, error: lErr }, { data: division, error: dErr }] = await Promise.all([
      supabaseAdmin.from("leagues").select("id,points_system,server_setup").eq("id", data.leagueId).maybeSingle(),
      supabaseAdmin.from("divisions").select("id,league_id,track,layout,settings").eq("id", data.divisionId).maybeSingle(),
    ]);
    if (lErr) throw new Error(lErr.message);
    if (dErr) throw new Error(dErr.message);
    if (!league) throw new Error("Liga findes ikke.");
    if (!division || division.league_id !== data.leagueId) throw new Error("Afdeling tilhører ikke ligaen.");

    const { matched, unmatched, track, layout } = await matchDriversFromXml(data.xml, data.leagueId);
    if (matched.length === 0) {
      return { inserted: 0, leaderboard_inserted: 0, unmatched, note: "Ingen kørere matchede profiler." };
    }

    const pointsTable: number[] = Array.isArray((league.points_system as any)?.points_per_position)
      ? (league.points_system as any).points_per_position : [];
    const minFinishPct = Math.max(0, Math.min(100, Number((league.points_system as any)?.min_finish_percent ?? 0))) / 100;

    // Gruppér pr. bilklasse + kategori, så fx LMGT3 Pro og LMGT3 Am hver
    // måles mod deres egen klasses vinder (ikke hinanden eller LMP2).
    const groupKeyOf = (m: Matched) => `${m.car_class}|${m.driver_category ?? ""}`;
    const byClass = new Map<string, Matched[]>();
    for (const m of matched) {
      const k = groupKeyOf(m);
      if (!byClass.has(k)) byClass.set(k, []);
      byClass.get(k)!.push(m);
    }
    const dnfFlag = new Map<Matched, boolean>();
    if (minFinishPct > 0 && data.sessionType === "race") {
      for (const [, arr] of byClass) {
        const maxLaps = arr.reduce((mx, d) => Math.max(mx, d.laps ?? 0), 0);
        if (maxLaps <= 0) continue;
        const threshold = minFinishPct * maxLaps;
        for (const d of arr) if ((d.laps ?? 0) < threshold) dnfFlag.set(d, true);
      }
    }
    const resultRows: any[] = [];
    for (const [groupKey, arr] of byClass) {
      const carClass = arr[0]?.car_class ?? groupKey.split("|")[0];
      const allHavePos = arr.every((d) => d.position != null);
      let ordered: typeof arr;
      if (allHavePos) ordered = [...arr].sort((a, b) => (a.position! - b.position!));
      else if (data.sessionType === "qualifying") {
        // Quali: sortér udelukkende efter hurtigste omgang. Antal omgange og
        // finish-status er irrelevant — det handler kun om bedste tid.
        ordered = [...arr].sort((a, b) =>
          (a.best_lap_ms ?? Number.MAX_SAFE_INTEGER) - (b.best_lap_ms ?? Number.MAX_SAFE_INTEGER),
        );
      } else {
        const finished = arr.filter((d) => d.finished && d.finish_ms != null)
          .sort((a, b) => ((b.laps ?? 0) - (a.laps ?? 0)) || ((a.finish_ms ?? Number.MAX_SAFE_INTEGER) - (b.finish_ms ?? Number.MAX_SAFE_INTEGER)));
        const unfinished = arr.filter((d) => !(d.finished && d.finish_ms != null))
          .sort((a, b) => ((b.laps ?? 0) - (a.laps ?? 0)) || ((a.best_lap_ms ?? Number.MAX_SAFE_INTEGER) - (b.best_lap_ms ?? Number.MAX_SAFE_INTEGER)));
        ordered = [...finished, ...unfinished];
      }
      const nonDnf = ordered.filter((d) => !dnfFlag.get(d));
      const dnfs = ordered.filter((d) => dnfFlag.get(d));
      ordered = [...nonDnf, ...dnfs];
      ordered.forEach((d, idx) => {
        const position = idx + 1;
        const isDnf = !!dnfFlag.get(d);
        const points = isDnf ? 0 : (pointsTable[idx] ?? 0);
        resultRows.push({
          user_id: d.user_id, league_id: data.leagueId, division_id: data.divisionId,
          round: data.round ?? null, track, layout, car_class: carClass, car_model: d.car_model,
          best_lap_ms: d.best_lap_ms, position, points: data.sessionType === "qualifying" ? 0 : points,
          session_type: data.sessionType, laps: d.laps, _dnf: isDnf,
        });
      });
    }

    const setup = parseServerSetup(league.server_setup);
    const keys = new Set(matched.map(row => serverForResult(setup,row)));
    if (!data.serverKey && keys.size > 1) throw new Error("Vælg én server pr. upload.");
    const server = data.serverKey ?? [...keys][0] ?? "server1";
    const copy = resultRows.map(r => {
      const entry = matched.find(m => m.user_id === r.user_id && m.car_class === r.car_class);
      return { ...r, driver_name: entry?.driver_name ?? "Kører", driver_category: entry?.driver_category ?? null, car_number: entry?.car_number ?? null,
        class_position: r.position, source_position: r.position, finish_time_ms: entry?.finish_ms ?? 0, server_key: server,
        dns: false, dnf: !!r._dnf, status: r._dnf ? "dnf" : "classified" };
    });
    const { error: saveError } = await supabaseAdmin.rpc("save_server_results", { _division: data.divisionId, _server: server,
      _race: data.sessionType === "race" ? copy : null, _quali: data.sessionType === "qualifying" ? copy : null, _round: data.round });
    if (saveError) throw saveError;
    await ensureJoinerPoints(supabaseAdmin, data.leagueId);
    // DNS-grænsen håndhæves først ved bekræftelse af resultaterne.
    return { inserted: resultRows.length, leaderboard_inserted: 0, unmatched, track, layout };
  });

// Slet gemte resultater for en afdeling. Bruges når admins vil starte forfra
// på en afdeling. Kan afgrænses til én session (race/qualifying) eller begge.
const deleteSchema = z.object({
  leagueId: z.string().uuid(),
  divisionId: z.string().uuid(),
  sessionType: z.enum(["race", "qualifying", "both"]).default("both"),
  clearDivisionSettings: z.boolean().default(true),
});

export const deleteLeagueRaceResults = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => deleteSchema.parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: division, error: dErr } = await supabaseAdmin
      .from("divisions").select("id,league_id,settings").eq("id", data.divisionId).maybeSingle();
    if (dErr) throw new Error(dErr.message);
    if (!division || division.league_id !== data.leagueId) throw new Error("Afdeling tilhører ikke ligaen.");

    let q = supabaseAdmin.from("league_results").delete({ count: "exact" }).eq("division_id", data.divisionId);
    if (data.sessionType !== "both") q = q.eq("session_type", data.sessionType);
    const { error: delErr, count } = await q;
    if (delErr) throw new Error(delErr.message);

    if (data.clearDivisionSettings && data.sessionType !== "qualifying") {
      const currentSettings = (division.settings as any) ?? {};
      const newSettings = { ...currentSettings, completed: false, results: [] };
      const { error: uErr } = await supabaseAdmin
        .from("divisions").update({ settings: newSettings }).eq("id", data.divisionId);
      if (uErr) throw new Error(uErr.message);
    }

    return { deleted: count ?? 0 };
  });

// =============================================================
// Genberegn point for hele ligaen ud fra ligaens aktuelle pointtabel.
// Opdaterer BÅDE league_results og afdelingernes kopi i settings.results,
// så de to aldrig kommer ud af sync.
// =============================================================
const recalcSchema = z.object({ leagueId: z.string().uuid() });

export const recalcLeaguePoints = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => recalcSchema.parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: league, error: lErr } = await supabaseAdmin
      .from("leagues").select("id,points_system,server_setup").eq("id", data.leagueId).maybeSingle();
    if (lErr) throw new Error(lErr.message);
    if (!league) throw new Error("Liga findes ikke.");
    const table: number[] = Array.isArray((league.points_system as any)?.points_per_position)
      ? (league.points_system as any).points_per_position.map((n: any) => Number(n) || 0)
      : [];

    const { data: divisions, error: dErr } = await supabaseAdmin
      .from("divisions").select("id,settings").eq("league_id", data.leagueId);
    if (dErr) throw new Error(dErr.message);

    let updatedRows = 0;
    for (const div of divisions ?? []) {
      const settings = ((div.settings as any) ?? {});
      const copy: StoredRaceRow[] = Array.isArray(settings.results) ? settings.results : [];
      if (copy.length === 0) continue;
      const { data: entries, error: eErr } = await supabaseAdmin
        .from("entries")
        .select("user_id,car_class,driver_category")
        .eq("league_id", data.leagueId)
        .is("division_id", null);
      if (eErr) throw new Error(eErr.message);
      const categoryMap = new Map<string, string>();
      for (const entry of entries ?? []) {
        if (entry.driver_category) categoryMap.set(`${entry.user_id}|${entry.car_class}`, entry.driver_category);
      }
      const next = recalculateStoredRaceRows(
        copy,
        table,
        Math.max(0, Math.min(100, Number((league.points_system as any)?.min_finish_percent ?? 0))),
        categoryMap,
      );
      updatedRows += next.filter((row, index) =>
        Number(row.class_position ?? 0) !== Number(copy[index]?.class_position ?? 0) ||
        Number(row.points ?? 0) !== Number(copy[index]?.points ?? 0) ||
        row.driver_category !== copy[index]?.driver_category,
      ).length;
      const { error: settingsError } = await supabaseAdmin
        .from("divisions")
        .update({ settings: { ...settings, results: next } })
        .eq("id", div.id);
      if (settingsError) throw new Error(settingsError.message);
      await syncStoredRaceRowsToLeagueResults(supabaseAdmin, div.id, next, data.leagueId);
    }

    // Tildel/ret tiltrædelsespoint for sene tilmeldinger på tværs af afdelinger.
    await ensureJoinerPoints(supabaseAdmin, data.leagueId);
    // DNS-grænsen håndhæves først ved bekræftelse af resultaterne.

    return { updatedRows };
  });

const protestRulingSchema = z.object({
  protestId: z.string().uuid(),
  outcome: z.enum(["no_penalty", "warning", "time_penalty", "point_penalty", "disqualified"]),
  reason: z.string().trim().min(1).max(2000),
  seconds: z.number().min(0).default(0),
  points: z.number().min(0).default(0),
  penalizedUserIds: z.array(z.string().uuid()),
});

type AppliedPenalty = { seconds?: number; points?: number; dsq?: boolean };

export const applyProtestRuling = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => protestRulingSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("rule_server_protest", {
      _protest: data.protestId, _outcome: data.outcome, _reason: data.reason,
      _targets: data.penalizedUserIds, _seconds: data.seconds, _points: data.points,
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });



// =============================================================
// Bekræft / afbekræft resultater for en afdeling.
// "Bekræftet" betyder at resultaterne er endelige (straffe tilføjet).
// =============================================================
const confirmSchema = z.object({
  leagueId: z.string().uuid(),
  divisionId: z.string().uuid(),
  confirmed: z.boolean(),
  serverKey: z.enum(["server1", "server2", "both"]).default("both"),
});

export const setResultsConfirmed = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => confirmSchema.parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: division, error: dErr } = await supabaseAdmin
      .from("divisions").select("id,league_id,settings").eq("id", data.divisionId).maybeSingle();
    if (dErr) throw new Error(dErr.message);
    if (!division || division.league_id !== data.leagueId) throw new Error("Afdeling tilhører ikke ligaen.");

    const { error: uErr } = await context.supabase.rpc("confirm_server_results", { _division: data.divisionId, _server: data.serverKey, _confirmed: data.confirmed });
    if (uErr) throw new Error(uErr.message);

    // Bekræftede resultater er endelige — først nu må DNS-grænsen håndhæves,
    // så en fejlagtig upload aldrig kan udløse en udmeldelse.
    if (data.confirmed) {
      try {
        const { enforceDnsLimit } = await import("./dns-limit.server");
        await enforceDnsLimit(supabaseAdmin, data.leagueId);
      } catch (e) { console.error("enforceDnsLimit failed", e); }
    }
    return { confirmed: data.confirmed };
  });

// =============================================================
// Udgiv / skjul resultater for en afdeling.
// "Udgivet" betyder at resultaterne er synlige for brugerne (men endnu
// ikke nødvendigvis bekræftede/endelige).
// =============================================================
const publishVisibilitySchema = z.object({
  leagueId: z.string().uuid(),
  divisionId: z.string().uuid(),
  published: z.boolean(),
});

export const setResultsPublished = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => publishVisibilitySchema.parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: division, error: dErr } = await supabaseAdmin
      .from("divisions").select("id,league_id,settings").eq("id", data.divisionId).maybeSingle();
    if (dErr) throw new Error(dErr.message);
    if (!division || division.league_id !== data.leagueId) throw new Error("Afdeling tilhører ikke ligaen.");

    const prev = ((division.settings as any) ?? {});
    const newSettings = {
      ...prev,
      results_published: data.published,
      results_published_at: data.published ? new Date().toISOString() : null,
      results_published_by: data.published ? context.userId : null,
      ...(data.published ? {} : { results_confirmed: false, results_confirmed_at: null }),
    };
    const { error: uErr } = await supabaseAdmin
      .from("divisions").update({ settings: newSettings }).eq("id", data.divisionId);
    if (uErr) throw new Error(uErr.message);
    return { published: data.published };
  });


export const enforceLeagueDnsLimit = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ leagueId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { enforceDnsLimit } = await import("./dns-limit.server");
    return await enforceDnsLimit(supabaseAdmin, data.leagueId);
  });
