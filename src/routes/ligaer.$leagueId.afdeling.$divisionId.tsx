import { LiveWeatherReading } from "@/components/LiveWeatherReading";
import { notifyProtestInvolved } from "@/lib/protest-notify.functions";
import { createFileRoute, Link, useParams, useNavigate } from "@tanstack/react-router";
import { parseServerSetup, raceDateForResult, serverForClass, serverName, raceDateFor, hasSplitDates, type ServerKey } from "@/lib/league-servers";
import { classDisplayName, classDisplayNameFor } from "@/lib/class-display";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ArrowLeft, Calendar, ChevronDown, MapPin, MessageSquareWarning, UserX, UserCheck, Users, KeyRound, Lock, CheckCircle2, Timer, Trophy, Clock } from "lucide-react";
import { msToLapStr } from "@/lib/lmu-parser";
import { computeTeamRacePoints, type LineupTeamInfo } from "@/lib/team-points";
import { format, formatDistanceToNow } from "date-fns";
import { da } from "date-fns/locale";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { isResultsPublished } from "@/lib/results-visibility";
import { ResultsStatusBadge } from "@/components/ResultsStatusBadge";
import { ResultStatusBadge } from "@/components/ResultStatusBadge";
import { RESULT_STATUS_LABEL, isResultStatus, type ResultStatus } from "@/lib/result-status";
import { useAuth } from "@/hooks/use-auth";
import { useServerFn } from "@tanstack/react-start";
import { triggerReserveOfferForAbsence, respondReserveOffer, undoDivisionAbsence } from "@/lib/division-reserves.functions";
import { PracticeSessionsList } from "@/components/PracticeSessionsList";
import { WEATHER_BY_KEY, type WeatherKey, type ClassConfig, type EventSettings, EVENT_NUMERIC_FIELDS } from "@/lib/tracks";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { DriverLink } from "@/components/DriverLink";
import { useDonationTier, donationAccentClass } from "@/lib/donation-tier";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { lazy, Suspense } from "react";
import { ClientOnly } from "@tanstack/react-router";
const DriversBriefing = lazy(() => import("@/components/DriversBriefing").then(m => ({ default: m.DriversBriefing })));

export const Route = createFileRoute("/ligaer/$leagueId/afdeling/$divisionId")({
  component: DivisionDetail,
  loader: async ({ params }) => {
    const [{ data: divData }, { data: leagueData }] = await Promise.all([
      supabase.from("divisions").select("name, track, layout, race_date, am_race_date").eq("id", params.divisionId).maybeSingle(),
      supabase.from("leagues").select("name,server_setup").eq("id", params.leagueId).maybeSingle(),
    ]);
    return {
      divName: (divData?.name as string | undefined) ?? null,
      track: (divData?.track as string | undefined) ?? null,
      layout: (divData?.layout as string | undefined) ?? null,
      raceDate: (divData?.race_date as string | undefined) ?? null,
      serverSetup: parseServerSetup(leagueData?.server_setup),
      amRaceDate: divData?.am_race_date ?? null,
      leagueName: (leagueData?.name as string | undefined) ?? null,
    };
  },
  head: ({ params, loaderData }) => {
    const div = loaderData?.divName ?? "Afdeling";
    const league = loaderData?.leagueName ?? "";
    const trackStr = loaderData?.track
      ? `${loaderData.track}${loaderData.layout ? ` (${loaderData.layout})` : ""}`
      : "";
    const title = `${div}${league ? ` – ${league}` : ""} | LMU Danmark`;
    const desc =
      `Detaljer for afdelingen ${div}${league ? ` i ${league}` : ""}: ` +
      `${trackStr ? `${trackStr}, ` : ""}deltagere, lobby info og protest-formular.`;
    const url = `https://danishenduranceseries.dk/ligaer/${params.leagueId}/afdeling/${params.divisionId}`;
    const scripts: Array<{ type: string; children: string }> = [];
    if (loaderData?.divName) {
      scripts.push({
        type: "application/ld+json",
        children: JSON.stringify({
          "@context": "https://schema.org",
          "@type": "SportsEvent",
          name: `${div}${league ? ` – ${league}` : ""}`,
          ...(loaderData.raceDate ? { startDate: loaderData.raceDate } : {}),
          ...(loaderData.track
            ? {
                location: {
                  "@type": "Place",
                  name: trackStr,
                },
              }
            : {}),
          url,
          eventStatus: "https://schema.org/EventScheduled",
          organizer: {
            "@type": "Organization",
            name: "LMU Danmark",
          },
        }),
      });
    }
    if (loaderData?.amRaceDate && loaderData.amRaceDate !== loaderData.raceDate) scripts.push({ type: "application/ld+json", children: JSON.stringify({ "@context": "https://schema.org", "@type": "SportsEvent", name: `${div} – ${league} · ${loaderData.serverSetup.server2_name}`, startDate: loaderData.amRaceDate, url, eventStatus: "https://schema.org/EventScheduled" }) });
    return {
      meta: [
        { title },
        { name: "description", content: desc.slice(0, 160) },
        { property: "og:title", content: title },
        { property: "og:description", content: desc.slice(0, 160) },
        { property: "og:url", content: url },
        { property: "og:type", content: "article" },
      ],
      links: [{ rel: "canonical", href: url }],
      scripts,
    };
  },
});

