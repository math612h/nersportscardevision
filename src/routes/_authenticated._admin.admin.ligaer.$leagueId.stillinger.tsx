import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Save, Check, Upload, Trash2, Eye, EyeOff, Calculator, Send, ChevronsUpDown } from "lucide-react";
import { toast } from "sonner";
import { ResultStatusBadge } from "@/components/ResultStatusBadge";
import { raceStatusFor, qualiStatusFor, type ResultStatus } from "@/lib/result-status";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import type { ClassConfig } from "@/lib/tracks";
import { classDisplayName } from "@/lib/class-display";
import { parseServerSetup, serverName, type ServerSetup } from "@/lib/league-servers";
import { sortClassCategoryKeys } from "@/lib/driver-categories";
import { parseLmuRaceFile, normalizeCarClass, findBestNameMatch } from "@/lib/lmu-parser";
import { deleteLeagueRaceResults, setResultsConfirmed, setResultsPublished, recalcLeaguePoints, enforceLeagueDnsLimit, ensureLeagueJoinerPoints } from "@/lib/league-results.functions";
import { isResultsPublished } from "@/lib/results-visibility";
import { ResultsStatusBadge } from "@/components/ResultsStatusBadge";
import { seatCap, isSplitClass } from "@/lib/class-capacity";
import { postLeagueStandingsToDiscord } from "@/lib/discord-standings.functions";
import { ShareStandingsImageButton } from "@/components/ShareStandingsImage";

export const Route = createFileRoute("/_authenticated/_admin/admin/ligaer/$leagueId/stillinger")({
  component: AdminStandings,
  head: () => ({ meta: [
    { title: "Resultater og stillinger – LMU Danmark kontrolpanel" },
    { name: "description", content: "Administrér ligaens resultater og del klassernes samlede stillinger." },
    { property: "og:title", content: "Resultater og stillinger – LMU Danmark kontrolpanel" },
    { property: "og:description", content: "Administrér ligaens resultater og del klassernes samlede stillinger." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
});

const DEFAULT_POINTS_TABLE = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];

function PostStandingsButton({ leagueId }: { leagueId: string }) {
  const post = useServerFn(postLeagueStandingsToDiscord);
  const [sending, setSending] = useState(false);
  const handle = async () => {
    if (sending) return;
    if (!confirm("Sende den aktuelle stilling til liga-kanalen på Discord?")) return;
    setSending(true);
    try {
      const res = await post({ data: { leagueId } });
      toast.success(`Stillinger sendt til Discord (${res.sections} tabeller).`);
    } catch (e) {
      toast.error((e as Error).message || "Kunne ikke sende til Discord.");
    } finally {
      setSending(false);
    }
  };
  return (
    <Button variant="outline" size="sm" onClick={handle} disabled={sending}>
      <Send className="h-3 w-3 mr-1" />
      {sending ? "Sender..." : "Opdater stillinger på Discord"}
    </Button>
  );
}

type SessionKind = "race" | "qualifying";

type ServerKind = "pro" | "am";

type DraftRow = {
  entry_id: string;
  user_id: string;
  car_number: number;
  driver_name: string;
  car_class: string;
  driver_category: string;
  // Race
  time_str: string;          // finish time m:ss.xxx
  laps: number | null;
  penalty_seconds: number;
  penalty_points: number;
  dnf: boolean;
  dns: boolean;
  race_position: number | null;
  best_lap_ms: number | null;
  source_server: "pro" | "am" | null;
  // Quali
  q_best_str: string;        // best lap m:ss.xxx
  q_dns: boolean;
  q_nt: boolean;             // kørte omgange, men ingen godkendt tid
  q_laps: number | null;
  withdrawn: boolean;
  waitlist: boolean;
  reserve: boolean;
};

type EntryRec = {
  id: string;
  user_id: string;
  driver_name: string;
  car_class: string;
  driver_category: string;
  car_number: number;
  waitlist: boolean;
  created_at: string;
  withdrawn_at?: string | null;
  division_id?: string | null;
};

function parseTimeToMs(s: string): number | null {
  const t = s.trim();
  if (!t) return null;
  const m = t.match(/^(?:(\d+):)?(\d{1,2})(?:\.(\d{1,3}))?$/);
  if (!m) return null;
  const mm = m[1] ? parseInt(m[1], 10) : 0;
  const ss = parseInt(m[2], 10);
  const ms = m[3] ? parseInt(m[3].padEnd(3, "0"), 10) : 0;
  return mm * 60_000 + ss * 1000 + ms;
}

function msToStr(ms: number): string {
  const total = Math.max(0, Math.round(ms));
  const mm = Math.floor(total / 60_000);
  const rest = total - mm * 60_000;
  const ss = Math.floor(rest / 1000);
  const mss = rest - ss * 1000;
  return `${mm}:${String(ss).padStart(2, "0")}.${String(mss).padStart(3, "0")}`;
}

function AdminStandings() {
  const { leagueId } = useParams({ from: "/_authenticated/_admin/admin/ligaer/$leagueId/stillinger" });
  const qc = useQueryClient();
  const [divisionId, setDivisionId] = useState<string>("");

  const { data: league } = useQuery({
    queryKey: ["league-admin", leagueId],
    queryFn: async () => {
      const { data, error } = await supabase.from("leagues").select("*").eq("id", leagueId).single();
      if (error) throw error;
      return data;
    },
  });

  const { data: divisions } = useQuery({
    queryKey: ["divisions-admin", leagueId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("divisions")
        .select("id,name,league_id,settings,race_date,track,layout")
        .eq("league_id", leagueId)
        .order("race_date", { ascending: true, nullsFirst: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const { data: entries } = useQuery({
    queryKey: ["league-entries-for-standings", leagueId],
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("entries")
        .select("id,user_id,driver_name,car_class,driver_category,car_number,waitlist,created_at,withdrawn_at,division_id")
        .eq("league_id", leagueId)
        .order("created_at", { ascending: true });
      if (error) throw error;
      return (data ?? []) as EntryRec[];
    },
  });


  useEffect(() => {
    if (!divisionId && divisions && divisions.length > 0) setDivisionId(divisions[0].id);
  }, [divisions, divisionId]);

  const division = divisions?.find((d: any) => d.id === divisionId);
  const configs: ClassConfig[] = Array.isArray((league as any)?.class_configs) ? (league as any).class_configs : [];
  const serverSetup = parseServerSetup((league as any)?.server_setup);
  const leaguePoints: number[] = (() => {
    const arr = (league as any)?.points_system?.points_per_position;
    return Array.isArray(arr) && arr.length > 0 ? arr.map((n: any) => Number(n) || 0) : DEFAULT_POINTS_TABLE;
  })();
  const minFinishPercent: number = Math.max(0, Math.min(100, Number((league as any)?.points_system?.min_finish_percent ?? 0)));

  return (
    <div className="space-y-4">
      <Link to="/admin/ligaer" className="inline-flex items-center gap-1 text-sm text-muted-foreground">
        <ArrowLeft className="h-3 w-3" /> Ligaer
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold">Stillinger</h1>
          {league && <p className="mt-1 text-sm text-muted-foreground">{league.name}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <ShareStandingsImageButton leagueId={leagueId} />
          <PostStandingsButton leagueId={leagueId} />
        </div>
      </div>

      {(!divisions || divisions.length === 0) && (
        <Card><CardContent className="py-6 text-center text-sm text-muted-foreground">Opret en afdeling først.</CardContent></Card>
      )}

      {divisions && divisions.length > 0 && (
        <div className="space-y-2">
          <Label>Vælg afdeling</Label>
          <Select value={divisionId} onValueChange={setDivisionId}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {divisions.map((d: any) => (
                <SelectItem key={d.id} value={d.id}>
                  {d.name}{d.settings?.completed ? " · Afsluttet" : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {division && entries && divisions && (
        <DivisionEditor
          key={division.id}
          division={division}
          allDivisions={divisions}
          entries={entries.filter((e) => e.car_number != null && !e.division_id)}
          reserveEntries={entries.filter((e) => e.car_number != null && e.division_id === division.id && !e.withdrawn_at)}
          configs={configs}
          serverSetup={serverSetup}
          pointsTable={leaguePoints}
          minFinishPercent={minFinishPercent}
          onSaved={() => {
            qc.invalidateQueries({ queryKey: ["divisions-admin", leagueId] });
            qc.invalidateQueries({ queryKey: ["league-results", leagueId] });
            qc.invalidateQueries({ queryKey: ["league-entries-for-standings", leagueId] });
            qc.invalidateQueries({ queryKey: ["league-signups", leagueId] });
          }}
        />
      )}
    </div>
  );
}

function DivisionEditor({
  division,
  allDivisions,
  entries,
  reserveEntries,
  configs,
  serverSetup,
  pointsTable,
  minFinishPercent,
  onSaved,
}: {
  division: any;
  allDivisions: any[];
  entries: EntryRec[];
  reserveEntries: EntryRec[];
  configs: ClassConfig[];
  serverSetup: ServerSetup;
  pointsTable: number[];
  minFinishPercent: number;
  onSaved: () => void;
}) {
  const existingRace: any[] = Array.isArray(division.settings?.results) ? division.settings.results : [];
  const existingQuali: any[] = Array.isArray(division.settings?.quali_results) ? division.settings.quali_results : [];
  // Reserver til netop denne afdeling (accepteret reserveplads). Har køreren
  // allerede en aktiv grid-plads i samme klasse, bruges den i stedet.
  const activeGridUserClass = new Set(
    entries.filter((e) => !e.withdrawn_at && !e.waitlist).map((e) => `${e.user_id}|${e.car_class}`),
  );
  const reserves = reserveEntries.filter((e) => !activeGridUserClass.has(`${e.user_id}|${e.car_class}`));
  const editorEntries: EntryRec[] = [...reserves, ...entries];
  // Kørere fra ventelisten, som admin har matchet til et resultat i denne afdeling.
  const [addedEntryIds, setAddedEntryIds] = useState<string[]>([]);
  // Nøgl gemte resultater på bruger-id (bilnummer som reserve). Klasse/kategori
  // duer ikke som nøgle: flyttes en kører mellem Pro og Am mister vi hans data.
  // Et gemt resultat må kun bruges af én tilmelding. Har en kører både en
  // gammel (udmeldt) tilmelding i én klasse og en ny i en anden, skal resultatet
  // følge den klasse det blev kørt i — ikke kopieres over i den nye klasse.
  const buildLookup = (arr: any[]) => {
    const pool = (arr ?? []).filter(Boolean);
    const claimed = new Set<any>();
    const map = new Map<string, any>();
    const claim = (e: EntryRec, pred: (r: any) => boolean) => {
      if (map.has(e.id)) return;
      const hit = pool.find((r) => !claimed.has(r) && pred(r));
      if (hit) {
        claimed.add(hit);
        map.set(e.id, hit);
      }
    };
    // Aktive tilmeldinger får altid resultatet først — ellers kan en gammel,
    // udmeldt tilmelding "stjæle" det, og den aktive gemmes som DNS.
    // Rækkefølge: reserve til afdelingen → grid → venteliste → udmeldt.
    const rank = (e: EntryRec) => (e.division_id ? 0 : e.withdrawn_at ? 3 : e.waitlist ? 2 : 1);
    const ordered = [...editorEntries].sort((a, b) => rank(a) - rank(b));
    for (const e of ordered)
      claim(e, (r) => r.user_id === e.user_id && r.car_class === e.car_class);
    for (const e of ordered) claim(e, (r) => r.user_id === e.user_id);
    for (const e of ordered)
      claim(e, (r) => e.car_number != null && r.car_number === e.car_number);
    return (e: EntryRec) => map.get(e.id);
  };
  const findRace = buildLookup(existingRace);
  const findQuali = buildLookup(existingQuali);

  // Udmeldte kørere vises kun i de afdelinger, hvor de allerede har et gemt resultat.
  // Har samme kører en aktiv tilmelding i samme klasse (fx efter genindmeldelse),
  // skjules den udmeldtes række — ellers ender køreren med to rækker i resultaterne.
  const activeUserClass = new Set([
    ...activeGridUserClass,
    ...reserves.map((e) => `${e.user_id}|${e.car_class}`),
  ]);
  // Ventelistekørere vises kun, når de har et resultat i afdelingen (eller
  // lige er blevet matchet til et).
  const gridEntries = editorEntries.filter((e) => {
    if (e.division_id) return true;
    const key = `${e.user_id}|${e.car_class}`;
    if (e.withdrawn_at) return (!!findRace(e) || !!findQuali(e)) && !activeUserClass.has(key);
    if (e.waitlist) return (addedEntryIds.includes(e.id) || !!findRace(e) || !!findQuali(e)) && !activeUserClass.has(key);
    return true;
  });

  const rowFromEntry = (e: EntryRec): DraftRow => {
    const race = findRace(e) as any;
    const quali = findQuali(e) as any;
    return {
      entry_id: e.id,
      user_id: e.user_id,
      car_number: e.car_number,
      driver_name: e.driver_name,
      car_class: e.car_class,
      driver_category: e.driver_category,
      time_str: race && typeof race.finish_time_ms === "number" && race.finish_time_ms > 0 ? msToStr(race.finish_time_ms) : "",
      laps: race && typeof race.laps === "number" ? race.laps : null,
      penalty_seconds: Number(race?.penalty_seconds ?? 0),
      penalty_points: Number(race?.penalty_points ?? 0),
      dnf: !!race?.dnf,
      dns: !!race?.dns,
      race_position: typeof race?.class_position === "number" && race.class_position > 0 ? race.class_position : null,
      best_lap_ms: typeof race?.best_lap_ms === "number" && race.best_lap_ms > 0 ? race.best_lap_ms : null,
      source_server: race?.source_server === "pro" || race?.source_server === "am" ? race.source_server : null,
      q_best_str: quali && typeof quali.best_lap_ms === "number" && quali.best_lap_ms > 0 ? msToStr(quali.best_lap_ms) : "",
      q_dns: !!quali?.dns,
      q_nt: !!quali?.nt,
      q_laps: typeof quali?.laps === "number" ? quali.laps : null,
      withdrawn: !!e.withdrawn_at,
      waitlist: !!e.waitlist && !e.division_id,
      reserve: !!e.division_id,
    };
  };
  const buildInitial = (): DraftRow[] => gridEntries.map(rowFromEntry);

  // Alle der kan vælges ved manuel matchning: grid, reserver og venteliste.
  const matchCandidates = useMemo(() => {
    const out: { user_id: string; entry: EntryRec; tag: "grid" | "reserve" | "waitlist" | "withdrawn" }[] = [];
    const seen = new Set<string>();
    const rank = (e: EntryRec) => (e.division_id ? 0 : e.withdrawn_at ? 3 : e.waitlist ? 2 : 1);
    const gridIds = new Set(gridEntries.map((e) => e.id));
    const sorted = [...editorEntries].sort((a, b) => {
      const ga = gridIds.has(a.id) ? 0 : 1;
      const gb = gridIds.has(b.id) ? 0 : 1;
      return ga - gb || rank(a) - rank(b);
    });
    for (const e of sorted) {
      if (seen.has(e.user_id)) continue;
      if (e.withdrawn_at && !gridIds.has(e.id)) continue;
      seen.add(e.user_id);
      out.push({
        user_id: e.user_id,
        entry: e,
        tag: e.division_id ? "reserve" : e.withdrawn_at ? "withdrawn" : e.waitlist ? "waitlist" : "grid",
      });
    }
    return out.sort((a, b) => a.entry.driver_name.localeCompare(b.entry.driver_name, "da"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editorEntries.map((e) => `${e.id}|${e.waitlist}|${e.withdrawn_at ?? ""}`).join(","), gridEntries.length]);


  const [rows, setRows] = useState<DraftRow[]>(buildInitial);
  const [session, setSession] = useState<SessionKind>("race");
  const [completed, setCompleted] = useState<boolean>(!!division.settings?.completed);
  const [confirmed, setConfirmed] = useState<boolean>(!!division.settings?.results_confirmed);
  const [published, setPublished] = useState<boolean>(isResultsPublished(division.settings));
  const [publishing, setPublishing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [importedInfo, setImportedInfo] = useState<{ track: string; layout: string | null } | null>(null);
  const [importedFiles, setImportedFiles] = useState<Partial<Record<ServerKind, { fileName: string; matched: number }>>>({});
  const proInputRef = useRef<HTMLInputElement>(null);
  const amInputRef = useRef<HTMLInputElement>(null);
  const pointsFor = (pos: number) => (pos >= 1 && pos <= pointsTable.length ? pointsTable[pos - 1] : 0);
  const deleteResults = useServerFn(deleteLeagueRaceResults);
  const confirmResults = useServerFn(setResultsConfirmed);
  const publishResults = useServerFn(setResultsPublished);
  const recalcPoints = useServerFn(recalcLeaguePoints);
  const [recalcing, setRecalcing] = useState(false);
  const serverLabels: Record<ServerKind, string> = {
    pro: serverName(serverSetup, "server1"),
    am: serverName(serverSetup, "server2"),
  };

  useEffect(() => {
    setRows(buildInitial());
    setCompleted(!!division.settings?.completed);
    setConfirmed(!!division.settings?.results_confirmed);
    setPublished(isResultsPublished(division.settings));
    setImportedInfo(null);
    setImportedFiles({});
    setMatchChoices({});
    // Gendan "Ikke matchet"-panelet fra gemte imports, så matchning kan laves
    // uden at uploade filen igen.
    const storedImports = (((division.settings as any)?.imports ?? {}) as Record<string, any>);
    const stored = Object.values(storedImports)
      .filter((imp) => imp && imp.parsed && Array.isArray(imp.unmatched) && imp.unmatched.length > 0)
      .sort((a, b) => String(b.uploadedAt ?? "").localeCompare(String(a.uploadedAt ?? "")))[0];
    setUnmatched(
      stored
        ? { parsedRace: stored.parsed, kind: stored.kind, server: stored.server, fileName: stored.fileName, names: stored.unmatched }
        : null,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [division.id]);

  // Hold kørerlisten synkron med tilmeldingerne (fx flytning mellem Pro/Am),
  // uden at smide allerede indtastede/importerede tider væk.
  const entriesSignature = useMemo(
    () => gridEntries.map((e) => `${e.id}|${e.car_class}|${e.driver_category}|${e.car_number}|${e.driver_name}|${e.waitlist}`).join(";"),
    [gridEntries],
  );
  useEffect(() => {
    setRows((prev) => {
      const byEntry = new Map(prev.map((r) => [r.entry_id, r]));
      return gridEntries.map((e) => {
        const existing = byEntry.get(e.id);
        if (!existing) return rowFromEntry(e);
        return {
          ...existing,
          user_id: e.user_id,
          car_number: e.car_number,
          driver_name: e.driver_name,
          car_class: e.car_class,
          driver_category: e.driver_category,
          withdrawn: !!e.withdrawn_at,
          waitlist: !!e.waitlist && !e.division_id,
          reserve: !!e.division_id,
        };
      });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entriesSignature]);


  useEffect(() => {
    setImportedFiles({});
  }, [session]);

  const userIds = useMemo(() => Array.from(new Set(editorEntries.map((e) => e.user_id))), [editorEntries]);
  const { data: profiles } = useQuery({
    queryKey: ["profiles-lmu", userIds.sort().join(",")],
    enabled: userIds.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("id,lmu_name,display_name")
        .in("id", userIds);
      if (error) throw error;
      return (data ?? []) as { id: string; lmu_name: string | null; display_name: string | null }[];
    },
  });

  const [pendingMatch, setPendingMatch] = useState<{
    parsedRace: ReturnType<typeof parseLmuRaceFile>;
    kind: SessionKind;
    server: ServerKind;
    fileName: string;
    names: string[];
  } | null>(null);
  const [matchChoices, setMatchChoices] = useState<Record<string, string>>({});
  // Navne fra den seneste importfil, som ikke kunne kobles til en deltager.
  // Gemmes så matchningen kan laves bagefter — uden at uploade filen igen.
  const [unmatched, setUnmatched] = useState<{
    parsedRace: ReturnType<typeof parseLmuRaceFile>;
    kind: SessionKind;
    server: ServerKind;
    fileName: string;
    names: string[];
  } | null>(null);

  // Seneste kendte settings for afdelingen — bruges til at gemme imports
  // uden at overskrive andre settings-felter.
  const settingsRef = useRef<any>(division.settings ?? {});
  useEffect(() => {
    settingsRef.current = (division.settings ?? {}) as any;
  }, [division.id, division.settings]);

  // Gem den importerede fils parsede data + umatchede navne på afdelingen,
  // så matchning kan genåbnes uden at uploade filen igen.
  const persistImport = async (
    parsedRace: ReturnType<typeof parseLmuRaceFile>,
    kind: SessionKind,
    server: ServerKind,
    fileName: string,
    unmatchedNames: string[],
  ) => {
    try {
      const prevSettings = (settingsRef.current ?? {}) as any;
      const key = `${server}_${kind}`;
      const imports = {
        ...(prevSettings.imports ?? {}),
        [key]: { fileName, kind, server, uploadedAt: new Date().toISOString(), parsed: parsedRace, unmatched: unmatchedNames },
      };
      const newSettings = { ...prevSettings, imports };
      settingsRef.current = newSettings;
      await supabase.from("divisions").update({ settings: newSettings }).eq("id", division.id);
    } catch {
      // Persistens er nice-to-have; importen er allerede anvendt i editoren.
    }
  };

  const setRow = (i: number, patch: Partial<DraftRow>) =>
    setRows((prev) => prev.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));


  const resolveUser = (parsedName: string, overrides?: Record<string, string>): string | null => {
    const key = parsedName.trim().toLowerCase();
    const ov = overrides?.[key];
    if (ov) return ov;
    const profilesWithLmu = (profiles ?? []).filter((p) => (p.lmu_name ?? "").trim().length > 0);
    const exact = profilesWithLmu.find((p) => (p.lmu_name ?? "").trim().toLowerCase() === key);
    if (exact) return exact.id;
    const best = findBestNameMatch(parsedName, profilesWithLmu, (p) => p.lmu_name, 0.85);
    return best?.match.id ?? null;
  };

  const applyParsed = async (
    parsedRace: ReturnType<typeof parseLmuRaceFile>,
    kind: SessionKind,
    server: ServerKind,
    fileName: string,
    overrides: Record<string, string>,
  ) => {
    const parsed = parsedRace.drivers;
    let matched = 0;
    const missing: string[] = [];
    const noLmu: string[] = [];

    const updates = new Map<string, Partial<DraftRow>>();
    // Kørere fra ventelisten (eller reserver) får en række, når de matches.
    const extraRows: DraftRow[] = [];
    const rowForUser = (userId: string, allowCreate: boolean): DraftRow | undefined => {
      const existing = rows.find((r) => r.user_id === userId) ?? extraRows.find((r) => r.user_id === userId);
      if (existing || !allowCreate) return existing;
      const cand = matchCandidates.find((c) => c.user_id === userId && c.tag !== "withdrawn");
      if (!cand) return undefined;
      const row = rowFromEntry(cand.entry);
      extraRows.push(row);
      return row;
    };
    for (const p of parsed) {
      const userId = resolveUser(p.name, overrides);
      if (!userId) { missing.push(p.name); continue; }
      // Ventelistekørere, der ikke kørte (fx kun tilskuer på serveren), får ingen række.
      const drove = (p.laps ?? 0) > 0 || p.bestLapMs != null;
      const row = rowForUser(userId, drove);
      if (!row) {
        if (drove || !matchCandidates.some((c) => c.user_id === userId)) missing.push(p.name);
        continue;
      }
      if (kind === "race") {
        const racePosition = p.classPosition ?? p.position ?? null;
        const common = { best_lap_ms: p.bestLapMs ?? null, source_server: server };
        if (p.finished && p.finishMs != null) {
          updates.set(row.entry_id, { ...common, time_str: msToStr(p.finishMs), laps: p.laps, race_position: racePosition, dnf: false, dns: false });
        } else {
          const noLaps = !p.laps || p.laps <= 0;
          updates.set(row.entry_id, { ...common, time_str: "", laps: p.laps, race_position: racePosition, dnf: !noLaps, dns: noLaps });
        }
      } else {
        if (p.bestLapMs != null) {
          updates.set(row.entry_id, { q_best_str: msToStr(p.bestLapMs), q_dns: false, q_nt: false, q_laps: p.laps ?? null });
        } else {
          const drove = (p.laps ?? 0) > 0;
          updates.set(row.entry_id, { q_best_str: "", q_dns: !drove, q_nt: drove, q_laps: p.laps ?? null });
        }
      }
      matched++;
    }

    for (const r of rows) {
      const prof = (profiles ?? []).find((p) => p.id === r.user_id);
      if (!prof?.lmu_name) noLmu.push(r.driver_name);
    }

    if (extraRows.length > 0) {
      setAddedEntryIds((prev) => Array.from(new Set([...prev, ...extraRows.map((r) => r.entry_id)])));
    }
    setRows((prev) => {
      const known = new Set(prev.map((r) => r.entry_id));
      const all = [...prev, ...extraRows.filter((r) => !known.has(r.entry_id))];
      return all.map((r) => (updates.has(r.entry_id) ? { ...r, ...updates.get(r.entry_id)! } : r));
    });
    if (extraRows.length > 0) {
      toast.message(`${extraRows.length} kører(e) fra ventelisten/reserver tilføjet: ${extraRows.map((r) => r.driver_name).join(", ")}`);
    }

    // Push best-laps to global leaderboard (race file only)
    let lbInserted = 0;
    if (kind === "race") {
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        const lbRows = parsed
          .filter((p) => p.bestLapMs != null && p.carClass)
          .map((p) => {
            const matchId = resolveUser(p.name, overrides);
            if (!matchId) return null;
            return {
              user_id: matchId,
              driver_name: p.name,
              track: parsedRace.track,
              layout: parsedRace.layout,
              car_class: normalizeCarClass(p.carClass),
              car_model: p.carModel,
              best_lap_ms: p.bestLapMs!,
              source: "admin" as const,
              uploaded_by: user.id,
              division_id: division.id,
              recorded_at: parsedRace.recordedAt,
            };
          })
          .filter((r): r is NonNullable<typeof r> => r !== null);
        if (lbRows.length > 0) {
          const { error: lbErr } = await supabase.from("leaderboard_times").insert(lbRows);
          if (!lbErr) lbInserted = lbRows.length;
        }
      }
    }

    const stillUnmatched = Array.from(new Set(missing.map((n) => n.trim()).filter(Boolean)));
    setUnmatched(stillUnmatched.length > 0 ? { parsedRace, kind, server, fileName, names: stillUnmatched } : null);
    // Gem filens parsede data + umatchede navne på afdelingen, så matchning
    // kan genåbnes uden at uploade filen igen.
    void persistImport(parsedRace, kind, server, fileName, stillUnmatched);
    setImportedFiles((prev) => ({ ...prev, [server]: { fileName, matched } }));
    toast.success(`${serverLabels[server]}: importerede ${matched} kørere (${kind === "race" ? "race" : "quali"}).${lbInserted ? ` ${lbInserted} tider på leaderboard.` : ""}`);
    if (missing.length > 0) toast.warning(`${missing.length} ikke matchet: ${missing.slice(0, 5).join(", ")}${missing.length > 5 ? "…" : ""}`);
    if (noLmu.length > 0) toast.message(`${noLmu.length} på grid mangler LMU-navn.`);
  };

  const importXml = async (file: File, kind: SessionKind, server: ServerKind) => {
    try {
      const text = await file.text();
      const parsedRace = parseLmuRaceFile(text);
      setImportedInfo({ track: parsedRace.track, layout: parsedRace.layout });

      const unresolved = Array.from(
        new Set(
          parsedRace.drivers
            .filter((p) => !resolveUser(p.name, matchChoices))
            .map((p) => p.name.trim())
            .filter(Boolean),
        ),
      );

      if (unresolved.length > 0) {
        setPendingMatch({ parsedRace, kind, server, fileName: file.name, names: unresolved });
        return;
      }

      await applyParsed(parsedRace, kind, server, file.name, matchChoices);
    } catch (e: any) {
      toast.error(e.message ?? "Kunne ikke importere fil");
    }
  };


  const groupKeys = useMemo(() => {
    return sortClassCategoryKeys(configs.length
      ? configs.map((c) => `${c.car_class}|${c.driver_category}`)
      : Array.from(new Set(rows.map((r) => `${r.car_class}|${r.driver_category}`))), "|");
  }, [configs, rows]);

  // Compute preview per session
  const preview = useMemo(() => {
    const out: Record<string, (DraftRow & { effective_ms: number | null; position: number; points: number; best_ms: number | null; status: ResultStatus })[]> = {};
    for (const k of groupKeys) out[k] = [];
    for (const r of rows) {
      const k = `${r.car_class}|${r.driver_category}`;
      if (!out[k]) out[k] = [];
      const raceBase = parseTimeToMs(r.time_str);
      const raceEff = r.dnf || r.dns || raceBase == null ? null : raceBase + Math.max(0, r.penalty_seconds) * 1000;
      const qBest = parseTimeToMs(r.q_best_str);
      out[k].push({
        ...r,
        effective_ms: session === "race" ? raceEff : (r.q_dns ? null : qBest),
        best_ms: qBest,
        position: 0,
        points: 0,
        status: "classified" as ResultStatus,
      });
    }
    for (const k of Object.keys(out)) {
      out[k].sort((a, b) => {
        if (session === "race") {
          const aFin = a.effective_ms != null;
          const bFin = b.effective_ms != null;
          if (aFin !== bFin) return aFin ? -1 : 1;
          const lapsCmp = (b.laps ?? 0) - (a.laps ?? 0);
          if (lapsCmp !== 0) return lapsCmp;
          if (aFin) return a.effective_ms! - b.effective_ms!;
          return a.car_number - b.car_number;
        }
        // qualifying: only fastest lap
        if (a.effective_ms == null && b.effective_ms == null) return a.car_number - b.car_number;
        if (a.effective_ms == null) return 1;
        if (b.effective_ms == null) return -1;
        return a.effective_ms - b.effective_ms;
      });
      const maxLaps = Math.max(0, ...out[k].map((r) => r.laps ?? 0));
      const minLaps = session === "race" && minFinishPercent > 0 && maxLaps > 0
        ? Math.ceil(maxLaps * minFinishPercent / 100)
        : 0;
      let rank = 0;
      out[k].forEach((row) => {
        const finished = row.effective_ms != null;
        row.status = session === "race"
          ? raceStatusFor({ dns: row.dns, dnf: row.dnf, laps: row.laps, finished }, minLaps)
          : qualiStatusFor({ dns: row.q_dns, nt: row.q_nt, best_lap_ms: row.best_ms, laps: row.q_laps });
        if (session === "race") {
          const meets = minLaps === 0 || (row.laps ?? 0) >= minLaps;
          const rankedDnf = !finished && row.dnf && !row.dns && meets && row.race_position != null;
          if ((finished && meets) || rankedDnf) {
            rank++;
            row.position = rank;
            row.points = pointsFor(rank);
          } else {
            row.position = 0;
            row.points = 0;
          }
        } else {
          if (finished) {
            rank++;
            row.position = rank;
            row.points = 0;
          } else {
            row.position = 0;
            row.points = 0;
          }
        }
      });
    }
    return out;
  }, [rows, groupKeys, session, minFinishPercent]);


  const save = async () => {
    setSaving(true);
    try {
      // Build both result sets
      const raceResults: any[] = [];
      const qualiResults: any[] = [];

      // Tiltrædelsesrækker (joiner) hører ikke til i grid'et — de bevares,
      // medmindre admin har indtastet rigtige data for køreren i denne afdeling.
      const prevForJoiners = (settingsRef.current ?? division.settings ?? {}) as any;
      const prevStoredResults: any[] = Array.isArray(prevForJoiners.results) ? prevForJoiners.results : [];
      const joinerRowsPrev: any[] = prevStoredResults.filter((r) => r?.joiner);
      const joinerKeySet = new Set(joinerRowsPrev.map((r) => `${r.user_id}|${r.car_class}`));

      for (const r of rows) {
        const raceBase = parseTimeToMs(r.time_str);
        const raceEff = r.dnf || r.dns || raceBase == null ? null : raceBase + Math.max(0, r.penalty_seconds) * 1000;
        const qBest = parseTimeToMs(r.q_best_str);
        // Tom række for en kører med tiltrædelsespoint → spring over (bevares som joiner)
        const joinerKey = `${r.user_id}|${r.car_class}`;
        const hasRaceData = raceBase != null || (r.laps ?? 0) > 0 || r.race_position != null || r.dnf || r.dns;
        const skipRaceRow = joinerKeySet.has(joinerKey) && !hasRaceData;
        qualiResults.push({
          user_id: r.user_id,
          car_number: r.car_number,
          driver_name: r.driver_name,
          car_class: r.car_class,
          driver_category: r.driver_category,
          best_lap_ms: qBest ?? 0,
          dns: !!r.q_dns,
          nt: !!r.q_nt && !(qBest && qBest > 0),
          laps: r.q_laps,
          status: qualiStatusFor({ dns: r.q_dns, nt: r.q_nt, best_lap_ms: qBest, laps: r.q_laps }),
          class_position: 0,
        });
        if (!skipRaceRow) raceResults.push({
          user_id: r.user_id,
          car_number: r.car_number,
          driver_name: r.driver_name,
          car_class: r.car_class,
          driver_category: r.driver_category,
          class_position: 0,
          points: 0,
          finish_time_ms: raceBase ?? 0,
          effective_ms: raceEff ?? 0,
          laps: r.laps,
          source_position: r.race_position,
          source_server: r.source_server,
          best_lap_ms: r.best_lap_ms ?? 0,
          penalty_seconds: Math.max(0, r.penalty_seconds),
          penalty_points: Math.max(0, r.penalty_points),
          dnf: r.dnf && !r.dns,
          dns: r.dns,
          finished: !r.dnf && !r.dns && raceBase != null,
          status: "classified",
        });
      }

      // Én række pr. kører+klasse: et rigtigt resultat erstatter en forældet
      // DNS-række (kan opstå efter en genindmeldelse). Sikkerhedsnet — editoren
      // viser normalt slet ikke den gamle række.
      const dedupeByUserClass = (arr: any[], isDns: (r: any) => boolean) => {
        const best = new Map<string, any>();
        for (const r of arr) {
          const k = `${r.user_id}|${r.car_class}`;
          const cur = best.get(k);
          if (!cur || (isDns(cur) && !isDns(r))) best.set(k, r);
        }
        return arr.filter((r) => best.get(`${r.user_id}|${r.car_class}`) === r);
      };
      const dedupedRace = dedupeByUserClass(raceResults, (r) => !!r.dns);
      raceResults.length = 0; raceResults.push(...dedupedRace);
      const dedupedQuali = dedupeByUserClass(qualiResults, (r) => !!r.dns);
      qualiResults.length = 0; qualiResults.push(...dedupedQuali);

      // Rank race per class
      for (const k of groupKeys) {
        const [cls, cat] = k.split("|");
        const inClass = raceResults.filter((r) => r.car_class === cls && r.driver_category === cat);
        const active = inClass.filter((r) => !r.dns && (r.source_position || r.effective_ms > 0 || (r.laps ?? 0) > 0));
        // Hvis klassen har kørere fra begge serverfiler, kan filernes egne placeringer ikke bruges —
        // de er pr. server. Så flettes feltet efter omgange og tid i stedet.
        const servers = new Set(active.map((r: any) => r.source_server).filter(Boolean));
        const mixedServers = servers.size > 1;
        const withImportedPositions = mixedServers ? [] : active.filter((r) => typeof r.source_position === "number" && r.source_position > 0);
        const withoutImportedPositions = active.filter((r) => !(typeof r.source_position === "number" && r.source_position > 0));
        const sortByRaceData = (a: any, b: any) => {
          const lapsCmp = (b.laps ?? 0) - (a.laps ?? 0);
          if (lapsCmp !== 0) return lapsCmp;
          if (a.effective_ms > 0 && b.effective_ms > 0) return a.effective_ms - b.effective_ms;
          if (a.effective_ms > 0) return -1;
          if (b.effective_ms > 0) return 1;
          return a.car_number - b.car_number;
        };
        const finished = mixedServers
          ? [...active].sort(sortByRaceData)
          : withImportedPositions.length > 0
            ? [...withImportedPositions].sort((a, b) => a.source_position - b.source_position).concat(withoutImportedPositions.sort(sortByRaceData))
            : active.filter((r) => !r.dnf).sort(sortByRaceData);
        // Min-finish threshold: drivers below X% of winner's laps get 0 points and no position.
        const maxLaps = Math.max(0, ...active.map((r: any) => r.laps ?? 0));
        const minLaps = minFinishPercent > 0 && maxLaps > 0 ? Math.ceil(maxLaps * minFinishPercent / 100) : 0;
        const eligible = minLaps > 0 ? finished.filter((r: any) => (r.laps ?? 0) >= minLaps) : finished;
        eligible.forEach((r, idx) => {
          r.class_position = idx + 1;
          // Brutto-point; straffepoint vises og trækkes fra i visningen.
          r.points = Math.max(0, pointsFor(idx + 1));
        });
        for (const r of inClass) {
          r.status = raceStatusFor(
            { dns: r.dns, dnf: r.dnf, laps: r.laps, finished: r.finished },
            minLaps,
          );
        }

      }
      // Rank quali per class
      for (const k of groupKeys) {
        const [cls, cat] = k.split("|");
        const inClass = qualiResults.filter((r) => r.car_class === cls && r.driver_category === cat);
        const finished = inClass.filter((r) => !r.dns && r.best_lap_ms > 0).sort((a, b) => a.best_lap_ms - b.best_lap_ms);
        finished.forEach((r, idx) => { r.class_position = idx + 1; });
      }

      // Auto-mark division as completed when there is real race data
      const hasRaceData = raceResults.some((r) => r.class_position > 0);
      const effectiveCompleted = hasRaceData || (completed && hasRaceData);

      // Brug seneste kendte settings (inkl. gemte imports/unmatched) som base
      const prevSettings = (settingsRef.current ?? division.settings ?? {}) as any;
      // Tiltrædelsesrækker (joiner) bevares — men ikke hvis køreren nu har et rigtigt resultat
      const realKeys = new Set(raceResults.map((r) => `${r.user_id}|${r.car_class}`));
      const preservedJoiners = joinerRowsPrev.filter((r) => !realKeys.has(`${r.user_id}|${r.car_class}`));
      const newSettings = {
        ...prevSettings,
        completed: effectiveCompleted,
        completed_at: effectiveCompleted
          ? (prevSettings.completed && prevSettings.completed_at ? prevSettings.completed_at : new Date().toISOString())
          : null,
        // Nye/ændrede resultater er ikke endelige før admin bekræfter igen
        results_confirmed: false,
        results_confirmed_at: null,
        // Resultater vises først offentligt når admin trykker "Vis resultater"
        results_published: isResultsPublished(prevSettings),
        results: [...raceResults, ...preservedJoiners],
        quali_results: qualiResults,
      };
      const { error } = await supabase.from("divisions").update({ settings: newSettings }).eq("id", division.id);
      if (error) throw error;
      settingsRef.current = newSettings;
      if (effectiveCompleted && !completed) setCompleted(true);
      setConfirmed(false);
      setPublished(isResultsPublished(prevSettings));

      // Compute round number from division order (by race_date)
      const sortedDivs = [...allDivisions].sort((a, b) => {
        const ta = a.race_date ? new Date(a.race_date).getTime() : Number.MAX_SAFE_INTEGER;
        const tb = b.race_date ? new Date(b.race_date).getTime() : Number.MAX_SAFE_INTEGER;
        return ta - tb;
      });
      const round = Math.max(1, sortedDivs.findIndex((d) => d.id === division.id) + 1);

      // Sync to league_results (drives ELO, "løb kørt" på profiler og /arkiv)
      const dbRaceRows = raceResults
        .filter((r) => r.class_position > 0)
        .map((r) => ({
          user_id: r.user_id,
          league_id: division.league_id,
          division_id: division.id,
          round,
          track: division.track ?? "",
          layout: division.layout ?? null,
          car_class: r.car_class,
          car_model: null,
          best_lap_ms: null,
          position: r.class_position,
          points: r.points,
          session_type: "race" as const,
          laps: r.laps ?? null,
          time_penalty_ms: (r.penalty_seconds ?? 0) * 1000,
          position_penalty: 0,
          points_penalty: r.penalty_points ?? 0,
          dsq: false,
          status: r.status ?? null,
        }));
      const dbQualiRows = qualiResults
        .filter((r) => r.class_position > 0)
        .map((r) => ({
          user_id: r.user_id,
          league_id: division.league_id,
          division_id: division.id,
          round,
          track: division.track ?? "",
          layout: division.layout ?? null,
          car_class: r.car_class,
          car_model: null,
          best_lap_ms: r.best_lap_ms ?? null,
          position: r.class_position,
          points: 0,
          session_type: "qualifying" as const,
          laps: null,
          time_penalty_ms: 0,
          position_penalty: 0,
          points_penalty: 0,
          dsq: false,
          status: r.status ?? null,
        }));

      const dbUserIds = Array.from(new Set([...dbRaceRows, ...dbQualiRows].map((r) => r.user_id)));
      const validUserIds = new Set<string>();
      if (dbUserIds.length > 0) {
        const { data: existingUsers, error: usersErr } = await supabase
          .from("profiles")
          .select("id")
          .in("id", dbUserIds);
        if (usersErr) throw usersErr;
        for (const user of existingUsers ?? []) validUserIds.add(user.id as string);
      }
      const validRaceRows = dbRaceRows.filter((r) => validUserIds.has(r.user_id));
      const validQualiRows = dbQualiRows.filter((r) => validUserIds.has(r.user_id));

      // Bevar tiltrædelsesrækker (status 'joiner') — de synkes separat
      const { error: deleteRaceErr } = await supabase.from("league_results").delete().eq("division_id", division.id).eq("session_type", "race").or("status.is.null,status.neq.joiner");
      if (deleteRaceErr) throw deleteRaceErr;
      // Fjern joiner-rækker for kørere der nu har et rigtigt resultat i klassen
      for (const r of validRaceRows) {
        await supabase.from("league_results").delete()
          .eq("division_id", division.id).eq("session_type", "race").eq("status", "joiner")
          .eq("user_id", r.user_id).eq("car_class", r.car_class);
      }
      const { error: deleteQualiErr } = await supabase.from("league_results").delete().eq("division_id", division.id).eq("session_type", "qualifying");
      if (deleteQualiErr) throw deleteQualiErr;
      if (validRaceRows.length > 0) {
        const { error: rErr } = await supabase.from("league_results").insert(validRaceRows);
        if (rErr) throw rErr;
      }
      if (validQualiRows.length > 0) {
        const { error: qErr } = await supabase.from("league_results").insert(validQualiRows);
        if (qErr) throw qErr;
      }

      // Tiltrædelsespoint (også for reserver der kørte denne afdeling).
      try {
        await ensureLeagueJoinerPoints({ data: { leagueId: (division as any).league_id } });
      } catch (err) {
        console.error(err);
        toast.error("Tiltrædelsespoint kunne ikke opdateres");
      }

      try {
        const dnsRes = await enforceLeagueDnsLimit({ data: { leagueId: (division as any).league_id } });
        if (dnsRes.removed.length > 0) {
          toast.message(`${dnsRes.removed.length} kører(e) meldt ud pga. DNS-grænsen, ${dnsRes.promoted.length} rykket op fra ventelisten.`);
        }
      } catch (err) {
        console.error(err);
      }

      toast.success("Stillinger gemt");
      onSaved();
    } catch (e: any) {
      toast.error(e.message ?? "Kunne ikke gemme");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="text-base flex items-center gap-2">
              {division.name}
              {completed && <Badge variant="secondary" className="gap-1 text-[10px]"><Check className="h-3 w-3" /> Afsluttet</Badge>}
              {completed && <ResultsStatusBadge confirmed={confirmed} published={published} />}
            </CardTitle>
            <p className="mt-1 text-xs text-muted-foreground">
              {division.track}{division.layout ? ` · ${division.layout}` : ""}
              {importedInfo && (
                <span className="ml-2 opacity-70">· Læst: {importedInfo.track}{importedInfo.layout ? ` · ${importedInfo.layout}` : ""}</span>
              )}
            </p>
            {(importedFiles.pro || importedFiles.am) && (
              <p className="mt-1 text-[11px] text-muted-foreground">
                {(["pro", "am"] as ServerKind[]).map((sv) =>
                  importedFiles[sv] ? (
                    <span key={sv} className="mr-3">
                      {serverLabels[sv]}: <span className="font-mono">{importedFiles[sv]!.fileName}</span> ({importedFiles[sv]!.matched} matchet)
                    </span>
                  ) : null,
                )}
              </p>
            )}
            {unmatched && (
              <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-xs">
                <span className="font-semibold text-amber-600 dark:text-amber-400">
                  {unmatched.names.length} navn(e) fra {unmatched.fileName} blev ikke matchet:
                </span>
                <span className="font-mono">{unmatched.names.join(", ")}</span>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7"
                  onClick={() => setPendingMatch(unmatched)}
                >
                  Match kørere
                </Button>
              </div>
            )}
            <p className="mt-1 text-xs text-muted-foreground">
              {!published
                ? "Resultaterne er ikke udgivet endnu — kun admins kan se dem. Tryk \u201cVis resultater\u201d for at udgive dem."
                : confirmed
                  ? "Resultaterne er markeret som endelige og vises som bekræftede."
                  : "Resultaterne er udgivet, men vises som ikke bekræftede (afventer steward-indsigelser), indtil du trykker Bekræft."}
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex items-center gap-2 text-sm pb-2">
              <input type="checkbox" checked={completed} onChange={(e) => setCompleted(e.target.checked)} />
              Afsluttet
            </label>
            <Button
              type="button"
              variant={published ? "outline" : "default"}
              disabled={publishing || saving}
              className="gap-2"
              onClick={async () => {
                setPublishing(true);
                try {
                  const next = !published;
                  await publishResults({ data: { leagueId: division.league_id, divisionId: division.id, published: next } });
                  setPublished(next);
                  if (!next) setConfirmed(false);
                  toast.success(next ? "Resultater udgivet" : "Resultater skjult igen");
                  onSaved();
                } catch (e: any) {
                  toast.error(e?.message ?? "Kunne ikke opdatere udgivelse");
                } finally {
                  setPublishing(false);
                }
              }}
            >
              {published ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              {publishing ? "Gemmer…" : published ? "Skjul resultater" : "Vis resultater"}
            </Button>
            <Button
              type="button"
              variant={confirmed ? "outline" : "default"}
              disabled={confirming || saving || !published}
              className="gap-2"
              onClick={async () => {
                setConfirming(true);
                try {
                  const next = !confirmed;
                  await confirmResults({ data: { leagueId: division.league_id, divisionId: division.id, confirmed: next } });
                  setConfirmed(next);
                  toast.success(next ? "Resultater bekræftet" : "Bekræftelse fjernet");
                  onSaved();
                } catch (e: any) {
                  toast.error(e?.message ?? "Kunne ikke opdatere bekræftelse");
                } finally {
                  setConfirming(false);
                }
              }}
            >
              <Check className="h-4 w-4" /> {confirming ? "Gemmer…" : confirmed ? "Fjern bekræftelse" : "Bekræft resultater"}
            </Button>
            <input
              ref={proInputRef}
              type="file"
              accept=".xml,application/xml,text/xml"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) importXml(f, session, "pro");
                e.target.value = "";
              }}
            />
            <input
              ref={amInputRef}
              type="file"
              accept=".xml,application/xml,text/xml"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) importXml(f, session, "am");
                e.target.value = "";
              }}
            />
            <Button type="button" variant="outline" onClick={() => proInputRef.current?.click()} className="gap-2">
              <Upload className="h-4 w-4" /> {session === "race" ? "Race-fil" : "Quali-fil"} · {serverLabels.pro}
            </Button>
            <Button type="button" variant="outline" onClick={() => amInputRef.current?.click()} className="gap-2">
              <Upload className="h-4 w-4" /> {session === "race" ? "Race-fil" : "Quali-fil"} · {serverLabels.am}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={resetting || saving}
              onClick={async () => {
                const label = session === "race" ? "race" : "quali";
                if (!confirm(`Slet gemte ${label}-resultater for ${division.name}?`)) return;
                setResetting(true);
                try {
                  const res = await deleteResults({ data: { leagueId: division.league_id, divisionId: division.id, sessionType: session, clearDivisionSettings: session === "race" } });
                  setRows((prev) => prev.map((r) => session === "race"
                    ? { ...r, time_str: "", laps: null, race_position: null, penalty_seconds: 0, penalty_points: 0, dnf: false, dns: false }
                    : { ...r, q_best_str: "", q_dns: false }
                  ));
                  if (session === "race") setCompleted(false);
                  // Also clear from settings
                  const key = session === "race" ? "results" : "quali_results";
                  const newSettings: any = { ...((settingsRef.current ?? division.settings ?? {}) as any), [key]: [] };
                  if (session === "race") {
                    newSettings.completed = false;
                    newSettings.completed_at = null;
                    newSettings.results_confirmed = false;
                    newSettings.results_confirmed_at = null;
                    newSettings.results_published = false;
                    newSettings.results_published_at = null;
                    setConfirmed(false);
                    setPublished(false);
                  }
                  await supabase.from("divisions").update({ settings: newSettings }).eq("id", division.id);
                  settingsRef.current = newSettings;
                  toast.success(`${label} nulstillet (${res.deleted} rækker fjernet)`);
                  onSaved();
                } catch (e: any) {
                  toast.error(e?.message ?? "Kunne ikke slette resultater");
                } finally {
                  setResetting(false);
                }
              }}
              className="gap-2 text-destructive hover:text-destructive"
            >
              <Trash2 className="h-4 w-4" /> {resetting ? "Sletter…" : `Nulstil ${session === "race" ? "race" : "quali"}`}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={recalcing || saving}
              className="gap-2"
              onClick={async () => {
                if (!confirm("Genberegn point for alle afdelinger ud fra ligaens pointtabel?")) return;
                setRecalcing(true);
                try {
                  const res = await recalcPoints({ data: { leagueId: division.league_id } });
                  toast.success(`Point genberegnet (${res.updatedRows} rækker rettet)`);
                  onSaved();
                } catch (e: any) {
                  toast.error(e?.message ?? "Kunne ikke genberegne point");
                } finally {
                  setRecalcing(false);
                }
              }}
            >
              <Calculator className="h-4 w-4" /> {recalcing ? "Genberegner…" : "Genberegn point"}
            </Button>
            <Button onClick={save} disabled={saving} className="gap-2"><Save className="h-4 w-4" /> Gem</Button>
          </div>
        </div>
        <div className="pt-3">
          <Tabs value={session} onValueChange={(v) => setSession(v as SessionKind)}>
            <TabsList>
              <TabsTrigger value="race">Race</TabsTrigger>
              <TabsTrigger value="qualifying">Quali</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
      </CardHeader>
      <CardContent className="space-y-6">
        {gridEntries.length === 0 && <p className="text-sm text-muted-foreground">Ingen kørere på grid.</p>}
        {groupKeys.map((k) => {
          const [cls, cat] = k.split("|");
          const cfg = configs.find((c) => c.car_class === cls && c.driver_category === cat);
          const groupRows = preview[k] ?? [];
          if (groupRows.length === 0) return null;
          return (
            <div key={k} className="space-y-2">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold">{cfg ? classDisplayName(cfg) : cls}</h3>
                {!cfg?.display_name?.trim() && <Badge variant="outline" className="text-[10px]">{cat}</Badge>}
              </div>
              <div className="overflow-x-auto rounded-md border border-border">
                {session === "race" ? (
                  <table className="w-full text-sm">
                    <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
                      <tr>
                        <th className="px-2 py-1.5 w-10">Pos</th>
                        <th className="px-2 py-1.5 w-12">Nr.</th>
                        <th className="px-2 py-1.5">Kører</th>
                        <th className="px-2 py-1.5 w-14">Omg.</th>
                        <th className="px-2 py-1.5 w-32">Tid (m:ss.xxx)</th>
                        <th className="px-2 py-1.5 w-24">Straf (s)</th>
                        <th className="px-2 py-1.5 w-24">Pointstraf</th>
                        <th className="px-2 py-1.5 w-24">Effektiv</th>
                        <th className="px-2 py-1.5 w-16">Status</th>
                        <th className="px-2 py-1.5 w-12 text-center">DNF</th>
                        <th className="px-2 py-1.5 w-12 text-center">DNS</th>
                        <th className="px-2 py-1.5 w-14 text-right">Pts</th>
                      </tr>
                    </thead>
                    <tbody>
                      {groupRows.map((r) => {
                        const i = rows.findIndex((x) => x.entry_id === r.entry_id);
                        const basePts = r.points;
                        const totalPts = Math.max(0, basePts - Math.max(0, r.penalty_points));
                        return (
                          <tr key={r.entry_id} className="border-t border-border">
                            <td className="px-2 py-1.5 font-semibold tabular-nums">{r.position > 0 ? r.position : "–"}</td>
                            <td className="px-2 py-1.5 font-mono text-xs">{r.car_number}</td>
                            <td className="px-2 py-1.5 truncate">
                              {r.driver_name}
                              {r.withdrawn ? (
                                <span className="ml-2 rounded border border-amber-500/50 px-1 py-0.5 text-[10px] uppercase text-amber-500 align-middle">
                                  Udmeldt
                                </span>
                              ) : null}
                              {r.waitlist ? (
                                <span className="ml-2 rounded border border-border px-1 py-0.5 text-[10px] uppercase text-muted-foreground align-middle">
                                  Venteliste
                                </span>
                              ) : null}
                              {r.reserve ? (
                                <span className="ml-2 rounded border border-border px-1 py-0.5 text-[10px] uppercase text-muted-foreground align-middle">
                                  Reserve
                                </span>
                              ) : null}
                              {r.source_server ? (
                                <span className="ml-2 rounded border border-border px-1 py-0.5 text-[10px] uppercase text-muted-foreground align-middle">
                                  {r.source_server}
                                </span>
                              ) : null}
                            </td>
                            <td className="px-2 py-1.5 tabular-nums text-xs">
                              <Input
                                className="h-8 w-16"
                                type="text"
                                inputMode="numeric"
                                value={r.laps ?? ""}
                                onChange={(e) => {
                                  const v = e.target.value.replace(/[^0-9]/g, "");
                                  setRow(i, { laps: v === "" ? null : Number(v) });
                                }}
                              />
                            </td>
                            <td className="px-2 py-1.5">
                              <Input
                                className="h-8 min-w-[100px]"
                                value={r.time_str}
                                onChange={(e) => setRow(i, { time_str: e.target.value })}
                                disabled={r.dnf || r.dns}
                              />
                            </td>
                            <td className="px-2 py-1.5">
                              <Input
                                className="h-8 min-w-[70px]"
                                type="text"
                                inputMode="numeric"
                                value={r.penalty_seconds === 0 ? "" : String(r.penalty_seconds)}
                                onChange={(e) => {
                                  const v = e.target.value.replace(/[^0-9]/g, "");
                                  setRow(i, { penalty_seconds: v === "" ? 0 : Number(v) });
                                }}
                                disabled={r.dnf || r.dns}
                              />
                            </td>
                            <td className="px-2 py-1.5">
                              <Input
                                className="h-8 min-w-[70px]"
                                type="text"
                                inputMode="numeric"
                                value={r.penalty_points === 0 ? "" : String(r.penalty_points)}
                                onChange={(e) => {
                                  const v = e.target.value.replace(/[^0-9]/g, "");
                                  setRow(i, { penalty_points: v === "" ? 0 : Number(v) });
                                }}
                                disabled={r.dnf || r.dns}
                              />
                            </td>
                            <td className="px-2 py-1.5 tabular-nums text-xs text-muted-foreground">
                              {r.effective_ms != null ? msToStr(r.effective_ms) : "–"}
                            </td>
                            <td className="px-2 py-1.5">
                              <ResultStatusBadge status={r.status} />
                            </td>
                            <td className="px-2 py-1.5 text-center">
                              <input
                                type="checkbox"
                                checked={r.dnf}
                                onChange={(e) => setRow(i, { dnf: e.target.checked, dns: e.target.checked ? false : r.dns })}
                              />
                            </td>
                            <td className="px-2 py-1.5 text-center">
                              <input
                                type="checkbox"
                                checked={r.dns}
                                onChange={(e) => setRow(i, { dns: e.target.checked, dnf: e.target.checked ? false : r.dnf })}
                              />
                            </td>
                            <td className="px-2 py-1.5 text-right font-semibold tabular-nums">
                              <span className="inline-flex items-center gap-0.5">
                                {totalPts}
                                {r.penalty_points > 0 && <span className="text-[10px] text-destructive">-{r.penalty_points}p</span>}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                ) : (
                  <table className="w-full text-sm">
                    <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
                      <tr>
                        <th className="px-2 py-1.5 w-10">Pos</th>
                        <th className="px-2 py-1.5 w-12">Nr.</th>
                        <th className="px-2 py-1.5">Kører</th>
                        <th className="px-2 py-1.5 w-40">Bedste omgang (m:ss.xxx)</th>
                        <th className="px-2 py-1.5 w-20">Status</th>
                        <th className="px-2 py-1.5 w-16 text-center">DNS</th>
                      </tr>
                    </thead>
                    <tbody>
                      {groupRows.map((r) => {
                        const i = rows.findIndex((x) => x.entry_id === r.entry_id);
                        return (
                          <tr key={r.entry_id} className="border-t border-border">
                            <td className="px-2 py-1.5 font-semibold tabular-nums">{r.position > 0 ? r.position : "–"}</td>
                            <td className="px-2 py-1.5 font-mono text-xs">{r.car_number}</td>
                            <td className="px-2 py-1.5 truncate">
                              {r.driver_name}
                              {r.withdrawn ? (
                                <span className="ml-2 rounded border border-amber-500/50 px-1 py-0.5 text-[10px] uppercase text-amber-500 align-middle">
                                  Udmeldt
                                </span>
                              ) : null}
                              {r.waitlist ? (
                                <span className="ml-2 rounded border border-border px-1 py-0.5 text-[10px] uppercase text-muted-foreground align-middle">
                                  Venteliste
                                </span>
                              ) : null}
                              {r.reserve ? (
                                <span className="ml-2 rounded border border-border px-1 py-0.5 text-[10px] uppercase text-muted-foreground align-middle">
                                  Reserve
                                </span>
                              ) : null}
                            </td>
                            <td className="px-2 py-1.5">
                              <Input
                                className="h-8 min-w-[120px]"
                                value={r.q_best_str}
                                onChange={(e) => setRow(i, { q_best_str: e.target.value })}
                                disabled={r.q_dns}
                              />
                            </td>
                            <td className="px-2 py-1.5">
                              <ResultStatusBadge status={r.status} />
                            </td>
                            <td className="px-2 py-1.5 text-center">
                              <input
                                type="checkbox"
                                checked={r.q_dns}
                                onChange={(e) => setRow(i, { q_dns: e.target.checked, q_nt: e.target.checked ? false : r.q_nt })}
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          );
        })}
        <p className="text-xs text-muted-foreground">
          Pointskala: {pointsTable.join(", ")}. Race sorteres efter omgange og effektiv tid. Quali sorteres udelukkende efter hurtigste omgang og giver ingen point.
        </p>
      </CardContent>
    </Card>

    <Dialog open={!!pendingMatch} onOpenChange={(o) => { if (!o) setPendingMatch(null); }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Match kørere manuelt</DialogTitle>
          <DialogDescription>
            {pendingMatch
              ? `${pendingMatch.names.length} kører(e) i ${pendingMatch.fileName} kunne ikke matches automatisk. Søg efter navn og vælg den rigtige kører — også fra ventelisten — eller lad feltet stå tomt for at springe over.`
              : ""}
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-[50vh] space-y-3 overflow-y-auto pr-1">
          {pendingMatch?.names.map((name) => {
            const key = name.trim().toLowerCase();
            const taken = new Set(Object.entries(matchChoices).filter(([k]) => k !== key).map(([, v]) => v));
            return (
              <div key={key} className="grid gap-2 sm:grid-cols-2 sm:items-center">
                <div className="font-mono text-sm">{name}</div>
                <MatchPicker
                  value={matchChoices[key] ?? null}
                  options={matchCandidates.filter((c) => !taken.has(c.user_id))}
                  onChange={(v) =>
                    setMatchChoices((prev) => {
                      const next = { ...prev };
                      if (!v) delete next[key];
                      else next[key] = v;
                      return next;
                    })
                  }
                />
              </div>
            );
          })}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setPendingMatch(null)}>Annuller</Button>
          <Button
            onClick={async () => {
              const p = pendingMatch;
              if (!p) return;
              setPendingMatch(null);
              await applyParsed(p.parsedRace, p.kind, p.server, p.fileName, matchChoices);
            }}
          >
            Importér
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    </>
  );
}


const MATCH_TAG_LABEL: Record<string, string | null> = {
  grid: null,
  reserve: "Reserve",
  waitlist: "Venteliste",
  withdrawn: "Udmeldt",
};

function MatchPicker({
  value,
  options,
  onChange,
}: {
  value: string | null;
  options: { user_id: string; entry: EntryRec; tag: string }[];
  onChange: (v: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const selected = options.find((o) => o.user_id === value);
  const label = (o: { entry: EntryRec }) =>
    `#${o.entry.car_number} ${o.entry.driver_name} · ${o.entry.car_class} ${o.entry.driver_category}`;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" role="combobox" aria-expanded={open} className="w-full justify-between font-normal">
          <span className="truncate">
            {selected ? label(selected) : <span className="text-muted-foreground">— Spring over —</span>}
          </span>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[--radix-popover-trigger-width] min-w-[280px] p-0" align="start">
        <Command
          filter={(itemValue, search) =>
            itemValue.toLowerCase().includes(search.trim().toLowerCase()) ? 1 : 0
          }
        >
          <CommandInput placeholder="Søg efter navn eller nummer…" />
          <CommandList>
            <CommandEmpty>Ingen kørere fundet.</CommandEmpty>
            <CommandGroup>
              <CommandItem value="__skip spring over" onSelect={() => { onChange(null); setOpen(false); }}>
                — Spring over —
              </CommandItem>
              {options.map((o) => {
                const tag = MATCH_TAG_LABEL[o.tag];
                return (
                  <CommandItem
                    key={o.user_id}
                    value={`${o.entry.driver_name} #${o.entry.car_number} ${o.entry.car_class} ${o.entry.driver_category} ${tag ?? ""} ${o.user_id}`}
                    onSelect={() => { onChange(o.user_id); setOpen(false); }}
                  >
                    <span className="truncate">{label(o)}</span>
                    {tag ? (
                      <span className="ml-auto rounded border border-border px-1 py-0.5 text-[10px] uppercase text-muted-foreground">
                        {tag}
                      </span>
                    ) : null}
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

async function reconcileWaitlist({
  currentDivisionId,
  currentResults,
  allDivisions,
  entries,
  configs,
}: {
  currentDivisionId: string;
  currentResults: any[];
  allDivisions: any[];
  entries: EntryRec[];
  configs: ClassConfig[];
}) {
  const dnsByEntry = new Map<string, number>();
  const entryByUser = new Map<string, EntryRec>();
  const entryByNumber = new Map<number, EntryRec>();
  for (const e of entries) {
    if (!entryByUser.has(e.user_id)) entryByUser.set(e.user_id, e);
    if (e.car_number != null && !entryByNumber.has(e.car_number)) entryByNumber.set(e.car_number, e);
  }

  const countResults = (results: any[]) => {
    for (const r of results) {
      if (!r?.dns) continue;
      const ent =
        (r.user_id ? entryByUser.get(r.user_id) : undefined) ??
        (typeof r.car_number === "number" ? entryByNumber.get(r.car_number) : undefined);
      if (!ent) continue;
      dnsByEntry.set(ent.id, (dnsByEntry.get(ent.id) ?? 0) + 1);
    }
  };


  for (const d of allDivisions) {
    if (d.id === currentDivisionId) continue;
    if (Array.isArray(d.settings?.results)) countResults(d.settings.results);
  }
  countResults(currentResults);

  const updates: { id: string; waitlist: boolean }[] = [];
  for (const cfg of configs) {
    if (!cfg.dns_limit || cfg.dns_limit <= 0) continue;
    const classEntries = entries.filter((e) => e.car_class === cfg.car_class && e.driver_category === cfg.driver_category);
    const grid = classEntries.filter((e) => !e.waitlist);
    const wait = classEntries.filter((e) => e.waitlist).sort((a, b) => +new Date(a.created_at) - +new Date(b.created_at));

    let openSlots = 0;
    const stillOnGrid: EntryRec[] = [];
    for (const e of grid) {
      if ((dnsByEntry.get(e.id) ?? 0) >= cfg.dns_limit) {
        updates.push({ id: e.id, waitlist: true });
        openSlots++;
      } else {
        stillOnGrid.push(e);
      }
    }
    const cap = seatCap(configs as any, cfg.car_class, cfg.driver_category) ?? Infinity;
    const split = isSplitClass(configs as any, cfg.car_class);
    const classOnGrid = entries.filter(
      (e) =>
        e.car_class === cfg.car_class &&
        (!split || e.driver_category === cfg.driver_category) &&
        !e.waitlist &&
        !updates.some((u) => u.id === e.id && u.waitlist),
    ).length;
    const room = Math.max(0, cap - classOnGrid);
    const promotions = Math.min(openSlots, room, wait.length);
    for (let i = 0; i < promotions; i++) {
      updates.push({ id: wait[i].id, waitlist: false });
    }
  }

  for (const u of updates) {
    const { error } = await supabase.from("entries").update({ waitlist: u.waitlist }).eq("id", u.id);
    if (error) throw error;
  }
  if (updates.length > 0) {
    const promoted = updates.filter((u) => !u.waitlist).length;
    const demoted = updates.filter((u) => u.waitlist).length;
    toast.message(`Venteliste opdateret: ${demoted} flyttet til venteliste, ${promoted} rykket op på grid.`);
  }
}