function DivisionDetail() {
  const { leagueId, divisionId } = useParams({ from: "/ligaer/$leagueId/afdeling/$divisionId" });
  const { user, isAdmin, isSteward } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const { data: div } = useQuery({
    queryKey: ["division", divisionId],
    queryFn: async () => {
      const { data, error } = await supabase.from("divisions").select("*").eq("id", divisionId).single();
      if (error) throw error;
      return data;
    },
  });

  const { data: league } = useQuery({
    queryKey: ["league", leagueId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("leagues")
        .select("id,name,class_configs,briefing_required,protest_tickets_per_season,points_system,teams_allowed,server_setup")
        .eq("id", leagueId)
        .single();
      if (error) throw error;
      return data;
    },
  });

  const { data: signups } = useQuery({
    queryKey: ["league-signups", leagueId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("entries")
        .select("id,user_id,driver_name,car_class,driver_category,car_number,waitlist,created_at,team_id")
        .is("withdrawn_at", null)
        .eq("league_id", leagueId)
        .is("division_id", null)
        .order("created_at", { ascending: true });
      if (error) throw error;
      return data ?? [];
    },
  });

  const signupUserIds = (signups ?? []).map((s) => s.user_id);
  const { data: approvedSet } = useQuery({
    queryKey: ["approved-profiles", signupUserIds.sort().join(",")],
    enabled: signupUserIds.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("id, approved")
        .in("id", signupUserIds);
      if (error) throw error;
      return new Set((data ?? []).filter((p) => p.approved).map((p) => p.id));
    },
  });

  // Public list (no reason) — visible to everyone
  const { data: absences } = useQuery({
    queryKey: ["division-absences", divisionId],
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("division_absences_public")
        .select("id,user_id,created_at")
        .eq("division_id", divisionId);
      if (error) throw error;
      return (data ?? []) as { id: string; user_id: string; created_at: string }[];
    },
  });

  // Reasons — only owner/admin rows are returned by RLS
  const { data: absenceReasons } = useQuery({
    queryKey: ["division-absence-reasons", divisionId, user?.id ?? "anon"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("division_absences")
        .select("id,user_id,reason")
        .eq("division_id", divisionId)
        .not("reason", "is", null);
      if (error) throw error;
      return data ?? [];
    },
  });

  const { data: myProfile } = useQuery({
    queryKey: ["my-profile-approved", user?.id ?? "anon"],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("approved")
        .eq("id", user!.id)
        .maybeSingle();
      if (error) throw error;
      return data as { approved: boolean | null } | null;
    },
  });
  const isApproved = !!myProfile?.approved;

  const { data: lobby } = useQuery({
    queryKey: ["division-lobby", divisionId, user?.id ?? "anon"],
    enabled: !!user && (isApproved || isAdmin || isSteward),
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_division_lobby", { _division_id: divisionId });
      if (error) throw error;
      const row = Array.isArray(data) ? data[0] ?? null : null;
      return (row ?? null) as { lobby_code: string | null; lobby_password: string | null; server_name: string | null; am_lobby_code: string | null; am_lobby_password: string | null; am_server_name: string | null } | null;

    },
  });

  const { data: results } = useQuery({
    queryKey: ["division-results", divisionId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("league_results")
        .select("id,user_id,car_class,car_model,position,points,points_penalty,best_lap_ms,laps,session_type,status")
        .eq("division_id", divisionId)
        .order("session_type", { ascending: true })
        .order("car_class", { ascending: true })
        .order("position", { ascending: true });
      if (error) throw error;
      return data ?? [];
    },
  });

  const resultsPublished = isResultsPublished((div as any)?.settings);
  const resultsConfirmed = !!(div as any)?.settings?.results_confirmed;
  const [resultView, setResultView] = useState<"race" | "qualifying">("race");
  const [teamView, setTeamView] = useState(false);

  const resultUserIds = Array.from(new Set((results ?? []).map((r) => r.user_id)));
  const { data: resultNames } = useQuery({
    queryKey: ["result-driver-names", resultUserIds.sort().join(",")],
    enabled: resultUserIds.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("id, display_name, lmu_name")
        .in("id", resultUserIds);
      if (error) throw error;
      const map = new Map<string, string>();
      for (const p of data ?? []) map.set(p.id, p.display_name || p.lmu_name || "Ukendt kører");
      return map;
    },
  });

  // Division-level entries (reserves who accepted for THIS division only)
  const { data: reserveEntries } = useQuery({
    queryKey: ["division-reserves", divisionId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("entries")
        .select("id,user_id,driver_name,car_class,driver_category,car_number,created_at,team_id")
        .is("withdrawn_at", null)
        .eq("division_id", divisionId);
      if (error) throw error;
      return (data ?? []) as Array<{
        id: string; user_id: string; driver_name: string;
        car_class: string; driver_category: string; car_number: number | null; created_at: string;
      }>;
    },
  });

  // Team-navne til team-resultater (fra tilmeldte køreres team_id)
  const resultTeamIds = Array.from(
    new Set(
      [...(signups ?? []), ...(reserveEntries ?? [])]
        .map((e: any) => e.team_id)
        .filter(Boolean) as string[],
    ),
  );
  const { data: teamNameMap } = useQuery({
    queryKey: ["division-team-names", resultTeamIds.sort().join(",")],
    enabled: resultTeamIds.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase.from("teams").select("id,name").in("id", resultTeamIds);
      if (error) throw error;
      const map = new Map<string, string>();
      for (const t of data ?? []) map.set(t.id, t.name);
      return map;
    },
  });

  // Hvornår hvert lineup-medlem tæller med (kørere tilføjet midt i sæsonen
  // tæller først fra afdelinger der køres efter tilføjelsen).
  const { data: lineupEffectiveFrom } = useQuery({
    queryKey: ["league-lineup-effective-from", leagueId],
    enabled: !!leagueId,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("league_team_lineup")
        .select("user_id, status, effective_from")
        .eq("league_id", leagueId);
      if (error) throw error;
      const map = new Map<string, string | null>();
      for (const r of (data ?? []) as any[]) {
        if (r.status === "declined") continue;
        map.set(r.user_id as string, (r.effective_from as string | null) ?? null);
      }
      return map;
    },
  });

  // My pending reserve offer for this division
  const { data: myOffer } = useQuery({
    queryKey: ["my-reserve-offer", divisionId, user?.id ?? "anon"],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("division_reserve_offers")
        .select("id,car_class,driver_category,expires_at,status,absentee_user_id")
        .eq("division_id", divisionId)
        .eq("offered_user_id", user!.id)
        .eq("status", "pending")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const absenceByUser = new Map((absences ?? []).map((a) => [a.user_id, a]));
  const reasonByUser = new Map((absenceReasons ?? []).map((a) => [a.user_id, a.reason]));
  const myAbsence = user ? absenceByUser.get(user.id) : undefined;
  const mySignup = (reserveEntries ?? []).find((e) => e.user_id === user?.id) ?? (signups ?? []).find((e) => e.user_id === user?.id && !e.waitlist);
  const serverSetup = parseServerSetup((league as any)?.server_setup);
  const myServer: ServerKey | null = mySignup ? serverForClass(serverSetup, mySignup.car_class, mySignup.driver_category) : null;
  const myRaceDate = raceDateFor((div ?? {}) as any, myServer ?? "server1");
  const splitDates = hasSplitDates((div ?? {}) as any);
  const reserveUserIds = new Set((reserveEntries ?? []).map((r) => r.user_id));

  const configs: ClassConfig[] = Array.isArray((league as any)?.class_configs) ? (league as any).class_configs : [];
  const keys = configs.length
    ? configs.map((c) => `${c.car_class} · ${c.driver_category}`)
    : Array.from(new Set((signups ?? []).map((e) => `${e.car_class} · ${e.driver_category}`)));

  const grouped: Record<string, any[]> = {};
  for (const k of keys) grouped[k] = [];
  // League-level entries first
  for (const e of signups ?? []) {
    const k = `${e.car_class} · ${e.driver_category}`;
    (grouped[k] ??= []).push({ ...e, _kind: "league" });
  }
  // Reserve entries appended in their class/cat group
  for (const r of reserveEntries ?? []) {
    const k = `${r.car_class} · ${r.driver_category}`;
    (grouped[k] ??= []).push({ ...r, waitlist: false, _kind: "reserve" });
  }

  const respondOffer = useServerFn(respondReserveOffer);


  const offerResponse = useMutation({
    mutationFn: async (vars: { accept: boolean }) => {
      if (!myOffer) throw new Error("Intet aktivt tilbud");
      return await respondOffer({ data: { offerId: myOffer.id, accept: vars.accept } });
    },
    onSuccess: (_res, vars) => {
      toast.success(vars.accept ? "Du er på griddet til denne afdeling" : "Tilbud afslået");
      qc.invalidateQueries({ queryKey: ["my-reserve-offer", divisionId] });
      qc.invalidateQueries({ queryKey: ["division-reserves", divisionId] });
    },
    onError: (e: any) => toast.error(e.message),
  });

  const totalSignups = signups?.length ?? 0;
  const absentCount = absences?.length ?? 0;
  const participantCount = totalSignups - absentCount;
  const catByUserClass = new Map<string, string>();
  for (const e of [...(signups ?? []), ...(reserveEntries ?? [])]) {
    if (e.driver_category) catByUserClass.set(`${e.user_id}|${e.car_class}`, e.driver_category);
  }

  // Anonymous visitors can browse afdelings-siden; interaktive elementer er gated længere nede.

  return (
    <div className="space-y-8">
      <Link to="/ligaer/$leagueId" params={{ leagueId }} className="inline-flex items-center gap-1 text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground transition hover:text-foreground">
        <ArrowLeft className="h-3 w-3" /> Tilbage
      </Link>

      <header className="space-y-3">
        <div className="space-y-1">
          <p className="text-xs font-medium uppercase tracking-[0.18em] text-primary">Afdeling</p>
          <h1 className="text-2xl font-bold tracking-tight">{div?.name}</h1>
          {league?.name && <p className="text-sm text-muted-foreground">{league.name}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {div?.track && <Badge variant="outline" className="gap-1"><MapPin className="h-3 w-3" />{div.track}{div.layout ? ` · ${div.layout}` : ""}</Badge>}
          {div?.race_date && !splitDates && <Badge variant="outline" className="gap-1"><Calendar className="h-3 w-3" />{format(new Date(div.race_date), "dd MMM yyyy HH:mm")}</Badge>}
          {(div?.settings as any)?.event_settings?.race_minutes != null && (
            <Badge variant="outline" className="gap-1"><Timer className="h-3 w-3" /> {(div!.settings as any).event_settings.race_minutes} min</Badge>
          )}
          {(div?.settings as any)?.temperature != null && (
            <Badge variant="outline" className="gap-1">{(div!.settings as any).temperature}°C</Badge>
          )}
        </div>
      </header>

      {splitDates && div && (
        <div className="grid gap-2 sm:grid-cols-2">
          {(["server1", "server2"] as const).map((k) => {
            const d = raceDateFor(div as any, k);
            const mine = myServer === k;
            const classes = configs.filter((c) => serverForClass(serverSetup, c.car_class, c.driver_category) === k).map(classDisplayName);
            return (
              <div key={k} className={`rounded-lg border p-3 ${mine ? "border-primary bg-primary/10" : "border-border"}`}>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold">{serverName(serverSetup, k)}</p>
                  {mine && <Badge className="shrink-0">Dit løb</Badge>}
                </div>
                {classes.length > 0 && <p className="text-xs text-muted-foreground">{classes.join(" · ")}</p>}
                {d && <p className="mt-1 flex items-center gap-1 text-sm"><Calendar className="h-3 w-3" />{format(new Date(d), "EEEE dd MMM yyyy 'kl.' HH:mm", { locale: da })}</p>}
              </div>
            );
          })}
        </div>
      )}

      {user && (league as any)?.briefing_required !== false && (
        <ClientOnly fallback={null}>
          <Suspense fallback={null}>
            <DriversBriefing
                  serverKey={myServer ?? "server1"}
                  serverLabel={serverName(serverSetup,myServer ?? "server1")}
              divisionId={divisionId}
              raceDate={myRaceDate}
              briefingOpenMinutesBefore={
                ((div?.settings as any)?.event_settings?.briefing_open_minutes_before as number | undefined) ?? 30
              }
            />
          </Suspense>
        </ClientOnly>
      )}

      {(div?.settings as any)?.weather_mode === "on_day" && (
        <Card>
          <CardHeader><CardTitle className="text-base">Vejr</CardTitle></CardHeader>
          <CardContent><LiveWeatherReading className="text-sm" /></CardContent>
        </Card>
      )}
      {(div?.settings as any)?.weather_mode !== "on_day" && Array.isArray((div?.settings as any)?.weather) && (div!.settings as any).weather.length > 0 && (
        <Card>
          <CardHeader><CardTitle className="text-base">Vejr</CardTitle></CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-2">
              {((div!.settings as any).weather as WeatherKey[]).map((key, i) => {
                const w = WEATHER_BY_KEY[key];
                if (!w) return null;
                const Icon = w.icon;
                return (
                  <span key={i} className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 text-xs">
                    <span className="text-muted-foreground">Slot {i + 1}</span>
                    <Icon className="h-4 w-4" /> {w.label}
                  </span>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      <EventSettingsCard settings={((div?.settings as any)?.event_settings ?? {}) as EventSettings} />

      {(() => {
        const staffView = isAdmin || isSteward;
        const hasPro = !!(lobby?.lobby_code || lobby?.lobby_password || lobby?.server_name) && (staffView || myServer !== "server2");
        const hasAm = !!(lobby?.am_lobby_code || lobby?.am_lobby_password || lobby?.am_server_name) && (staffView || myServer !== "server1");
        const hasLobby = hasPro || hasAm;
        if (!user || (!mySignup && !isAdmin && !isSteward)) return null;
        if (!isApproved && !isAdmin && !isSteward) {
          return (
            <Card className="border-dashed">
              <CardContent className="flex items-start gap-2 py-4 text-sm text-muted-foreground">
                <Lock className="mt-0.5 h-4 w-4 shrink-0" />
                <span>Lobby code og password vises når din profil er godkendt af en admin.</span>
              </CardContent>
            </Card>
          );
        }
        if (!hasLobby) return null;
        const row = (label: string, value: string) => (
          <div className="flex items-center justify-between gap-3 rounded border border-border px-3 py-2">
            <span className="text-xs uppercase tracking-wide text-muted-foreground">{label}</span>
            <span className="font-mono font-semibold">{value}</span>
          </div>
        );
        return (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base flex items-center gap-2"><KeyRound className="h-4 w-4 text-primary" /> Lobby info</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              {hasPro && (
                <div className="space-y-2">
                  {(hasAm || splitDates) && <p className="text-xs font-semibold tracking-wide text-primary">{serverSetup.server1_name}{myServer === "server1" ? " · dit løb" : ""}</p>}
                  {lobby?.server_name && row("Server navn", lobby.server_name)}
                  {lobby?.lobby_code && row("Lobby code", lobby.lobby_code)}
                  {lobby?.lobby_password && row("Password", lobby.lobby_password)}
                </div>
              )}
              {hasAm && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold tracking-wide text-primary">{serverSetup.server2_name}{myServer === "server2" ? " · dit løb" : ""}</p>
                  {lobby?.am_server_name && row("Server navn", lobby.am_server_name)}
                  {lobby?.am_lobby_code && row("Lobby code", lobby.am_lobby_code)}
                  {lobby?.am_lobby_password && row("Password", lobby.am_lobby_password)}
                </div>
              )}
            </CardContent>
          </Card>
        );
      })()}



      {user && myOffer && (
        <Card className="border-amber-500/60 bg-amber-500/10">
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <Clock className="h-4 w-4 text-amber-600" /> Reserveplads tilbudt
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p>
              Du er tilbudt en reserveplads til denne afdeling i {classDisplayNameFor(configs, myOffer.car_class, myOffer.driver_category)}.
              Pladsen gælder <strong>kun denne ene afdeling</strong> — bagefter er du tilbage på ventelisten med din nuværende plads i køen.
            </p>
            <p className="text-xs text-amber-700 dark:text-amber-400 font-medium">
              Du har til og med {format(new Date(myOffer.expires_at), "dd MMM HH:mm", { locale: da })} til at besvare tilbuddet.
            </p>
            <p className="text-xs text-muted-foreground">
              Udløber {formatDistanceToNow(new Date(myOffer.expires_at), { addSuffix: true, locale: da })}.
              Hvis du afslår eller ikke svarer, går tilbuddet videre til den næste på ventelisten.
            </p>
            <div className="flex gap-2">
              <Button size="sm" disabled={offerResponse.isPending} onClick={() => offerResponse.mutate({ accept: true })}>
                <UserCheck className="h-4 w-4 mr-1" /> Accepter
              </Button>
              <Button size="sm" variant="outline" disabled={offerResponse.isPending} onClick={() => offerResponse.mutate({ accept: false })}>
                Afslå
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <div className="flex flex-wrap gap-2">
        {!user && (
          <Button onClick={() => navigate({ to: "/login" })}>Log ind</Button>
        )}
        {user && !mySignup && (
          <p className="text-sm text-muted-foreground">Du er ikke tilmeldt ligaen. Tilmeld dig på ligasiden for at deltage.</p>
        )}
        {user && mySignup && !myAbsence && (
          <AbsenceDialog divisionId={divisionId} userId={user.id} />
        )}
        {user && myAbsence && (
          <UndoAbsenceControl divisionId={divisionId} />
        )}
        {user && <ProtestDialog leagueId={leagueId} divisionId={divisionId} currentUserId={user.id} ticketsPerSeason={(league as any)?.protest_tickets_per_season ?? 3} />}
      </div>

      <PracticeSessionsList divisionId={divisionId} />


      <section className="space-y-4">
        <Collapsible defaultOpen={false}>
          <div className="flex items-center justify-between gap-2">
            <CollapsibleTrigger className="group flex items-center gap-2 text-primary transition hover:text-primary/80">
              <Users className="h-4 w-4" />
              <h2 className="text-xs font-semibold uppercase tracking-[0.18em]">
                Vis deltagere ({participantCount}/{totalSignups})
              </h2>
              <ChevronDown className="h-4 w-4 transition-transform group-data-[state=open]:rotate-180" />
            </CollapsibleTrigger>
            {absentCount > 0 && (
              <span className="text-xs text-muted-foreground">{absentCount} deltager ikke</span>
            )}
          </div>
          <CollapsibleContent className="space-y-3 pt-4">
            {totalSignups === 0 && <p className="text-sm text-muted-foreground">Ingen tilmeldte til ligaen endnu.</p>}
            <div className="space-y-3">
              {Object.entries(grouped).map(([k, list]) => {
                if (!list || list.length === 0) return null;
                const [cls, cat] = k.split(" · ");
                const cfg = configs.find((c) => c.car_class === cls && c.driver_category === cat);
                const sorted = [...list].sort((a, b) => (a.car_number ?? 0) - (b.car_number ?? 0));
                return (
                  <Card key={k}>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm flex items-center gap-2">
                        <span>{cfg ? classDisplayName(cfg) : cls}</span>
                        <Badge variant="secondary" className="text-[10px]">{serverName(serverSetup, serverForClass(serverSetup, cls, cat))}</Badge>
                        {!cfg?.display_name?.trim() && <Badge variant="outline" className="text-[10px]">{cat}</Badge>}
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="pt-0">
                      <p className="mb-2 text-xs text-muted-foreground">{raceDateFor(div ?? {}, serverForClass(serverSetup, cls, cat)) ? format(new Date(raceDateFor(div ?? {}, serverForClass(serverSetup, cls, cat))!), "dd MMM yyyy HH:mm") : "Dato afventer"}</p>
                      <ul className="divide-y divide-border">
                        {sorted.map((e) => {
                          const ab = absenceByUser.get(e.user_id);
                          return (
                            <DriverEntryRow
                              key={e.id}
                              userId={e.user_id}
                              absent={!!ab}
                            >
                              <span className="inline-flex h-7 w-14 shrink-0 items-center justify-center rounded bg-muted px-1 font-mono text-xs font-semibold tabular-nums">
                                #{e.car_number}
                              </span>
                              <DriverLink userId={e.user_id} name={e.driver_name} className={`min-w-0 flex-1 truncate ${ab ? "line-through" : ""}`} />
                              <span className="ml-auto flex shrink-0 items-center gap-1.5">
                                {approvedSet?.has(e.user_id) && (
                                  <Badge variant="secondary" className="gap-1 whitespace-nowrap text-[10px] text-green-700 dark:text-green-400" title="Godkendt kører">
                                    <CheckCircle2 className="h-3 w-3" /> Godkendt
                                  </Badge>
                                )}
                                {e.waitlist && <Badge variant="outline" className="whitespace-nowrap text-[10px]">Venteliste</Badge>}
                                {e._kind === "reserve" && (
                                  <Badge variant="secondary" className="gap-1 whitespace-nowrap text-[10px] bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30" title="Reserve — kører kun denne afdeling">
                                    Reserve
                                  </Badge>
                                )}
                                {ab && (
                                  <Badge variant="secondary" className="gap-1 whitespace-nowrap text-[10px]" title={reasonByUser.get(e.user_id) ?? undefined}>
                                    <UserX className="h-3 w-3" /> Deltager ikke
                                  </Badge>
                                )}
                              </span>
                            </DriverEntryRow>
                          );
                        })}
                      </ul>
                    </CardContent>
                  </Card>
                );
              })}
            </div>

            {(absenceReasons?.length ?? 0) > 0 && (
              <div className="mt-4">
                <h3 className="mb-2 text-sm font-semibold text-muted-foreground">Begrundelser</h3>
                <ul className="space-y-1.5">
                  {(absenceReasons ?? []).map((a) => {
                    const e = (signups ?? []).find((s) => s.user_id === a.user_id);
                    return (
                      <li key={a.id} className="rounded border border-border px-3 py-2 text-sm">
                        <DriverLink userId={e?.user_id} name={e?.driver_name ?? "Ukendt kører"} className="font-medium" />:{" "}
                        <span className="text-muted-foreground">{a.reason}</span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </CollapsibleContent>
        </Collapsible>
      </section>


    </div>
  );
}

function DriverEntryRow({ userId, absent, children }: { userId: string; absent: boolean; children: React.ReactNode }) {
  const tier = useDonationTier(userId);
  return (
    <li className={cn(
      "flex items-center gap-3 py-2 text-sm",
      absent && "opacity-60",
      tier && "px-3 my-1",
      donationAccentClass(tier),
    )}>
      {children}
    </li>

  );
}



function AbsenceDialog({ divisionId, userId }: { divisionId: string; userId: string }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const trigger = useServerFn(triggerReserveOfferForAbsence);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmed || submitting) return;
    setSubmitting(true);
    const { error } = await supabase.from("division_absences").insert({
      division_id: divisionId,
      user_id: userId,
      reason: reason.trim() || null,
    });
    if (error) {
      toast.error(error.code === "42501" ? "Du kan kun melde afbud, før dit løb er startet." : error.message);
      setSubmitting(false);
      return;
    }
    toast.success("Markeret som ikke-deltagende — leder efter reserve");
    setOpen(false);
    setReason("");
    setConfirmed(false);
    qc.invalidateQueries({ queryKey: ["division-absences", divisionId] });
    try {
      const res = await trigger({ data: { divisionId } });
      if (res.ok) toast.success("En reserve er blevet tilbudt pladsen");
    } catch (err) {
      console.error("trigger reserve failed", err);
    }
    qc.invalidateQueries({ queryKey: ["division-reserves", divisionId] });
    setSubmitting(false);
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { setOpen(v); if (!v) { setConfirmed(false); } }}>
      <DialogTrigger asChild>
        <Button variant="outline" className="gap-1"><UserX className="h-4 w-4" /> Deltager ikke</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Marker som ikke-deltagende</DialogTitle></DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
            <strong>Vigtigt:</strong> Når du bekræfter, kan dette ikke fortrydes. Din plads bliver tilbudt en reserve, og du kan ikke køre denne afdeling. Du beholder din plads på griddet for resten af sæsonen.
          </div>
          <div>
            <Label>Begrundelse (valgfri)</Label>
            <Textarea
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={3}
              placeholder="Fx ferie, sygdom, andet løb…"
            />
          </div>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
              className="mt-1"
            />
            <span>Jeg forstår at dette ikke kan fortrydes, og at min plads gives videre til en reserve.</span>
          </label>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Annuller</Button>
            <Button type="submit" variant="destructive" disabled={!confirmed || submitting}>
              {submitting ? "Bekræfter…" : "Bekræft udeblivelse"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function UndoAbsenceControl({ divisionId }: { divisionId: string }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const undoFn = useServerFn(undoDivisionAbsence);

  const submit = async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await undoFn({ data: { divisionId } });
      toast.success("Du er tilbage på griddet");
      setOpen(false);
      qc.invalidateQueries({ queryKey: ["division-absences", divisionId] });
      qc.invalidateQueries({ queryKey: ["division-absence-reasons", divisionId] });
      qc.invalidateQueries({ queryKey: ["division-reserves", divisionId] });
      qc.invalidateQueries({ queryKey: ["my-reserve-offer", divisionId] });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex items-center gap-2">
      <Badge variant="outline" className="gap-1"><UserX className="h-3 w-3" /> Markeret som ikke-deltagende</Badge>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>
          <Button variant="outline" size="sm" className="gap-1">
            <UserCheck className="h-4 w-4" /> Deltag alligevel
          </Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader><DialogTitle>Deltag alligevel</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">
            Er du sikker på, at du vil fortryde dit afbud og deltage alligevel? Dette er kun muligt, så længe ingen reserve har accepteret pladsen. Eventuelle igangværende reservetilbud bliver trukket tilbage.
          </p>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Annuller</Button>
            <Button type="button" onClick={submit} disabled={submitting}>
              {submitting ? "Bekræfter…" : "Ja, deltag alligevel"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

type EntryLite = { user_id: string; driver_name: string; car_class: string; driver_category: string };
type ProtestServer = { server_key: ServerKey; server_name: string; opens_at: string | null; closes_at: string | null; participants: EntryLite[] };

function ProtestDialog({ leagueId, divisionId, currentUserId, ticketsPerSeason }: { leagueId: string; divisionId: string; currentUserId: string; ticketsPerSeason: number }) {
  const notify = useServerFn(notifyProtestInvolved);
  const qc = useQueryClient();
  const [chosenServer, setChosenServer] = useState<ServerKey | null>(null);
  const { data: contexts = [], error: contextError } = useQuery({
    queryKey: ["protest-context", divisionId, currentUserId], refetchInterval: 15000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("protest_context", { _division: divisionId });
      if (error) throw error;
      return data as unknown as ProtestServer[];
    },
  });
  const context = contexts.find(c => c.server_key === chosenServer) ?? contexts[0];
  const windowOpen = !!context?.opens_at && !!context.closes_at && Date.now() >= Date.parse(context.opens_at) && Date.now() < Date.parse(context.closes_at);
  const [open, setOpen] = useState(false);
  const [lap, setLap] = useState("");
  const [corner, setCorner] = useState("");
  const [involved, setInvolved] = useState<string[]>([""]);
  const [desc, setDesc] = useState("");
  const [video, setVideo] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Tally how many tickets the user has used in this league.
  // A ticket is "spent" when a protest the user submitted has been ruled with
  // outcome 'no_penalty' (i.e. ikke medhold).
  const { data: usedTickets = 0 } = useQuery({
    enabled: !!currentUserId && !!leagueId,
    queryKey: ["protest-tickets-used", leagueId, currentUserId],
    queryFn: async () => {
      const { data: divs } = await supabase
        .from("divisions")
        .select("id")
        .eq("league_id", leagueId);
      const divIds = (divs ?? []).map((d) => d.id);
      if (divIds.length === 0) return 0;
      const { count } = await supabase
        .from("protests")
        .select("id", { count: "exact", head: true })
        .eq("submitted_by", currentUserId)
        .eq("status", "ruled")
        .eq("verdict_outcome", "no_penalty")
        .in("division_id", divIds);
      return count ?? 0;
    },
  });
  const ticketsRemaining = Math.max(0, ticketsPerSeason - usedTickets);
  const outOfTickets = ticketsRemaining <= 0;


  const eligible = context?.participants ?? [];

  const updateDriver = (idx: number, val: string) => {
    setInvolved((arr) => arr.map((v, i) => (i === idx ? val : v)));
  };
  const addDriver = () => setInvolved((arr) => [...arr, ""]);
  const removeDriver = (idx: number) =>
    setInvolved((arr) => (arr.length === 1 ? [""] : arr.filter((_, i) => i !== idx)));

  const reset = () => {
    setLap(""); setCorner(""); setInvolved([""]); setDesc(""); setVideo("");
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    try { await doSubmit(); } finally { setSubmitting(false); }
  };

  const doSubmit = async () => {
    if (!windowOpen || !context) { toast.error("Protestvinduet er ikke åbent for din server."); return; }
    if (outOfTickets) { toast.error("Du har ingen protest-billetter tilbage i denne liga"); return; }
    if (video && !/^https?:\/\//i.test(video)) { toast.error("Video link skal være en gyldig URL"); return; }


    // Dedupe selected user IDs
    const userIds = Array.from(new Set(involved.filter(Boolean)));
    if (userIds.length === 0) { toast.error("Vælg mindst én indklaget kører"); return; }

    const { data: protestId, error } = await supabase.rpc("submit_server_protest", {
      _division: divisionId, _server: context.server_key, _involved: userIds,
      _description: desc.trim(), _lap: lap ? Number(lap) : undefined,
      _corner: corner.trim() || undefined, _video: video.trim() || undefined,
    });
    if (error || !protestId) { toast.error(error?.message ?? "Kunne ikke oprette protest"); return; }
    qc.invalidateQueries({ queryKey: ["protest-context", divisionId, currentUserId] });
    try { await notify({ data: { protestId } }); }
    catch { toast.warning("Protesten er gemt, men beskeden kunne ikke sendes."); }

    toast.success("Protest indsendt");
    setOpen(false); reset();
  };

  return (
    <div className="space-y-2">
      {contexts.length > 1 && <Select value={context?.server_key} onValueChange={v => { setChosenServer(v as ServerKey); setInvolved([""]); }}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{contexts.map(c => <SelectItem key={c.server_key} value={c.server_key}>{c.server_name}</SelectItem>)}</SelectContent></Select>}
      <p className="text-xs text-muted-foreground">{contextError ? "Kunne ikke hente protestfristen. Prøv igen." : !context ? "Protester kræver deltagelse i denne afdeling." : `${context.server_name} · ${windowOpen ? "Frist" : context.opens_at && Date.now() < Date.parse(context.opens_at) ? "Åbner" : "Lukket"}: ${format(new Date((context.opens_at && Date.now() < Date.parse(context.opens_at) ? context.opens_at : context.closes_at) ?? 0), "dd MMM yyyy HH:mm")}`}</p>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button disabled={!windowOpen || outOfTickets} variant="outline" className="gap-1"><MessageSquareWarning className="h-4 w-4" /> Indsend protest</Button></DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Indsend protest · {context?.server_name}</DialogTitle></DialogHeader>
        <div className={`rounded-md border p-3 text-xs ${outOfTickets ? "border-destructive/50 bg-destructive/10 text-destructive" : "border-border bg-muted/40 text-muted-foreground"}`}>
          <p className="font-medium text-foreground">Du har {ticketsRemaining} af {ticketsPerSeason} protest-billetter tilbage i denne liga.</p>
          <p className="mt-1">Får du <span className="font-medium text-foreground">medhold</span>, koster det <span className="font-medium text-foreground">ingen billet</span>. Får du <span className="font-medium text-foreground">ikke medhold</span>, koster det <span className="font-medium text-foreground">1 billet</span>.</p>
          {outOfTickets && <p className="mt-1 font-medium">Du kan ikke indsende flere protester i denne liga.</p>}
        </div>
        <form onSubmit={submit} className="space-y-3">

          <div className="grid grid-cols-2 gap-3">
            <div><Label>Omgang</Label><Input type="number" min={1} value={lap} onChange={(e) => setLap(e.target.value)} /></div>
            <div><Label>Sving</Label><Input maxLength={50} value={corner} onChange={(e) => setCorner(e.target.value)} placeholder="fx T7" /></div>
          </div>
          <div className="space-y-2">
            <Label>Involverede kørere</Label>
            {eligible.length === 0 && (
              <p className="text-xs text-muted-foreground">Ingen andre deltagere på din server.</p>
            )}
            {involved.map((v, i) => {
              const otherSelected = involved.filter((_, idx) => idx !== i);
              const options = eligible.filter((e) => !otherSelected.includes(e.user_id));
              return (
                <div key={i} className="flex gap-2">
                  <Select value={v} onValueChange={(val) => updateDriver(i, val)}>
                    <SelectTrigger className="flex-1">
                      <SelectValue placeholder={`Vælg kører ${i + 1}`} />
                    </SelectTrigger>
                    <SelectContent>
                      {options.map((e) => (
                        <SelectItem key={e.user_id} value={e.user_id}>{e.driver_name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {(involved.length > 1 || v) && (
                    <Button type="button" variant="ghost" size="sm" onClick={() => removeDriver(i)} className="shrink-0">
                      Fjern
                    </Button>
                  )}
                </div>
              );
            })}
            <Button type="button" variant="outline" size="sm" onClick={addDriver} disabled={involved.length >= eligible.length}>
              + Tilføj kører
            </Button>
          </div>
          <div><Label>Beskrivelse</Label><Textarea required maxLength={2000} value={desc} onChange={(e) => setDesc(e.target.value)} rows={4} /></div>
          <div><Label>Video-link (valgfri)</Label><Input type="url" maxLength={500} value={video} onChange={(e) => setVideo(e.target.value)} placeholder="https://…" /></div>
          <DialogFooter><Button type="submit" disabled={outOfTickets || submitting}>{submitting ? "Sender…" : "Send"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
    </div>
  );
}

function EventSettingsCard({ settings }: { settings: EventSettings }) {
  const rows = EVENT_NUMERIC_FIELDS
    .map((f) => {
      const v = settings[f.key] as number | undefined;
      return v == null || Number.isNaN(v) ? null : { label: f.label, value: `${v}${f.suffix ? ` ${f.suffix}` : ""}` };
    })
    .filter(Boolean) as { label: string; value: string }[];
  if (settings.in_game_time) rows.push({ label: "In-game tid", value: settings.in_game_time });

  if (rows.length === 0) return null;

  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="text-base">Event settings</CardTitle></CardHeader>
      <CardContent>
        <table className="w-full text-sm">
          <tbody>
            {rows.map((r) => (
              <tr key={r.label} className="border-t border-border first:border-t-0">
                <td className="py-1.5 pr-2 text-muted-foreground">{r.label}</td>
                <td className="py-1.5 text-right font-medium tabular-nums">{r.value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}
