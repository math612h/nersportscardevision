import { PrizePoolsView } from "@/components/PrizePoolsView";
import { prizeCount } from "@/lib/prize-pools";
import { LiveWeatherReading } from "@/components/LiveWeatherReading";
import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { parseServerSetup, raceDateForResult, serverForClass, serverName, raceDateFor, hasSplitDates, lastStart, type ServerSetup, type ServerKey } from "@/lib/league-servers";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, useMemo } from "react";
import { Calendar, BookOpen, ArrowLeft, ChevronDown, ChevronRight, MapPin, UserPlus, UserMinus, Users, Trophy, ArrowUpRight, CheckCircle2, KeyRound, Settings as SettingsIcon, Timer, Shield, Lock, Gift } from "lucide-react";
import { useEffect } from "react";
import { format } from "date-fns";
import { toast } from "sonner";
import { toastError } from "@/lib/toast";
import { supabase } from "@/integrations/supabase/client";
import { isResultsPublished } from "@/lib/results-visibility";
import { ResultStatusBadge, StatusLegend } from "@/components/ResultStatusBadge";
import { sendTransactionalEmail } from "@/lib/email/send";
import { useAuth } from "@/hooks/use-auth";
import { useServerFn } from "@tanstack/react-start";
import { leaveLeague, updateMyLeagueEntry, changeMyLeagueClass } from "@/lib/leagues.functions";
import { ensureMyJoinerPoints } from "@/lib/league-results.functions";
import { assignDiscordRoleForEntry, removeDiscordRoleForEntry } from "@/lib/discord.functions";
import { suggestSignupCategory } from "@/lib/signup-category.functions";

import { checkDiscordGuildMembership } from "@/lib/discord-guild.functions";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { UserAvatar } from "@/components/UserAvatar";
import { TeamAvatarOnly } from "@/components/TeamAvatar";
import { DonorFrame } from "@/lib/donation-tier";
import { computeTeamRacePoints } from "@/lib/team-points";
import { aggregateStandings, compareStandings } from "@/lib/league-standings";
import { sortClassCategoryKeys } from "@/lib/driver-categories";
import { classDisplayName, classDisplayNameFor } from "@/lib/class-display";
import { resignupLockedCar, type PreviousEntry, type CarLockSettings } from "@/lib/resignup-car-lock";
import { formatCategoryLockNotice } from "@/lib/category-lock";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { DivisionTrackImage, TrackPollBox, divisionTrackFiles, trackLabel } from "@/components/DivisionTrackVisual";
import { WEATHER_BY_KEY, type WeatherKey, type ClassConfig, type EventSettings, EVENT_AID_FIELDS, getTrackImageFile } from "@/lib/tracks";
import { seatCap, isSplitClass, capacityBuckets } from "@/lib/class-capacity";
import { CARS_BY_CLASS, classColor } from "@/lib/lmu-cars";
import { Checkbox } from "@/components/ui/checkbox";
import { acknowledgeLeagueRules } from "@/lib/league-rules.functions";
import { PracticeSessionsList } from "@/components/PracticeSessionsList";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { LeagueTeamsList } from "@/components/LeagueTeamsList";
import { LeagueTeamSignupEntry } from "@/components/LeagueTeamSignupEntry";
import { MembershipPaymentButton, useLeagueMembership } from "@/components/MembershipPayment";
import { membershipSignupAction } from "@/lib/membership";


export const Route = createFileRoute("/ligaer/$leagueId/")({
  component: LeagueDetail,
  loader: async ({ params }) => {
    const { data } = await supabase
      .from("leagues")
      .select("name, description, is_offseason")
      .eq("id", params.leagueId)
      .maybeSingle();
    return {
      leagueName: (data?.name as string | undefined) ?? null,
      leagueDesc: (data?.description as string | undefined) ?? null,
      isOffseason: !!(data as any)?.is_offseason,
    };
  },
  head: ({ params, loaderData }) => {
    const name = loaderData?.leagueName ?? "Liga";
    const kind = loaderData?.isOffseason ? "Off-season event" : "Liga";
    const title = `${name} — ${kind} | LMU Danmark`;
    const desc =
      loaderData?.leagueDesc?.slice(0, 155) ??
      `${name}: afdelinger, tilmeldte kørere, regelsæt og stillinger i LMU Danmark.`;
    const url = `https://danishenduranceseries.dk/ligaer/${params.leagueId}`;
    return {
      meta: [
        { title },
        { name: "description", content: desc },
        { property: "og:title", content: title },
        { property: "og:description", content: desc },
        { property: "og:url", content: url },
        { property: "og:type", content: "website" },
        { name: "twitter:card", content: "summary" },
      ],
      links: [{ rel: "canonical", href: url }],
    };
  },
});

function useCountdown(target: number | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (target == null) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [target]);
  if (target == null) return null;
  const diff = target - now;
  if (diff <= 0) return { diff: 0, d: 0, h: 0, m: 0, s: 0 };
  const s = Math.floor(diff / 1000);
  return { diff, d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600), m: Math.floor((s % 3600) / 60), s: s % 60 };
}

function SignupOpensBanner({ opensAt }: { opensAt: string | null }) {
  const target = opensAt ? new Date(opensAt).getTime() : null;
  const c = useCountdown(target);
  if (!opensAt) {
    return (
      <div className="space-y-1 rounded-md border border-dashed border-border bg-muted/40 p-3 text-sm">
        <p className="font-medium">Tilmeldingen åbner: To Be Announced</p>
        <p className="text-xs text-muted-foreground">Du kan se sæsonens indhold her. Tilmelding og kontingentbetaling åbner først, når tilmeldingen åbner.</p>
      </div>
    );
  }
  if (!target || Number.isNaN(target)) return null;
  if (!c || c.diff <= 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-md border border-primary/40 bg-primary/5 p-3 text-sm">
      <Timer className="h-4 w-4 text-primary" />
      <span className="font-medium">Tilmelding åbner om</span>
      <span className="font-mono tabular-nums font-semibold text-primary">
        {c.d}d {String(c.h).padStart(2, "0")}t {String(c.m).padStart(2, "0")}m {String(c.s).padStart(2, "0")}s
      </span>
      <span className="text-xs text-muted-foreground">({format(new Date(opensAt), "dd MMM yyyy HH:mm")})</span>
    </div>
  );
}

function RaceCountdown({ raceDate }: { raceDate: string }) {
  const target = new Date(raceDate).getTime();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  if (Number.isNaN(target)) return null;
  const diff = target - now;
  if (diff <= 0) {
    return (
      <Badge className="gap-1 bg-primary text-primary-foreground animate-pulse">
        <Timer className="h-3 w-3" /> LIVE
      </Badge>
    );
  }
  const s = Math.floor(diff / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const label =
    d > 0 ? `${d}d ${h}t ${m}m`
    : h > 0 ? `${h}t ${m}m ${String(sec).padStart(2, "0")}s`
    : `${m}m ${String(sec).padStart(2, "0")}s`;
  const soon = diff < 60 * 60 * 1000;
  return (
    <Badge variant={soon ? "default" : "outline"} className={`gap-1 ${soon ? "bg-primary text-primary-foreground" : ""}`}>
      <Timer className="h-3 w-3" /> {label}
    </Badge>
  );
}

function NextRaceCountdownCard({ leagueId, division }: { leagueId: string; division: any }) {
  const raceDate = division?.race_date as string | undefined;
  const target = raceDate ? new Date(raceDate).getTime() : NaN;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  if (!raceDate || Number.isNaN(target)) return null;
  const diffMs = target - now;
  if (diffMs <= 0) return null;
  const totalSec = Math.floor(diffMs / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const eventDate = new Date(raceDate);
  const dateStr = eventDate.toLocaleDateString("da-DK", { weekday: "short", day: "2-digit", month: "short" });
  const timeStr = eventDate.toLocaleTimeString("da-DK", { hour: "2-digit", minute: "2-digit" });

  const Unit = ({ v, label }: { v: number; label: string }) => (
    <div className="flex flex-col items-center">
      <span className="font-mono text-lg font-bold tabular-nums leading-none text-primary sm:text-xl">
        {String(v).padStart(2, "0")}
      </span>
      <span className="mt-1 text-[9px] uppercase tracking-[0.15em] text-muted-foreground">{label}</span>
    </div>
  );

  return (
    <Link
      to="/ligaer/$leagueId/kalender"
      params={{ leagueId }}
      className="group relative block overflow-hidden rounded-xl border border-primary/30 bg-card p-3 transition hover:border-primary"
    >
      <div
        className="absolute inset-y-0 left-0 w-1.5 opacity-90"
        style={{
          backgroundImage:
            "repeating-linear-gradient(0deg, hsl(var(--foreground)) 0 6px, transparent 6px 12px), repeating-linear-gradient(90deg, hsl(var(--foreground)) 0 6px, transparent 6px 12px)",
          backgroundSize: "6px 12px, 12px 6px",
        }}
        aria-hidden
      />
      <div
        className="pointer-events-none absolute -right-10 -top-10 h-32 w-32 rounded-full bg-primary/20 blur-3xl transition group-hover:bg-primary/30"
        aria-hidden
      />
      <div className="relative pl-3">
        <div className="flex items-center justify-between gap-2">
          <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.22em] text-primary">
            <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-primary shadow-[0_0_8px_hsl(var(--primary))]" />
            Næste afdeling
          </p>
          <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
            {dateStr} · {timeStr}
          </p>
        </div>
        <h2 className="mt-1.5 text-base font-black tracking-tight sm:text-lg">{division.name}</h2>
        <div className="mt-3 flex items-center justify-between gap-3 rounded-lg border border-primary/20 bg-background/40 px-3 py-2">
          <div className="flex items-center gap-2.5 sm:gap-4">
            <Unit v={days} label="dg" />
            <span className="font-mono text-lg font-bold text-primary/40">:</span>
            <Unit v={hours} label="tm" />
            <span className="font-mono text-lg font-bold text-primary/40">:</span>
            <Unit v={mins} label="min" />
            <span className="font-mono text-lg font-bold text-primary/40">:</span>
            <Unit v={secs} label="sek" />
          </div>
          <span className="hidden items-center gap-1 text-xs font-semibold text-primary transition group-hover:translate-x-0.5 sm:inline-flex">
            Se kalender <ArrowUpRight className="h-3.5 w-3.5" />
          </span>
        </div>
      </div>
    </Link>
  );
}

export type LeaguePublicView = "overview" | "entryliste" | "teams" | "kalender" | "praemier" | "stillinger";

export function LeagueDetail({ view = "overview" }: { view?: LeaguePublicView }) {
  const { leagueId } = useParams({ strict: false }) as { leagueId: string };
  const { user, isAdmin, isSteward } = useAuth();
  const isGuest = !user;


  const { data: league } = useQuery({
    queryKey: ["league", leagueId],
    staleTime: 0,
    refetchOnMount: "always",
    queryFn: async () => {
      const { data, error } = await supabase
        .from("leagues")
        .select("id,name,description,banner_url,car_class,driver_category,class_configs,is_offseason,event_settings,signup_opens_at,approved_only,briefing_required,separate_division_standings,published,protest_tickets_per_season,teams_allowed,membership_required,server_setup,category_lock_at")
        .eq("id", leagueId)
        .single();
      if (error) throw error;
      return data;
    },
  });

  const { data: divisions } = useQuery({
    queryKey: ["divisions", leagueId],
    staleTime: 0,
    refetchOnMount: "always",
    queryFn: async () => {
      await supabase.rpc("resolve_division_tracks" as any, { _league_id: leagueId } as any);
      const { data, error } = await supabase
        .from("divisions")
        .select("*, entries(count)")
        .eq("league_id", leagueId)
        .order("sort_order", { ascending: true, nullsFirst: false }).order("race_date", { ascending: true, nullsFirst: false });
      if (error) throw error;
      return data;
    },
  });

  const { data: leagueSignupCount } = useQuery({
    queryKey: ["league-signup-count", leagueId],
    queryFn: async () => {
      const { count, error } = await supabase
        .from("entries")
        .select("id", { count: "exact", head: true })
        .is("withdrawn_at", null)
        .eq("league_id", leagueId)
        .eq("waitlist", false);
      if (error) throw error;
      return count ?? 0;
    },
  });

  const { data: myProfile } = useQuery({
    queryKey: ["my-profile-approved", user?.id ?? "anon"],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await supabase.from("profiles").select("approved").eq("id", user!.id).maybeSingle();
      if (error) throw error;
      return data as { approved: boolean | null } | null;
    },
  });
  const isApproved = !!myProfile?.approved;

  const { data: mySignup } = useQuery({
    queryKey: ["my-league-signup", leagueId, user?.id ?? "anon"],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("entries")
        .select("id,car_class,driver_category")
        .is("withdrawn_at", null)
        .eq("league_id", leagueId)
        .eq("user_id", user!.id)
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  const isSignedUp = !!mySignup;
  const serverSetup = parseServerSetup((league as any)?.server_setup);
  const myServer: ServerKey | null = mySignup && (mySignup as any).car_class ? serverForClass(serverSetup, (mySignup as any).car_class, (mySignup as any).driver_category) : null;
  const dateForMe = (d: any): string | null => (myServer ? raceDateFor(d, myServer) : [d.race_date,d.am_race_date].filter((date): date is string => !!date && Date.parse(date) > Date.now()).sort()[0] ?? lastStart(d));
  // Practice sessions er nu synlige for alle.
  const canSeeLobby = !!user && (isAdmin || isSteward || (isApproved && isSignedUp));

  const divisionIds = useMemo(() => (divisions ?? []).map((d: any) => d.id), [divisions]);
  const { data: lobbies } = useQuery({
    queryKey: ["divisions-lobbies", leagueId, divisionIds.join(",")],
    enabled: canSeeLobby && divisionIds.length > 0,
    queryFn: async () => {
      const m: Record<string, { lobby_code: string | null; lobby_password: string | null; server_name: string | null; am_lobby_code: string | null; am_lobby_password: string | null; am_server_name: string | null }> = {};
      const results = await Promise.all(
        divisionIds.map(async (id: string) => {
          const { data, error } = await supabase.rpc("get_division_lobby", { _division_id: id });
          if (error) return null;
          const row = Array.isArray(data) ? data[0] ?? null : null;
          return row ? { id, row } : null;
        }),
      );
      for (const r of results) { if (r) m[r.id] = r.row as any; }
      return m;
    },
  });

  const configs: ClassConfig[] = Array.isArray((league as any)?.class_configs) ? (league as any).class_configs : [];

  const bannerUrlRaw: string | null = ((league as any)?.banner_url ?? null) as string | null;
  const { data: bannerSignedUrl } = useQuery({
    queryKey: ["league-banner-signed", bannerUrlRaw ?? "none"],
    enabled: !!bannerUrlRaw && !/^https?:\/\//.test(bannerUrlRaw),
    queryFn: async () => {
      const { data, error } = await supabase.storage
        .from("league-banners")
        .createSignedUrl(bannerUrlRaw!, 60 * 60 * 24 * 7);
      if (error) throw error;
      return data?.signedUrl ?? null;
    },
  });
  const bannerUrl = bannerUrlRaw
    ? /^https?:\/\//.test(bannerUrlRaw)
      ? bannerUrlRaw
      : bannerSignedUrl ?? null
    : null;

  const trackFiles = useMemo(() => {
    return divisionTrackFiles((divisions ?? []) as any[]);
  }, [divisions]);

  const { data: imageMap } = useQuery({
    queryKey: ["track-image-urls", trackFiles.sort().join(",")],
    enabled: trackFiles.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase.storage.from("track-images").createSignedUrls(trackFiles, 60 * 60 * 24 * 7);
      if (error) throw error;
      const m: Record<string, string> = {};
      data?.forEach((d) => { if (d.path && d.signedUrl) m[d.path] = d.signedUrl; });
      return m;
    },
  });

  const nextDivision = useMemo(() => {
    const now = Date.now();
    return (divisions ?? [])
      .filter((d: any) => { const t = myServer ? raceDateFor(d, myServer) : lastStart(d); return t && new Date(t).getTime() > now; })
      .sort((a: any, b: any) => Date.parse((myServer ? raceDateFor(a,myServer) : lastStart(a)) ?? "") - Date.parse((myServer ? raceDateFor(b,myServer) : lastStart(b)) ?? ""))[0] as any | undefined;
  }, [divisions, myServer]);
  const anySplit = (divisions ?? []).some((d: any) => hasSplitDates(d));

  const isOff = !!(league as any)?.is_offseason;

  const hasPrizes = prizeCount(((league as any)?.event_settings ?? {}) as EventSettings) > 0;

  return (
    <div className="space-y-8">
      <Link
        to="/"
        className="inline-flex items-center gap-1 text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground transition hover:text-foreground"
      >
        <ArrowLeft className="h-3 w-3" /> Tilbage til forsiden
      </Link>

      {view === "overview" ? <header className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
        <div className="relative aspect-[16/9] w-full overflow-hidden bg-muted">
          {bannerUrl ? (
            <img src={bannerUrl} alt={league?.name ?? ""} className="h-full w-full object-cover" loading="eager" />
          ) : (
            <div className="h-full w-full bg-gradient-to-br from-primary/30 via-primary/10 to-transparent" />
          )}
        </div>
        <div className="space-y-1 border-b border-border px-4 py-4 sm:px-6 sm:py-5">
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-primary">
            {isOff ? "Off-Season event" : "Liga"}
          </p>
          <h1 className="text-2xl font-bold tracking-tight sm:text-4xl">{league?.name}</h1>
        </div>

        {/* Meta strip: next race + signup count, clean and readable */}
        {((nextDivision && dateForMe(nextDivision)) || typeof leagueSignupCount === "number") && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border bg-muted/30 px-4 py-2.5 text-xs sm:px-6">
            {nextDivision && dateForMe(nextDivision) && (
              <span className="inline-flex flex-wrap items-center gap-1.5 font-medium">
                <Calendar className="h-3.5 w-3.5 text-primary" />
                Næste{myServer && anySplit ? ` (${serverName(serverSetup, myServer)})` : ""}: {format(new Date(dateForMe(nextDivision) ?? nextDivision.race_date), "dd MMM HH:mm")}
              </span>
            )}
            {typeof leagueSignupCount === "number" && (
              <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                <Users className="h-3.5 w-3.5" />
                {leagueSignupCount} tilmeldte
              </span>
            )}
          </div>
        )}

        {league && configs.length > 0 && <SeatsSummary leagueId={leagueId} configs={configs} />}



        <div className="space-y-3 p-4 sm:p-6">
          {league?.description && (
            <p className="whitespace-pre-wrap text-sm text-muted-foreground">{league.description}</p>
          )}

          <SignupOpensBanner opensAt={(league as any)?.signup_opens_at ?? null} />

          <div className="flex flex-col gap-3 border-t border-border pt-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <div className="min-w-0 space-y-1.5">
              {league && (
                <SignupDialog
                  leagueId={leagueId}
                  configs={configs}
                  signupOpensAt={(league as any)?.signup_opens_at ?? null}
                  approvedOnly={!!(league as any)?.approved_only}
                  membershipRequired={!!league.membership_required}
                />
              )}
              {(() => {
                const notice = formatCategoryLockNotice(league?.category_lock_at);
                return notice ? (
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Lock className="h-3.5 w-3.5 shrink-0" />
                    <span>{notice}</span>
                  </p>
                ) : null;
              })()}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <RulesButton leagueId={leagueId} />
              {league && <EditEntryDialog leagueId={leagueId} />}
              {league && <LeaveLeagueButton leagueId={leagueId} />}
            </div>
          </div>
        </div>
      </header> : (
        <LeagueSubpageHeader leagueId={leagueId} leagueName={league?.name ?? "Liga"} view={view} />
      )}

      {view === "overview" && (
        <>
          {nextDivision && <NextRaceCountdownCard leagueId={leagueId} division={nextDivision} />}
          {user && isSignedUp && <MyChampionshipPosition leagueId={leagueId} userId={user.id} />}
          <LeagueShortcuts leagueId={leagueId} teamsAllowed={!!(league as any)?.teams_allowed} showPrizes={hasPrizes} showStandings={!(league as any)?.separate_division_standings} />
        </>
      )}

      {view === "entryliste" && league && <SignupsList leagueId={leagueId} configs={configs} setup={serverSetup} />}

      {view === "teams" && (league as any)?.teams_allowed && !isGuest && <LeagueTeamSignupEntry leagueId={leagueId} />}
      {view === "teams" && (league as any)?.teams_allowed && <LeagueTeamsList leagueId={leagueId} />}

      {view === "kalender" && <DriverAidsView settings={((league as any)?.event_settings ?? {}) as EventSettings} />}

      {view === "praemier" && <PrizePoolsView settings={((league as any)?.event_settings ?? {}) as EventSettings} />}

      {view === "kalender" && <section id="kalender" className="space-y-4">
        <div className="flex items-center gap-2 text-primary">
          <Calendar className="h-4 w-4" />
          <h2 className="text-xs font-semibold uppercase tracking-[0.18em]">Afdelinger</h2>
        </div>
        {divisions?.length === 0 && (
          <p className="text-sm text-muted-foreground">Ingen afdelinger oprettet endnu.</p>
        )}
        {(anySplit || serverSetup.server2_classes.length > 0) && (
          <div className="grid gap-2 sm:grid-cols-2">
            {(["server1", "server2"] as const).map((k) => {
              const classes = ((Array.isArray((league as any)?.class_configs) ? (league as any).class_configs : []) as ClassConfig[]).filter((c) => serverForClass(serverSetup, c.car_class, c.driver_category) === k).map(classDisplayName);
              const mine = myServer === k;
              return (
                <div key={k} className={`rounded-lg border p-3 ${mine ? "border-primary bg-primary/10" : "border-border"}`}>
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold">{serverName(serverSetup, k)}</p>
                    {mine && <Badge className="shrink-0">Din server</Badge>}
                  </div>
                  <p className="text-xs text-muted-foreground">{classes.length ? classes.join(" · ") : "Ingen klasser"}</p>
                </div>
              );
            })}
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          {divisions?.map((d: any) => {
            const slots: WeatherKey[] = Array.isArray(d.settings?.weather) ? d.settings.weather : [];
            const completed = !!d.settings?.completed;
            const myDate = dateForMe(d);
            const startedAt = myDate ? new Date(myDate).getTime() : 0;
            const isActive = !completed && startedAt > 0 && Date.now() >= startedAt && Date.now() - startedAt < 4 * 60 * 60 * 1000;
            const lobby = lobbies?.[d.id];
            const hasLobby = !!(lobby?.server_name || lobby?.lobby_code || lobby?.lobby_password || lobby?.am_server_name || lobby?.am_lobby_code || lobby?.am_lobby_password);
            const isNext = nextDivision?.id === d.id;
            const cardInner = (
              <Card className={`flex h-full flex-col overflow-hidden transition hover:shadow-[0_8px_30px_-12px_hsl(var(--primary)/0.35)] ${isActive ? "border-2 border-green-500 shadow-[0_0_0_1px_rgb(34_197_94_/_0.6),0_0_24px_-4px_rgb(34_197_94_/_0.5)] hover:border-green-400" : isNext ? "border-2 border-primary shadow-md" : "border-border hover:border-primary"}`}>
                <div className="relative aspect-[16/9] w-full overflow-hidden bg-muted">
                  <DivisionTrackImage division={d} imageMap={imageMap} alt={d.track ?? d.name} />
                  <div className="absolute inset-0 bg-gradient-to-t from-card/90 via-card/20 to-transparent" />
                  <div className="absolute right-3 top-3 flex h-7 w-7 items-center justify-center rounded-full bg-background/70 text-foreground backdrop-blur transition group-hover:bg-primary group-hover:text-primary-foreground">
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </div>
                  {completed && (
                    <Badge variant="secondary" className="absolute left-3 top-3 text-[10px]">Afsluttet</Badge>
                  )}
                  {isNext && !isActive && (
                    <Badge className="absolute left-3 top-3 text-[10px]">Næste afdeling</Badge>
                  )}
                  {isActive && (
                    <Badge className="absolute left-3 top-3 gap-1 bg-green-500 text-white text-[10px] hover:bg-green-500">
                      <span className="inline-block h-1.5 w-1.5 rounded-full bg-white animate-pulse" /> LIVE
                    </Badge>
                  )}
                </div>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">{d.name}</CardTitle>
                  {trackLabel(d) && (
                    <CardDescription className="flex items-center gap-1">
                      <MapPin className="h-3 w-3" />{trackLabel(d)}
                    </CardDescription>
                  )}
                </CardHeader>
                <CardContent className="mt-auto space-y-2 pt-0">
                  <TrackPollBox division={d} imageMap={imageMap} />
                  <div className="flex flex-wrap gap-2">
                    {d.race_date && !hasSplitDates(d) && (
                      <Badge variant="outline" className="gap-1">
                        <Calendar className="h-3 w-3" /> {format(new Date(d.race_date), "dd MMM yyyy HH:mm")}
                      </Badge>
                    )}
                    {hasSplitDates(d) && (["server1", "server2"] as const).map((k) => {
                      const sd = raceDateFor(d, k);
                      if (!sd) return null;
                      const mine = myServer === k;
                      return (
                        <Badge key={k} variant={mine ? "default" : "outline"} className="gap-1">
                          <Calendar className="h-3 w-3" /> {serverName(serverSetup, k)}: {format(new Date(sd), "dd MMM HH:mm")}{mine ? " · dit løb" : ""}
                        </Badge>
                      );
                    })}
                    {(d.settings as any)?.event_settings?.race_minutes != null && (
                      <Badge variant="outline" className="gap-1">
                        <Timer className="h-3 w-3" /> {(d.settings as any).event_settings.race_minutes} min
                      </Badge>
                    )}
                    {myDate && !completed && (!hasSplitDates(d) || myServer) && <RaceCountdown raceDate={myDate} />}
                    <Badge variant="outline">{leagueSignupCount ?? d.entries?.[0]?.count ?? 0} tilmeldt</Badge>
                  </div>
                  {(d.settings as any)?.weather_mode === "on_day" && (
                    <div className="flex items-center gap-1 text-xs text-muted-foreground">
                      <span>Vejr:</span>
                      <LiveWeatherReading />
                    </div>
                  )}
                  {(d.settings as any)?.weather_mode !== "on_day" && slots.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {slots.map((key, i) => {
                        const w = WEATHER_BY_KEY[key];
                        if (!w) return null;
                        const Icon = w.icon;
                        return <Icon key={i} className="h-4 w-4 text-muted-foreground" aria-label={w.label} />;
                      })}
                    </div>
                  )}
                  {hasLobby && !completed && canSeeLobby && (
                    <div className="mt-1 space-y-1.5 rounded border border-primary/40 bg-primary/5 p-2 text-xs">
                      <div className="flex items-center gap-1.5 font-semibold uppercase tracking-wider text-primary">
                        <KeyRound className="h-3 w-3" /> Server info
                      </div>
                      {(lobby?.server_name || lobby?.lobby_code || lobby?.lobby_password) && (
                        <div className="space-y-0.5">
                          <Badge className="mb-0.5 text-[10px]">{serverName(serverSetup, "server1")}</Badge>
                          {lobby?.server_name && (
                            <div className="flex justify-between gap-2">
                              <span className="text-muted-foreground">Server navn</span>
                              <span className="font-mono font-medium truncate">{lobby.server_name}</span>
                            </div>
                          )}
                          {lobby?.lobby_code && (
                            <div className="flex justify-between gap-2">
                              <span className="text-muted-foreground">Lobby code</span>
                              <span className="font-mono font-medium truncate">{lobby.lobby_code}</span>
                            </div>
                          )}
                          {lobby?.lobby_password && (
                            <div className="flex justify-between gap-2">
                              <span className="text-muted-foreground">Password</span>
                              <span className="font-mono font-medium truncate">{lobby.lobby_password}</span>
                            </div>
                          )}
                        </div>
                      )}
                      {(lobby?.am_server_name || lobby?.am_lobby_code || lobby?.am_lobby_password) && (
                        <div className="space-y-0.5">
                          <Badge variant="secondary" className="mb-0.5 text-[10px]">{serverName(serverSetup, "server2")}</Badge>
                          {lobby?.am_server_name && (
                            <div className="flex justify-between gap-2">
                              <span className="text-muted-foreground">Server navn</span>
                              <span className="font-mono font-medium truncate">{lobby.am_server_name}</span>
                            </div>
                          )}
                          {lobby?.am_lobby_code && (
                            <div className="flex justify-between gap-2">
                              <span className="text-muted-foreground">Lobby code</span>
                              <span className="font-mono font-medium truncate">{lobby.am_lobby_code}</span>
                            </div>
                          )}
                          {lobby?.am_lobby_password && (
                            <div className="flex justify-between gap-2">
                              <span className="text-muted-foreground">Password</span>
                              <span className="font-mono font-medium truncate">{lobby.am_lobby_password}</span>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
              <PracticeSessionsList divisionId={d.id} />
            </CardContent>
          </Card>
        );
        return (
          <Link
            key={d.id}
            to="/ligaer/$leagueId/afdeling/$divisionId"
            params={{ leagueId, divisionId: d.id }}
            className="group block h-full"
          >
            {cardInner}
          </Link>
        );
          })}
        </div>
      </section>}

      {view === "stillinger" && (
        <>
          <Standings leagueId={leagueId} configs={configs} separateDivisionStandings={!!(league as any)?.separate_division_standings} />
        </>
      )}

    </div>
  );
}

function useLeagueSignups(leagueId: string) {
  return useQuery({
    queryKey: ["league-signups", leagueId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("entries")
        .select("id,user_id,driver_name,car_class,driver_category,car_number,waitlist,created_at,team_id,car_model")
        .is("withdrawn_at", null)
        .eq("league_id", leagueId)
        .is("division_id", null)
        .order("created_at", { ascending: true });
      if (error) throw error;
      return data ?? [];
    },
  });
}

function useTeamLookup(teamIds: string[]) {
  const key = Array.from(new Set(teamIds)).sort().join(",");
  return useQuery({
    queryKey: ["teams-by-id", key],
    enabled: teamIds.length > 0,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("teams")
        .select("id,name")
        .in("id", Array.from(new Set(teamIds)));
      if (error) throw error;
      const map: Record<string, string> = {};
      for (const t of (data ?? []) as { id: string; name: string }[]) map[t.id] = t.name;
      return map;
    },
  });
}

function useMyTeams(userId: string | null | undefined) {
  return useQuery({
    queryKey: ["my-teams", userId],
    enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("team_members")
        .select("team_id, teams(id,name)")
        .eq("user_id", userId);
      if (error) throw error;
      return ((data ?? []) as any[]).map((r) => r.teams).filter(Boolean) as { id: string; name: string }[];
    },
  });
}

function SeatsSummary({ leagueId, configs }: { leagueId: string; configs: ClassConfig[] }) {
  const { data } = useLeagueSignups(leagueId);
  const buckets = useMemo(() => capacityBuckets(configs), [configs]);
  if (buckets.length === 0) return null;

  return (
    <div className="flex flex-wrap gap-1.5 px-4 pt-2 sm:px-6">
      {buckets.map((b) => {
        const taken = (data ?? []).filter(
          (e) =>
            e.car_class === b.carClass &&
            (b.category == null || e.driver_category === b.category) &&
            !e.waitlist,
        ).length;
        const col = classColor(b.carClass);
        const cfg = configs.find((c) => c.car_class === b.carClass && c.driver_category === (b.category ?? ""));
        const label = cfg ? classDisplayName(cfg) : `${b.carClass}${b.category ? ` ${b.category}` : ""}`;
        const left = b.cap == null ? null : Math.max(0, b.cap - taken);
        return (
          <Badge
            key={`${b.carClass}-${b.category ?? "all"}`}
            variant="outline"
            className={`gap-1.5 ${col.badge}`}
          >
            <span className={`h-2 w-2 rounded-full ${col.dot}`} />
            {label}:{" "}
            {left == null ? "ubegrænset antal pladser" : `${left} af ${b.cap} pladser tilbage`}
          </Badge>
        );
      })}
    </div>
  );
}




function SignupsList({ leagueId, configs, setup }: { leagueId: string; configs: ClassConfig[]; setup: ServerSetup }) {
  const { data } = useLeagueSignups(leagueId);
  const { user: ratingsUser } = useAuth();

  const userIds = useMemo(() => Array.from(new Set((data ?? []).map((e) => e.user_id))), [data]);
  const teamIds = useMemo(() => (data ?? []).map((e: any) => e.team_id).filter(Boolean) as string[], [data]);
  const { data: teamMap } = useTeamLookup(teamIds);
  const { data: approvedMap } = useQuery({
    queryKey: ["signup-approvals", leagueId, userIds.sort().join(",")],
    enabled: userIds.length > 0,
    queryFn: async () => {
      const { data: profs, error } = await supabase
        .from("profiles")
        .select("id,approved")
        .in("id", userIds);
      if (error) throw error;
      return new Set((profs ?? []).filter((p) => p.approved).map((p) => p.id));
    },
  });
  const { data: ratingMap } = useQuery({
    queryKey: ["entry-ratings", userIds.sort().join(",")],
    // Ratings kræver login — gæster får ellers "permission denied".
    enabled: userIds.length > 0 && !!ratingsUser,
    queryFn: async () => {
      const { data: rs, error } = await (supabase as any)
        .from("user_ratings")
        .select("user_id,score,percentile")
        .in("user_id", userIds);
      if (error) throw error;
      const m: Record<string, { score: number; percentile: number | null }> = {};
      for (const r of (rs ?? []) as any[]) m[r.user_id] = {
        score: Number(r.score),
        percentile: r.percentile != null ? Number(r.percentile) : null,
      };
      return m;
    },
  });

  if (!data || data.length === 0) return null;

  const keys = sortClassCategoryKeys(configs.length
    ? configs.map((c) => `${c.car_class} · ${c.driver_category}`)
    : Array.from(new Set(data.map((e) => `${e.car_class} · ${e.driver_category}`))));

  const grouped: Record<string, typeof data> = {};
  for (const k of keys) grouped[k] = [];
  for (const e of data) {
    const k = `${e.car_class} · ${e.driver_category}`;
    (grouped[k] ??= [] as any).push(e);
  }

  return (
    <section id="entryliste" className="space-y-4">
      <div className="flex items-center gap-2 text-primary">
        <Users className="h-4 w-4" />
        <h2 className="text-xs font-semibold uppercase tracking-[0.18em]">Entryliste</h2>
      </div>
      <div className="space-y-3">
        {Object.entries(grouped).map(([k, list]) => {
          if (!list || list.length === 0) return null;
          const [cls, cat] = k.split(" · ");
          const cfg = configs.find((c) => c.car_class === cls && c.driver_category === cat);
          // Pladser gælder pr. kategori når klassen er delt i Pro/Am
          const split = isSplitClass(configs, cls);
          const cap = seatCap(configs, cls, cat);
          const classGrid = data.filter(
            (e) => e.car_class === cls && (!split || e.driver_category === cat) && !e.waitlist,
          ).length;
          return (
            <EntryClassCard
              key={k}
              cls={cls}
              cat={cat}
              cfg={cfg}
              serverLabel={serverName(setup, serverForClass(setup, cls, cat))}
              classCapacity={cap}
              classGridCount={classGrid}
              list={list}
              teamMap={teamMap}
              ratingMap={ratingMap}
              approvedMap={approvedMap}
            />
          );
        })}

      </div>
    </section>
  );
}

function EntryClassCard({ cls, cat, cfg, serverLabel, classCapacity, classGridCount, list, teamMap, ratingMap, approvedMap }: {
  cls: string;
  cat: string;
  cfg: ClassConfig | undefined;
  serverLabel: string;
  classCapacity?: number | null;
  classGridCount?: number;
  list: Array<{ id: string; user_id: string; driver_name: string; car_class: string; driver_category: string; car_number: number | null; waitlist: boolean; created_at: string; team_id?: string | null; car_model?: string | null }>;
  teamMap?: Record<string, string>;
  ratingMap?: Record<string, { score: number; percentile: number | null }>;
  approvedMap?: Set<string>;
}) {
  const [expanded, setExpanded] = useState(false);
  const grid = list.filter((e) => !e.waitlist).sort((a, b) => (a.car_number ?? 0) - (b.car_number ?? 0));
  const wait = list.filter((e) => e.waitlist).sort((a, b) => +new Date(a.created_at) - +new Date(b.created_at));
  const col = classColor(cls);
  const hasCustomName = !!cfg?.display_name?.trim();
  const LIMIT = 5;
  const visibleGrid = expanded ? grid : grid.slice(0, LIMIT);
  const hiddenCount = grid.length - visibleGrid.length;

  return (
    <Card className={`border-l-4 ${col.border}`}>
      <CardHeader className="pb-2 flex flex-row items-center justify-between gap-2">
        <CardTitle className="text-sm flex items-center gap-2">
          <span className={`h-2.5 w-2.5 rounded-full ${col.dot}`} />
          <span className={col.text}>{cfg ? classDisplayName(cfg) : cls}</span>
          <Badge variant="secondary" className="text-[10px]">{serverLabel}</Badge>
          {!hasCustomName && <Badge variant="outline" className="text-[10px]">{cat}</Badge>}
        </CardTitle>
        <span className="text-xs text-muted-foreground">
          {grid.length} på grid{classCapacity ? ` · ${classGridCount ?? grid.length}/${classCapacity} pladser` : ""}{wait.length > 0 ? ` · ${wait.length} på venteliste` : ""}
        </span>
      </CardHeader>
      <CardContent className="pt-0 space-y-3">
        <ul className="divide-y divide-border">
          {visibleGrid.map((e) => (
            <DonorFrame as="li" userId={e.user_id} key={e.id} bare className="flex items-center gap-3 py-2 text-sm">
              <span className="inline-flex h-7 w-14 shrink-0 items-center justify-center rounded bg-muted px-1 font-mono text-xs font-semibold tabular-nums">
                #{e.car_number}
              </span>
              <div className="flex-1 min-w-0">
                <div className="truncate"><UserAvatar userId={e.user_id} name={e.driver_name} size="sm" /></div>
                {e.team_id && teamMap?.[e.team_id] && (
                  <div className="mt-0.5 sm:hidden">
                    <Badge variant="outline" className="text-[10px]" title="Team">
                      {teamMap[e.team_id]}
                    </Badge>
                  </div>
                )}
                {e.car_model && (
                  <div className="mt-0.5 inline-flex items-center rounded bg-primary/15 px-1.5 py-0.5 text-[11px] font-semibold text-primary ring-1 ring-primary/40 max-w-full truncate">
                    {e.car_model}
                  </div>
                )}
              </div>
              <span className="ml-auto flex shrink-0 items-center gap-1.5">
                {e.team_id && teamMap?.[e.team_id] && (
                  <Badge variant="outline" className="hidden sm:inline-flex whitespace-nowrap text-[10px]" title="Team">
                    {teamMap[e.team_id]}
                  </Badge>
                )}
                {approvedMap?.has(e.user_id) && (
                  <Badge variant="outline" className="gap-1 whitespace-nowrap text-[10px] border-emerald-500/40 text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="h-3 w-3" />Godkendt
                  </Badge>
                )}
              </span>
            </DonorFrame>
          ))}
        </ul>
        {grid.length > LIMIT && (
          <Button
            variant="ghost"
            size="sm"
            className="w-full text-xs"
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? "Skjul" : `Se hele entryliste (${hiddenCount} mere)`}
          </Button>
        )}
        {wait.length > 0 && (
          <div className="rounded-md border border-dashed border-border p-2">
            <p className="mb-1 text-xs font-semibold text-muted-foreground">Venteliste</p>
            <ul className="divide-y divide-border">
              {wait.map((e, idx) => (
                <DonorFrame as="li" userId={e.user_id} key={e.id} bare className="flex items-center gap-3 py-2 text-sm">
                  <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded bg-muted text-[10px] font-semibold tabular-nums text-muted-foreground">
                    {idx + 1}
                  </span>
                  <span className="w-12 shrink-0 text-right font-mono text-xs tabular-nums text-muted-foreground">#{e.car_number}</span>
                  <span className="min-w-0 flex-1 truncate"><UserAvatar userId={e.user_id} name={e.driver_name} size="xs" /></span>
                  <span className="ml-auto flex shrink-0 items-center gap-1.5">
                    {approvedMap?.has(e.user_id) && (
                      <Badge variant="outline" className="gap-1 whitespace-nowrap text-[10px] border-emerald-500/40 text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="h-3 w-3" />Godkendt
                      </Badge>
                    )}
                  </span>
                </DonorFrame>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}



function Standings({ leagueId, configs, separateDivisionStandings }: { leagueId: string; configs: ClassConfig[]; separateDivisionStandings: boolean }) {
  const { data: league } = useQuery({
    queryKey: ["league-standings", leagueId],
    queryFn: async () => {
      const { data, error } = await supabase.from("leagues").select("points_system,server_setup").eq("id", leagueId).maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const { data: divisions } = useQuery({
    queryKey: ["league-results", leagueId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("divisions")
        .select("id,name,settings,race_date,am_race_date")
        .eq("league_id", leagueId)
        .order("sort_order", { ascending: true, nullsFirst: false }).order("race_date", { ascending: true, nullsFirst: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const { data: leagueEntries } = useQuery({
    queryKey: ["league-entries-with-teams", leagueId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("entries")
        .select("user_id,car_class,driver_category,car_number,team_id,created_at,waitlist,withdrawn_at,division_id")
        .eq("league_id", leagueId);
      if (error) throw error;
      return (data ?? []) as { user_id: string; car_class: string; driver_category: string; car_number: number | null; team_id: string | null; created_at: string; waitlist: boolean | null; withdrawn_at: string | null; division_id: string | null }[];
    },
  });
  const entryTeamMap = useMemo(() => {
    const m: Record<string, string | null> = {};
    for (const e of leagueEntries ?? []) {
      m[`${e.user_id}|${e.car_class}`] = e.team_id;
    }
    return m;
  }, [leagueEntries]);
  const entryUserMap = useMemo(() => {
    const m: Record<string, string> = {};
    for (const e of leagueEntries ?? []) {
      m[`${e.user_id}|${e.car_class}`] = e.user_id;
    }
    return m;
  }, [leagueEntries]);
  const withdrawnSet = useMemo(() => {
    const active = new Set<string>();
    const withdrawn = new Set<string>();
    for (const e of leagueEntries ?? []) {
      const key = `${e.user_id}|${e.car_class}`;
      if (e.withdrawn_at) withdrawn.add(key);
      else active.add(key);
    }
    // En kører der har meldt sig ind igen, skal ikke gråtones.
    for (const key of active) withdrawn.delete(key);
    return withdrawn;
  }, [leagueEntries]);
  const teamIds = useMemo(() => Object.values(entryTeamMap).filter(Boolean) as string[], [entryTeamMap]);
  const { data: teamMap } = useTeamLookup(teamIds);

  const allCompleted = (divisions ?? []).filter((d: any) => d.settings?.completed && isResultsPublished(d.settings) && Array.isArray(d.settings?.results));
  const completed: any[] = allCompleted;

  if (separateDivisionStandings) {
    return (
      <Card>
        <CardContent className="py-6 text-center text-sm text-muted-foreground">
          I denne liga er hver afdeling sin egen serie, så der er ingen samlet stilling.
        </CardContent>
      </Card>
    );
  }

  if (allCompleted.length === 0) {
    return (
      <section id="stillinger" className="space-y-4">
        <div className="flex items-center gap-2 text-primary">
          <Trophy className="h-4 w-4" />
          <h2 className="text-xs font-semibold uppercase tracking-[0.18em]">Stillinger</h2>
        </div>
        <Card>
          <CardContent className="py-6 text-center text-sm text-muted-foreground">
            Stillinger vises når der er afholdt løb.
          </CardContent>
        </Card>
      </section>
    );
  }

  const dropRounds = Math.max(0, Number((league?.points_system as any)?.drop_rounds ?? 0)) || 0;
  const canDrop = dropRounds > 0 && completed.length > dropRounds;
  const allRows = aggregateStandings(completed, leagueEntries ?? [], dropRounds);
  // Kørere med resultater men uden nogen tilmelding (slettet før soft-withdraw) vises også som udmeldte.
  if (leagueEntries) {
    const known = new Set(leagueEntries.map((e) => `${e.user_id}|${e.car_class}`));
    for (const r of allRows) {
      if (!r.user_id) continue;
      const key = `${r.user_id}|${r.car_class}`;
      if (!known.has(key)) withdrawnSet.add(key);
    }
  }
  const groupKeys = sortClassCategoryKeys(configs.length
    ? configs.map((c) => `${c.car_class} · ${c.driver_category}`)
    : Array.from(new Set(allRows.map((r) => `${r.car_class} · ${r.driver_category}`))));

  return (
    <section id="stillinger" className="space-y-4">
      <div className="flex items-center gap-2 text-primary">
        <Trophy className="h-4 w-4" />
        <h2 className="text-xs font-semibold uppercase tracking-[0.18em]">Stillinger</h2>
      </div>
      <StatusLegend />
      {canDrop && (
        <p className="text-xs text-muted-foreground">
          Hver kørers og hvert teams {dropRounds === 1 ? "værste afdeling" : `${dropRounds} værste afdelinger`} streges (drop-runde) og tæller ikke i totalen.
        </p>
      )}
      {allRows.some((r) => withdrawnSet.has(`${r.user_id ?? ""}|${r.car_class}`)) && (
        <p className="text-xs text-muted-foreground">Gråtonede kørere er meldt ud af ligaen.</p>
      )}
      <div className="space-y-4">
      {groupKeys.map((k) => {
        const [cls, cat] = k.split(" · ");
        const cfg = configs.find((c) => c.car_class === cls && c.driver_category === cat);
        const rows = allRows
          .filter((r) => r.car_class === cls && r.driver_category === cat)
          .sort((a, b) => {
            if (b.total !== a.total) return b.total - a.total;
            // Ved samme point: DNF over DNS (færre DNS-rækker først).
            if (a.dnsCount !== b.dnsCount) return a.dnsCount - b.dnsCount;
            // Derefter flest gennemførte løb (færrest DNF/NT/DSQ) først.
            const aNonFinish = a.dnfCount + Object.values(a.rounds).filter((c) => c.status === "nt" || c.status === "dsq").length;
            const bNonFinish = b.dnfCount + Object.values(b.rounds).filter((c) => c.status === "nt" || c.status === "dsq").length;
            return aNonFinish - bNonFinish;
          });
        if (rows.length === 0) return null;
        return (
          <Card key={k}>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex items-center gap-2">
                <span>{cfg ? classDisplayName(cfg) : cls}</span>
                <Badge variant="secondary" className="text-[10px]">{serverName(parseServerSetup(league?.server_setup), serverForClass(parseServerSetup(league?.server_setup), cls, cat))}</Badge>
                {!cfg?.display_name?.trim() && <Badge variant="outline" className="text-[10px]">{cat}</Badge>}
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-0 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted-foreground">
                    <th className="py-1 pr-2 w-8">#</th>
                    <th className="py-1 pr-2">Kører</th>
                    {/* Team-kolonnen vises kun på pc — giver plads til afdelingskolonnerne på mobil */}
                    <th className="hidden py-1 pr-2 sm:table-cell">Team</th>
                    <th className="py-1 pr-2 text-center w-16">Bil Nr.</th>
                    {completed.map((d: any, di: number) => {
                      const m = /Afdeling\s+(\d+)/i.exec(String(d.name ?? ""));
                      const roundNo = m ? m[1] : String(di + 1);
                      return (
                        <th key={d.id} className="py-1 px-1 w-14 text-center" title={d.name}>
                          Afd. {roundNo}
                        </th>
                      );
                    })}
                    <th className="py-1 px-1 w-12 text-center" title="Samlet tidsstraf">Straf</th>
                    <th className="py-1 px-1 w-14 text-center" title="Samlet pointstraf">Pt-straf</th>
                    <th className="py-1 pl-2 w-12 text-right">Pts</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => {
                    const identityKey = `${r.user_id ?? ""}|${r.car_class}`;
                    const tId = entryTeamMap[identityKey];
                    const teamName = tId ? (teamMap?.[tId] ?? "") : "";
                    const isWithdrawn = withdrawnSet.has(identityKey);
                    return (
                    <tr key={r.car_number} className={`border-t border-border${isWithdrawn ? " opacity-60" : ""}`} title={isWithdrawn ? "Udmeldt af ligaen" : undefined}>
                      <td className="py-1.5 pr-2 font-semibold tabular-nums">{i + 1}</td>
                      <td className="py-1.5 pr-2 truncate"><UserAvatar userId={entryUserMap[identityKey] ?? null} name={r.driver_name} size="sm" /></td>
                      <td className="hidden py-1.5 pr-2 truncate text-xs text-muted-foreground sm:table-cell">{teamName}</td>
                      <td className="py-1.5 pr-2 text-center"><span className="inline-block min-w-8 rounded-md border border-border bg-muted px-1.5 py-0.5 text-center font-mono text-xs font-semibold text-foreground">{r.car_number}</span></td>
                      {completed.map((d: any) => {
                        const cell = r.rounds[d.id];
                        const isDropped = !!cell && !!r.dropped?.has(d.id);
                        const dropCls = isDropped ? " opacity-50 relative" : "";
                        const dropTitle = isDropped ? "Drop-runde — tæller ikke i totalen" : null;
                        const dropLine = isDropped ? (
                          <span aria-hidden className="pointer-events-none absolute inset-x-0.5 top-1/2 h-px -translate-y-1/2 bg-foreground/60" />
                        ) : null;
                        if (!cell) {
                          const ent = r.user_id
                            ? (leagueEntries ?? []).find((e) => e.user_id === r.user_id && e.car_class === r.car_class && !e.division_id)
                            : undefined;
                          const ownDate = raceDateForResult(parseServerSetup(league?.server_setup), d, ent ?? { car_class: r.car_class, driver_category: r.driver_category });
                          const raceAt = ownDate ? Date.parse(ownDate) : null;
                          const wasOnGrid = !!ent && !ent.waitlist && raceAt != null && raceAt <= Date.now() &&
                            new Date(ent.created_at).getTime() < raceAt &&
                            (!ent.withdrawn_at || new Date(ent.withdrawn_at).getTime() > raceAt);
                          if (wasOnGrid) return <td key={d.id} className="py-1.5 px-1 text-center"><ResultStatusBadge status="dns" /></td>;
                          return <td key={d.id} className="py-1.5 px-1 text-center" />;
                        }
                        if (cell.joiner) {
                          return (
                            <td key={d.id} className={`py-1.5 px-1 text-center${dropCls}`} title={[`Tiltrædelsespoint (+${cell.points})`, dropTitle].filter(Boolean).join(" · ")}>
                              <ResultStatusBadge status="tp" />
                              {dropLine}
                            </td>
                          );
                        }
                        const st = cell.status;
                        if (st === "dns" || (cell.dns && !st)) {
                          return <td key={d.id} className={`py-1.5 px-1 text-center${dropCls}`} title={dropTitle ?? undefined}><ResultStatusBadge status="dns" />{dropLine}</td>;
                        }
                        if (st === "dnf" || st === "dsq") {
                          return <td key={d.id} className={`py-1.5 px-1 text-center${dropCls}`} title={dropTitle ?? undefined}><ResultStatusBadge status={st} />{dropLine}</td>;
                        }
                        return (
                          <td key={d.id} className={`py-1.5 px-1 text-center tabular-nums${dropCls}`} title={dropTitle ?? undefined}>
                            <span className="inline-flex items-center justify-center gap-1 whitespace-nowrap">
                              {cell.position ? <span>{cell.position}</span> : null}
                              <span className="text-xs text-muted-foreground">{cell.position ? "· " : ""}{cell.points}p</span>
                              {st === "ret" && <span className="shrink-0"><ResultStatusBadge status="ret" /></span>}
                            </span>
                            {dropLine}
                          </td>
                        );

                      })}
                      <td className="py-1.5 px-1 text-center tabular-nums text-destructive">{r.penalty > 0 ? `+${r.penalty}s` : ""}</td>
                      <td className="py-1.5 px-1 text-center tabular-nums text-destructive">{r.pointPenalty > 0 ? `-${r.pointPenalty}` : ""}</td>
                      <td className="py-1.5 pl-2 text-right font-semibold tabular-nums">{r.total}</td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </CardContent>
          </Card>
        );
      })}
        <TeamStandings
          leagueId={leagueId}
          completed={completed}
          allRows={allRows}
          entryUserMap={entryUserMap}
        />
      </div>
    </section>
  );
}

function TeamStandings({
  leagueId,
  completed,
}: {
  leagueId: string;
  completed: any[];
  // legacy props kept for callers, ikke længere brugt:
  allRows?: any;
  entryUserMap?: any;
}) {
  // Team-stillinger: median af lineup-medlemmernes klasse-positioner pr. løb.
  // P1 = 30 point, derefter ligaens points_per_position. Min. 2 accepterede
  // lineup-medlemmer skal faktisk have kørt løbet for point.
  const { data: teamData } = useQuery({
    queryKey: ["league-team-standings-v3", leagueId],
    queryFn: async () => {
      const [{ data, error }, { data: leagueRow }] = await Promise.all([
        (supabase as any)
          .from("league_team_entries")
          .select("id, team_id, car_class, status, teams:team_id(id, name, logo_url), league_team_lineup(user_id, status, effective_from, effective_until)")
          .eq("league_id", leagueId)
          .eq("status", "confirmed"),
        supabase.from("leagues").select("points_system,server_setup").eq("id", leagueId).maybeSingle(),
      ]);
      if (error) throw error;
      return {
        serverSetup: parseServerSetup(leagueRow?.server_setup),
        entries: data ?? [],
        pointsPerPosition: Array.isArray((leagueRow?.points_system as any)?.points_per_position)
          ? (leagueRow!.points_system as any).points_per_position.map((n: any) => Number(n) || 0)
          : [],
        dropRounds: Math.max(0, Number((leagueRow?.points_system as any)?.drop_rounds ?? 0)) || 0,
      };
    },
  });

  type Info = {
    teamId: string;
    teamName: string;
    carClass: string;
    userIds: Set<string>;
    effectiveFrom: Map<string, string | null>;
    effectiveUntil: Map<string, string | null>;
  };
  const teamInfos: Info[] = [];
  for (const e of ((teamData?.entries ?? []) as any[])) {
    const acceptedRows = ((e.league_team_lineup ?? []) as any[]).filter((l) => l.status === "accepted");
    const accepted = acceptedRows.map((l) => l.user_id as string);
    if (accepted.length < 2) continue;
    teamInfos.push({
      teamId: e.team_id,
      teamName: e.teams?.name ?? "Team",
      carClass: e.car_class,
      userIds: new Set(accepted),
      effectiveFrom: new Map(acceptedRows.map((l) => [l.user_id as string, (l.effective_from as string | null) ?? null])),
      effectiveUntil: new Map(acceptedRows.map((l) => [l.user_id as string, (l.effective_until as string | null) ?? null])),
    });
  }

  // Beregn pr. løb pr. klasse via shared helper.
  const carClasses = Array.from(new Set(teamInfos.map((t) => t.carClass)));
  type TeamAgg = { teamId: string; teamName: string; rounds: Record<string, { points: number; participants: number; rank: number }>; total: number; dropped?: Set<string> };
  const aggByClass = new Map<string, TeamAgg[]>();
  for (const cls of carClasses) {
    aggByClass.set(cls, teamInfos.filter((t) => t.carClass === cls).map((t) => ({
      teamId: t.teamId, teamName: t.teamName, rounds: {}, total: 0,
    })));
  }



  for (const d of completed as any[]) {
    const results = (d.settings?.results ?? []) as Array<{ user_id?: string; car_class: string; class_position?: number; position?: number; dns?: boolean; dnf?: boolean }>;
    const ranked = computeTeamRacePoints({
      results,
      teams: teamInfos,
      pointsPerPosition: teamData?.pointsPerPosition ?? [],
      raceDate: (d as any).race_date ?? null,
      raceDateForRow: row => raceDateForResult(teamData?.serverSetup ?? parseServerSetup(null), d, row),
    });
    for (const [cls, list] of ranked.entries()) {
      const aggs = aggByClass.get(cls);
      if (!aggs) continue;
      for (const t of list) {
        if (!results.some(r => r.car_class === cls)) continue;
        const agg = aggs.find((a) => a.teamId === t.teamId);
        if (!agg) continue;
        agg.rounds[d.id] = { points: t.points, participants: t.participants, rank: t.rank };
        agg.total += t.points;
      }
    }
  }

  // Drop-runder for teams: teamets værste afdelinger (laveste team-point) streges
  // og tæller ikke i totalen. Kun afdelinger hvor teamet faktisk scorede kan streges.
  const teamDropRounds = teamData?.dropRounds ?? 0;
  const teamCanDrop = teamDropRounds > 0 && completed.length > teamDropRounds;
  if (teamCanDrop) {
    for (const aggs of aggByClass.values()) {
      for (const agg of aggs) {
        if (Object.keys(agg.rounds).length <= teamDropRounds) continue;
        const scored = Object.entries(agg.rounds)
          .filter(([, s]) => s.rank > 0)
          .sort((a, b) => a[1].points - b[1].points);
        const dropped = new Set(scored.slice(0, teamDropRounds).map(([divId]) => divId));
        if (dropped.size === 0) continue;
        agg.dropped = dropped;
        for (const divId of dropped) agg.total -= agg.rounds[divId].points;
      }
    }
  }

  return (
    <>
      <Card>
        <CardContent className="py-3 text-xs text-muted-foreground">
          Team-point pr. løb: medianen af lineup-kørernes klasse-positioner bestemmer teamets placering.
          P1 giver 30 point; derefter følges ligaens pointsystem. Mindst 2 lineup-kørere skal have kørt løbet for point.
        </CardContent>
      </Card>
      {carClasses.length === 0 && (
        <Card>
          <CardContent className="py-6 text-center text-sm text-muted-foreground">
            Ingen bekræftede team-tilmeldinger med mindst 2 lineup-kørere endnu.
          </CardContent>
        </Card>
      )}
      {carClasses.map((cls) => {
        const list = (aggByClass.get(cls) ?? []).filter((a) => a.total > 0 || Object.keys(a.rounds).length > 0)
          .sort((a, b) => b.total - a.total);
        if (list.length === 0) {
          return (
            <Card key={cls}>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">{cls}</CardTitle>
              </CardHeader>
              <CardContent className="pt-0 py-4 text-center text-xs text-muted-foreground">Ingen team-resultater i denne klasse endnu.</CardContent>
            </Card>
          );
        }
        return (
          <Card key={cls}>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">{cls}</CardTitle>
            </CardHeader>
            <CardContent className="pt-0 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted-foreground">
                    <th className="py-1 pr-2 w-8">#</th>
                    <th className="py-1 pr-2">Team</th>
                    {completed.map((d: any) => (
                      <th key={d.id} className="py-1 px-1 w-14 text-center" title={d.name}>{d.name.slice(0, 4)}</th>
                    ))}
                    <th className="py-1 pl-2 w-14 text-right">Pts</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((t, i) => (
                    <tr key={t.teamId} className="border-t border-border">
                      <td className="py-1.5 pr-2 font-semibold tabular-nums">{i + 1}</td>
                      <td className="py-1.5 pr-2 truncate">
                        <span className="inline-flex items-center gap-2 min-w-0">
                          <TeamAvatarOnly teamId={t.teamId} fallbackName={t.teamName} size="sm" />
                          <span className="truncate">{t.teamName}</span>
                        </span>
                      </td>
                      {completed.map((d: any) => {
                        const slot = t.rounds[d.id];
                        const isDropped = !!slot && slot.rank > 0 && !!t.dropped?.has(d.id);
                        const dropCls = isDropped ? " opacity-50 relative" : "";
                        if (!slot || slot.rank === 0) {
                          return <td key={d.id} className="py-1.5 px-1 text-center" title={slot ? `Kun ${slot.participants} lineup-kører — ingen point` : undefined} />;
                        }
                        return (
                          <td key={d.id} className={`py-1.5 px-1 text-center tabular-nums text-muted-foreground${dropCls}`} title={[`Placering ${slot.rank} · ${slot.participants} lineup-kørere`, isDropped ? "Drop-runde — tæller ikke i totalen" : null].filter(Boolean).join(" · ")}>
                            {slot.points}
                            {isDropped && <span aria-hidden className="pointer-events-none absolute inset-x-0.5 top-1/2 h-px -translate-y-1/2 bg-foreground/60" />}
                          </td>
                        );
                      })}
                      <td className="py-1.5 pl-2 text-right font-semibold tabular-nums">{t.total}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        );
      })}
    </>
  );
}


function SignupDialog({ leagueId, configs, signupOpensAt, approvedOnly, membershipRequired }: { leagueId: string; configs: ClassConfig[]; signupOpensAt: string | null; approvedOnly: boolean; membershipRequired: boolean }) {
  const { user, isGuest } = useAuth();
  const membership = useLeagueMembership(leagueId, user?.id, membershipRequired);
  const qc = useQueryClient();
  const { data: signups } = useLeagueSignups(leagueId);
  const assignDiscord = useServerFn(assignDiscordRoleForEntry);
  const checkGuild = useServerFn(checkDiscordGuildMembership);
  const ackFn = useServerFn(acknowledgeLeagueRules);
  const suggestCategoryFn = useServerFn(suggestSignupCategory);
  const ensureJoinerFn = useServerFn(ensureMyJoinerPoints);
  const [open, setOpen] = useState(false);
  const [carClassSel, setCarClassSel] = useState<string>(configs[0]?.car_class ?? "");
  const [teamId, setTeamId] = useState<string>("");
  const [carModel, setCarModel] = useState<string>("");
  const [ackChecked, setAckChecked] = useState(false);
  const { data: myTeams } = useMyTeams(user?.id);


  const { data: profile } = useQuery({
    queryKey: ["profile", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("display_name,lmu_name,approved")
        .eq("id", user!.id)
        .maybeSingle();
      if (error) throw error;
      return data as { display_name: string | null; lmu_name: string | null; approved: boolean } | null;
    },
  });

  const driverName = (profile?.display_name ?? user?.email?.split("@")[0] ?? "").trim();
  const existingLmu = (profile?.lmu_name ?? "").trim();
  const [lmuInput, setLmuInput] = useState("");
  const effectiveLmu = (existingLmu || lmuInput).trim();

  const alreadySignedUp = !!user && (signups ?? []).some((s) => s.user_id === user.id);
  const signupOpen = !signupOpensAt ? false : new Date(signupOpensAt).getTime() <= Date.now();

  // Kategorier (Pro/Am) vælges ikke af brugeren — algoritmen foreslår automatisk.
  const carClasses = useMemo(
    () => Array.from(new Set(configs.map((c) => c.car_class))),
    [configs],
  );
  const classConfigs = useMemo(
    () => configs.filter((c) => c.car_class === carClassSel),
    [configs, carClassSel],
  );
  const isSplit = classConfigs.length > 1;

  const { data: suggestion, isFetching: suggesting } = useQuery({
    queryKey: ["signup-category-suggestion", leagueId, carClassSel, user?.id],
    enabled: !!user && !!carClassSel && isSplit && open,
    staleTime: 60_000,
    queryFn: async () => await suggestCategoryFn({ data: { leagueId, carClass: carClassSel } }),
  });

  const selected = isSplit
    ? classConfigs.find((c) => c.driver_category === suggestion?.category) ?? undefined
    : classConfigs[0];


  // Pladser gælder pr. kategori når klassen er delt i Pro/Am
  const splitSel = isSplitClass(configs, selected?.car_class);
  const gridCount = (signups ?? []).filter(
    (s) =>
      selected &&
      s.car_class === selected.car_class &&
      (!splitSel || s.driver_category === selected.driver_category) &&
      !s.waitlist,
  ).length;
  const cap = seatCap(configs, selected?.car_class, selected?.driver_category);
  const isApproved = !!profile?.approved;
  const { isAdmin } = useAuth();
  const { data: rulesAck } = useMyRulesAck(leagueId, user?.id);
  const hasAcked = !!rulesAck;
  const effectiveAck = hasAcked || ackChecked;
  const goesToWaitlist = !isApproved || (cap != null && gridCount >= cap);

  // Leaderboard times gate (DB trigger enforces min 10 per car_class for non-admins)
  const { data: lbCount } = useQuery({
    queryKey: ["my-lb-count", user?.id, selected?.car_class],
    enabled: !!user && !!selected,
    queryFn: async () => {
      const cls = selected!.car_class;
      const classes = cls === "LMP2" || cls === "LMP2_ELMS" ? ["LMP2", "LMP2_ELMS"] : [cls];
      const { count, error } = await supabase
        .from("leaderboard_times")
        .select("id", { count: "exact", head: true })
        .eq("user_id", user!.id)
        .in("car_class", classes);
      if (error) throw error;
      return count ?? 0;
    },
  });
  const needsMoreTimes = !isAdmin && selected != null && (lbCount ?? 0) < 10;

  const blockedByApprovedOnly = approvedOnly && !isApproved;

  // Genindmelding i samme klasse efter bil-låsen: samme bil som før.
  const { data: carLockData } = useQuery({
    queryKey: ["resignup-car-lock", leagueId, user?.id],
    enabled: !!user && open,
    queryFn: async () => {
      const [{ data: prev, error: pErr }, { data: lg, error: lErr }] = await Promise.all([
        supabase
          .from("entries")
          .select("car_class,car_model,car_number,withdrawn_at,division_id")
          .eq("league_id", leagueId)
          .eq("user_id", user!.id)
          .not("withdrawn_at", "is", null),
        supabase.from("leagues").select("car_lock_never,car_lock_at").eq("id", leagueId).maybeSingle(),
      ]);
      if (pErr) throw pErr;
      if (lErr) throw lErr;
      return { previous: (prev ?? []) as PreviousEntry[], league: (lg ?? null) as CarLockSettings | null };
    },
  });
  const lockedCar = !isAdmin && carLockData && selected
    ? resignupLockedCar(carLockData.previous, selected.car_class, carLockData.league)
    : null;
  useEffect(() => {
    if (!lockedCar) return;
    if (carModel !== lockedCar.carModel) setCarModel(lockedCar.carModel);
  }, [lockedCar?.carModel, carModel]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return toastError("Du skal være logget ind.");
    if (!signupOpen) return toastError("Tilmelding er ikke åbnet endnu.");
    if (blockedByApprovedOnly) return toastError("Denne liga er kun åben for godkendte profiler.");
    if (membershipRequired && !membership.active) return toastError("Betal kontingent før tilmelding til denne liga.");
    if (!selected) return toastError("Vælg en klasse.");
    if (!carModel) return toastError("Vælg din bil.");
    if (!driverName) return toastError("Dit kørernavn mangler på profilen.");
    if (!effectiveLmu) return toastError("Indtast dit LMU-navn præcis som det står i spillet.");
    if (!effectiveAck) return toastError("Du skal bekræfte at du har læst og forstået reglementet.");

    // Discord guild membership gate
    try {
      const guild = await checkGuild();
      if (!guild.ok) {
        if (guild.reason === "not_linked") {
          return toastError("Du skal forbinde din Discord-konto på din profil før du kan tilmelde dig.");
        }
        return toastError("Du skal være medlem af LMU Danmark-discorden for at tilmelde dig en liga.");
      }
    } catch (err) {
      return toastError(err instanceof Error ? err.message : "Kunne ikke verificere Discord-medlemskab.");
    }

    // Persist LMU name on profile if user just provided it
    if (!existingLmu && lmuInput.trim()) {
      const { error: pErr } = await supabase.from("profiles").update({ lmu_name: lmuInput.trim() }).eq("id", user.id);
      if (pErr) return toastError(`Kunne ikke gemme LMU-navn: ${pErr.message}`);
    }

    // Persist rules acknowledgement if user just ticked the box
    if (!hasAcked && ackChecked) {
      try {
        await ackFn({ data: { leagueId } });
        qc.invalidateQueries({ queryKey: ["rules-ack", leagueId, user.id] });
      } catch (err) {
        return toastError(err instanceof Error ? err.message : "Kunne ikke gemme reglement-bekræftelse.");
      }
    }

    const { error } = await supabase.from("entries").insert({
      league_id: leagueId,
      user_id: user.id,
      driver_name: driverName,
      car_class: selected.car_class,
      driver_category: selected.driver_category,
      car_number: null,
      waitlist: goesToWaitlist,
      team_id: teamId || null,
      car_model: carModel || null,
    } as any);
    if (error) return toastError(error.message);
    // Tildel tiltrædelsespoint for allerede afholdte afdelinger (non-blocking)
    if (!goesToWaitlist) {
      ensureJoinerFn({ data: { leagueId } }).catch(() => {});
    }
    toast.success(goesToWaitlist ? "Klassen er fyldt – du er tilføjet til ventelisten." : "Du er tilmeldt!");
    setOpen(false);
    qc.invalidateQueries({ queryKey: ["league-signups", leagueId] });
    qc.invalidateQueries({ queryKey: ["league-results", leagueId] });
    qc.invalidateQueries({ queryKey: ["profile", user.id] });
    // Send signup-confirmation email (non-blocking)
    if (user.email) {
      const { data: leagueRow } = await supabase
        .from("leagues")
        .select("name")
        .eq("id", leagueId)
        .maybeSingle();
      sendTransactionalEmail({
        templateName: "league-signup-confirmation",
        recipientEmail: user.email,
        idempotencyKey: `league-signup-${leagueId}-${user.id}`,
        templateData: { leagueName: leagueRow?.name ?? "din liga" },
      });
    }
    // Assign Discord role (non-blocking)
    try {
      const res = await assignDiscord({ data: { leagueId } });
      if (res?.ok) toast.success("Discord-rolle tildelt.");
      else if (res?.reason === "not_linked") {
        toast.info("Forbind din Discord-konto på din profil for at få rollen automatisk.");
      }
    } catch (err) {
      console.error("Discord role assign error", err);
    }
  };


  if (!user) {
    return <Button asChild size="lg" className="gap-2 px-6 text-base font-semibold"><Link to="/login"><Lock className="h-5 w-5" /> Log ind for at tilmelde</Link></Button>;
  }
  if (isGuest) {
    return (
      <Button size="lg" className="gap-2 px-6 text-base font-semibold" disabled title="Gæstebrugere kan ikke tilmelde sig ligaer">
        <UserPlus className="h-5 w-5" /> Kun for kørere
      </Button>
    );
  }
  if (configs.length === 0) return null;

  if (membershipSignupAction({ gated: membershipRequired, active: membership.active, available: signupOpen && !alreadySignedUp && !blockedByApprovedOnly }) === "payment") {
    return <div className="space-y-2">
      <MembershipPaymentButton leagueId={leagueId} disabled={membership.loading} />
      {membership.error && <p role="alert" className="text-sm text-destructive">{membership.error}</p>}
      {membership.returned && !membership.error && <p role="status" className="text-sm text-muted-foreground">{membership.testReturn ? "Testbetaling giver ikke adgang til kontingentbetingede ligaer." : membership.orderStatus === "paid" ? "Kontingent verificeres…" : membership.orderStatus === "expired" ? "Betalingen er udløbet." : membership.orderStatus === "refunded" ? "Kontingentbetalingen er tilbagebetalt." : membership.orderStatus === "failed" ? "Betalingen mislykkedes." : "Afventer bekræftet betaling…"}</p>}
    </div>;
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="lg" className="gap-2 px-6 text-base font-semibold shadow-lg shadow-primary/30 ring-2 ring-primary/40 hover:shadow-primary/50 hover:scale-[1.02] transition" disabled={alreadySignedUp || !signupOpen || blockedByApprovedOnly} title={blockedByApprovedOnly ? "Kun godkendte profiler kan tilmelde sig denne liga" : undefined}>
          <UserPlus className="h-5 w-5" /> {alreadySignedUp ? "Du er tilmeldt" : blockedByApprovedOnly ? "Kun godkendte" : signupOpen ? membershipRequired ? "Tilmeld" : "Tilmeld dig" : "Tilmelding lukket"}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Tilmeld dig {league_name(leagueId)}</DialogTitle></DialogHeader>
        <form onSubmit={submit} className="space-y-3">
          <div>
            <Label>Kørernavn</Label>
            <Input value={driverName} disabled readOnly />
            <p className="mt-1 text-xs text-muted-foreground">Hentet fra din profil.</p>
          </div>
          <div>
            <Label>LMU-navn</Label>
            <Input
              value={existingLmu || lmuInput}
              onChange={(e) => setLmuInput(e.target.value)}
              disabled={!!existingLmu}
              readOnly={!!existingLmu}
              placeholder="Som det står i Le Mans Ultimate"
              required
              maxLength={80}
            />
            <p className="mt-1 text-xs text-muted-foreground">
              {existingLmu
                ? "Gemt på din profil – bruges til at koble løbsresultater til din konto."
                : "Skriv dit navn præcis som det står i spillet. Bruges til at matche dig i resultatfiler."}
            </p>
          </div>
          <div>
            <Label>Bilklasse</Label>
            <Select value={carClassSel} onValueChange={(v) => { setCarClassSel(v); setCarModel(""); }}>
              <SelectTrigger><SelectValue placeholder="Vælg klasse" /></SelectTrigger>
              <SelectContent>
                {carClasses.map((cls) => {
                  const col = classColor(cls);
                  const options = configs.filter((c) => c.car_class === cls);
                  const optionName = options.length === 1 && options[0] ? classDisplayName(options[0]) : cls;
                  return (
                    <SelectItem key={cls} value={cls}>
                      <span className="inline-flex items-center gap-2">
                        <span className={`h-2 w-2 rounded-full ${col.dot}`} />
                        {optionName}
                      </span>
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
            {isSplit && (
              <div className="mt-2 rounded-md border border-border bg-muted/40 p-2 text-xs">
                {suggesting || !suggestion?.category ? (
                  <span className="text-muted-foreground">Beregner din kategori…</span>
                ) : (
                  <>
                    <span className="font-medium">Din klasse: {selected ? classDisplayName(selected) : suggestion.category}</span>
                    <span className="ml-1 text-muted-foreground">
                      — tildeles automatisk og kan ikke ændres. {suggestion.reason}
                    </span>
                  </>
                )}
              </div>
            )}
            {selected && !isSplit && selected.driver_category && !selected.display_name?.trim() && (
              <p className="mt-1 text-xs text-muted-foreground">Kategori: {selected.driver_category}</p>
            )}
          </div>

          {needsMoreTimes ? (
            <div className="space-y-3 rounded-md border border-amber-500/40 bg-amber-500/5 p-4">
              <div className="flex items-start gap-2">
                <Timer className="h-5 w-5 mt-0.5 text-amber-600 dark:text-amber-400 shrink-0" />
                <div className="space-y-1">
                  <p className="text-sm font-semibold">Du opfylder ikke entry-kravene endnu</p>
                  <p className="text-xs text-muted-foreground">
                    For at tilmelde dig i <span className="font-medium">{classDisplayName(selected!)}</span> skal du have mindst <span className="font-medium">10 registrerede omgangstider</span> i klassen på dit personlige leaderboard. Du har lige nu <span className="font-medium">{lbCount ?? 0}</span>.
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Den nemmeste måde at få dine tider registreret er ved at downloade <span className="font-medium">LMU Danmark companion app</span> – den uploader automatisk dine omgangstider fra Le Mans Ultimate til dit leaderboard.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                <Button asChild type="button" size="sm" className="gap-2">
                  <a href="/api/public/download/companion" download>
                    <ArrowUpRight className="h-4 w-4" /> Download Companion-app
                  </a>
                </Button>
                <Button asChild type="button" variant="outline" size="sm" className="gap-2">
                  <Link to="/leaderboard">Se dit leaderboard</Link>
                </Button>
              </div>
            </div>
          ) : (
            <>
              {selected && (() => {
                const all = CARS_BY_CLASS[selected.car_class] ?? [];
                const allowed = Array.isArray((selected as any).allowed_cars) && (selected as any).allowed_cars.length > 0
                  ? (all.filter((c) => (selected as any).allowed_cars.includes(c)))
                  : all;
                if (allowed.length === 0 && !lockedCar) return null;
                if (lockedCar) {
                  return (
                    <div>
                      <Label>Bil</Label>
                      <Input value={lockedCar.carModel} disabled readOnly />
                      <p className="mt-1 text-xs text-muted-foreground">
                        Du har tidligere kørt {lockedCar.carModel} i {selected.car_class} i denne liga. Af hensyn til reglementet og dine optjente point fortsætter du i samme bil.
                      </p>
                    </div>
                  );
                }
                return (
                  <div>
                    <Label>Bil</Label>
                    <Select value={carModel} onValueChange={setCarModel}>
                      <SelectTrigger><SelectValue placeholder={`Vælg ${selected.car_class}-bil`} /></SelectTrigger>
                      <SelectContent>
                        {allowed.map((car) => (
                          <SelectItem key={car} value={car}>{car}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="mt-1 text-xs text-muted-foreground">Du kan ændre bil indtil bilvalget låses (se ligaens indstillinger).</p>
                  </div>
                );
              })()}
              {(myTeams ?? []).length > 0 && (
                <div>
                  <Label>Team (valgfri)</Label>
                  <Select value={teamId || "none"} onValueChange={(v) => setTeamId(v === "none" ? "" : v)}>
                    <SelectTrigger><SelectValue placeholder="Intet team" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Intet team</SelectItem>
                      {(myTeams ?? []).map((t) => (
                        <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              {selected && goesToWaitlist && (
                <p className="rounded-md border border-dashed border-border bg-muted/40 p-2 text-xs text-muted-foreground">
                  {!isApproved
                    ? "Din profil er endnu ikke godkendt. Du tilmeldes ventelisten og rykker automatisk op på griddet, når en admin godkender dig."
                    : `Klassen er fyldt (${gridCount}/${cap}). Du tilmeldes ventelisten og rykker op automatisk, hvis en plads bliver ledig.`}
                </p>
              )}

              {selected && (
                <div className="space-y-2">
                  <Label>Kørenummer og kategori</Label>
                  <p className="rounded-md border border-border bg-muted/30 p-2 text-xs text-muted-foreground">
                    Du får automatisk et kørenummer inden for klassens numre. Når klassen er opdelt i kategorier, fordeles feltet igen hver gang en ny kører tilmelder sig, så din kategori og dit nummer kan ændre sig, indtil bilvalget låses.
                  </p>
                </div>
              )}

              <div className="space-y-2 rounded-md border border-border bg-muted/30 p-3">
                <div className="flex items-center justify-between gap-2">
                  <Label className="text-sm font-medium">Reglement</Label>
                  <Link
                    to="/ligaer/$leagueId/regler"
                    params={{ leagueId }}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <Button type="button" variant="outline" size="sm" className="gap-2">
                      <BookOpen className="h-4 w-4" /> Åbn reglement
                    </Button>
                  </Link>
                </div>
                <div className="flex items-start gap-2">
                  <Checkbox
                    id="signup-rules-ack"
                    checked={effectiveAck}
                    disabled={hasAcked}
                    onCheckedChange={(v) => setAckChecked(!!v)}
                    className="mt-0.5"
                  />
                  <label htmlFor="signup-rules-ack" className="cursor-pointer text-xs leading-relaxed">
                    Jeg har læst og forstået reglementet.
                    {hasAcked && <span className="ml-1 text-muted-foreground">(allerede bekræftet)</span>}
                  </label>
                </div>
              </div>

              <DialogFooter><Button type="submit" disabled={!carModel || !effectiveAck}>{goesToWaitlist ? "Tilmeld til venteliste" : "Tilmeld"}</Button></DialogFooter>
            </>
          )}

        </form>
      </DialogContent>
    </Dialog>
  );
}

const VIEW_LABELS: Record<Exclude<LeaguePublicView, "overview">, string> = {
  entryliste: "Entryliste",
  teams: "Teams",
  kalender: "Kalender",
  praemier: "Præmier",
  stillinger: "Stillinger",
};

function LeagueSubpageHeader({ leagueId, leagueName, view }: { leagueId: string; leagueName: string; view: Exclude<LeaguePublicView, "overview"> }) {
  return (
    <header className="sticky top-14 z-20 -mx-4 flex items-center gap-3 border-y border-border bg-background/90 px-4 py-3 backdrop-blur sm:static sm:mx-0 sm:rounded-md sm:border sm:bg-card sm:px-5">
      <Button asChild variant="ghost" size="icon" aria-label="Tilbage til ligaens overblik">
        <Link to="/ligaer/$leagueId" params={{ leagueId }}><ArrowLeft className="h-4 w-4" /></Link>
      </Button>
      <div className="min-w-0">
        <p className="truncate text-xs text-muted-foreground">{leagueName}</p>
        <h1 className="text-xl font-bold">{VIEW_LABELS[view]}</h1>
      </div>
    </header>
  );
}

function LeagueShortcuts({ leagueId, teamsAllowed, showPrizes, showStandings }: { leagueId: string; teamsAllowed: boolean; showPrizes: boolean; showStandings: boolean }) {
  const items = [
    { to: "/ligaer/$leagueId/entryliste" as const, title: "Entryliste", description: "Se kørere, klasser og venteliste.", icon: Users },
    ...(teamsAllowed ? [{ to: "/ligaer/$leagueId/teams" as const, title: "Teams", description: "Se lineups og teamtilmeldinger.", icon: Shield }] : []),
    { to: "/ligaer/$leagueId/kalender" as const, title: "Kalender", description: "Se afdelinger, tider og practice sessions.", icon: Calendar },
    ...(showPrizes ? [{ to: "/ligaer/$leagueId/praemier" as const, title: "Præmier", description: "Se alle præmier og kategorier.", icon: Gift }] : []),
    ...(showStandings ? [{ to: "/ligaer/$leagueId/stillinger" as const, title: "Stillinger", description: "Se kører- og teammesterskabet.", icon: Trophy }] : []),
  ];
  return (
    <section className="space-y-3">
      <h2 className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">Genveje</h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((item) => (
          <Link key={item.to} to={item.to} params={{ leagueId }} className="group flex min-h-28 items-start gap-4 rounded-md border border-border bg-card p-4 transition hover:border-primary hover:shadow-md">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary"><item.icon className="h-5 w-5" /></span>
            <span className="min-w-0 flex-1"><span className="flex items-center justify-between gap-2 font-semibold">{item.title}<ArrowUpRight className="h-4 w-4 text-muted-foreground transition group-hover:text-primary" /></span><span className="mt-1 block text-sm text-muted-foreground">{item.description}</span></span>
          </Link>
        ))}
      </div>
    </section>
  );
}

function MyChampionshipPosition({ leagueId, userId }: { leagueId: string; userId: string }) {
  const { data } = useQuery({
    queryKey: ["my-championship-position", leagueId, userId],
    queryFn: async () => {
      const [{ data: myEntries }, { data: divisions }, { data: league }, { data: leagueEntries }] = await Promise.all([
        supabase.from("entries").select("car_class,driver_category").eq("league_id", leagueId).eq("user_id", userId).is("withdrawn_at", null),
        supabase.from("divisions").select("id,settings,race_date,am_race_date").eq("league_id", leagueId).order("sort_order", { ascending: true, nullsFirst: false }).order("race_date", { ascending: true, nullsFirst: false }),
        supabase.from("leagues").select("points_system,class_configs").eq("id", leagueId).maybeSingle(),
        supabase.from("entries").select("user_id,car_class,driver_category,car_number").eq("league_id", leagueId),
      ]);
      const activeEntries = (myEntries ?? []).filter((e) => e.car_class);
      if (activeEntries.length === 0) return null;
      // Samme datakilde og regler som stillingstabellen (inkl. drop-runder),
      // så placering og point altid matcher Stillinger-siden.
      const completed = (divisions ?? []).filter((d: any) => d.settings?.completed && isResultsPublished(d.settings) && Array.isArray(d.settings?.results));
      const dropRounds = Math.max(0, Number((league?.points_system as any)?.drop_rounds ?? 0)) || 0;
      const allRows = aggregateStandings(completed, (leagueEntries ?? []) as { user_id: string; car_class: string; driver_category: string | null; car_number: number | null }[], dropRounds);
      const configs = Array.isArray((league as any)?.class_configs) ? (league as any).class_configs as ClassConfig[] : [];
      return activeEntries.map((entry) => {
        const rows = allRows
          .filter((r) => r.car_class === entry.car_class && r.driver_category === (entry.driver_category ?? ""))
          .sort(compareStandings);
        const index = rows.findIndex((r) => r.user_id === userId);
        return {
          label: classDisplayNameFor(configs, entry.car_class, entry.driver_category),
          position: index < 0 ? null : index + 1,
          total: index < 0 ? 0 : rows[index].total,
        };
      });
    },
  });
  if (!data || data.length === 0) return null;
  return (
    <section className="flex items-center gap-4 rounded-md border border-primary/30 bg-primary/5 p-4">
      <Trophy className="h-6 w-6 text-primary" />
      <div className="space-y-2">
        {data.map((row) => (
          <div key={row.label}>
            <p className="text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">Din mesterskabsplacering · {row.label}</p>
            <p className="mt-1 text-xl font-bold">{row.position ? `#${row.position} · ${row.total} point` : "Ingen offentliggjorte resultater endnu"}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function DriverAidsView({ settings }: { settings: EventSettings }) {
  const aidRows = EVENT_AID_FIELDS
    .map((f) => {
      const v = settings[f.key] as string | undefined;
      return v ? { label: f.label, value: v } : null;
    })
    .filter(Boolean) as { label: string; value: string }[];

  return (
    <section id="driveraids">
      <Collapsible defaultOpen={false}>
        <Card>
          <CollapsibleTrigger className="group flex w-full items-center justify-between gap-2 p-4 text-left hover:bg-muted/30">
            <div className="flex items-center gap-2 text-primary">
              <SettingsIcon className="h-4 w-4" />
              <span className="text-xs font-semibold uppercase tracking-[0.18em]">Driver Aids</span>
              {aidRows.length > 0 && (
                <Badge variant="outline" className="ml-1 text-[10px]">{aidRows.length} regler</Badge>
              )}
            </div>
            <ChevronDown className="h-4 w-4 text-muted-foreground transition group-data-[state=open]:rotate-180" />
          </CollapsibleTrigger>
          <CollapsibleContent>
            {aidRows.length === 0 ? (
              <CardContent className="border-t border-border py-6 text-center text-sm text-muted-foreground">
                Ingen driver aids angivet endnu.
              </CardContent>
            ) : (
              <CardContent className="border-t border-border py-4">
                <table className="w-full text-sm">
                  <tbody>
                    {aidRows.map((r) => (
                      <tr key={r.label} className="border-t border-border first:border-t-0">
                        <td className="py-1.5 pr-2 text-muted-foreground">{r.label}</td>
                        <td className="py-1.5 text-right">
                          <Badge variant={r.value === "On" ? "default" : "secondary"} className="text-[10px]">{r.value}</Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent>
            )}
          </CollapsibleContent>
        </Card>
      </Collapsible>
    </section>
  );
}


function league_name(_id: string) {
  return "ligaen";
}

function useMyEntry(leagueId: string, userId: string | null | undefined) {
  return useQuery({
    queryKey: ["my-entry", leagueId, userId],
    enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("entries")
        .select("id,waitlist")
        .is("withdrawn_at", null)
        .eq("league_id", leagueId)
        .is("division_id", null)
        .eq("user_id", userId!)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
}

function useMyRulesAck(leagueId: string, userId: string | null | undefined) {
  return useQuery({
    queryKey: ["rules-ack", leagueId, userId],
    enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("league_rules_acknowledgements")
        .select("acknowledged_at")
        .eq("league_id", leagueId)
        .eq("user_id", userId!)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
}

function RulesButton({ leagueId }: { leagueId: string }) {
  return (
    <Link to="/ligaer/$leagueId/regler" params={{ leagueId }}>
      <Button variant="outline" size="sm" className="gap-2">
        <BookOpen className="h-4 w-4" /> Se regelsæt
      </Button>
    </Link>
  );
}


function LeaveLeagueButton({ leagueId }: { leagueId: string }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const { data: signups } = useLeagueSignups(leagueId);
  const leave = useServerFn(leaveLeague);
  const removeDiscord = useServerFn(removeDiscordRoleForEntry);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);

  if (!user) return null;
  const mine = (signups ?? []).find((s) => s.user_id === user.id);
  if (!mine) return null;

  const onConfirm = async () => {
    setLoading(true);
    try {
      const res = await leave({ data: { leagueId } });
      if (res.promotedDriver) {
        toast.success(`Du er meldt ud. ${res.promotedDriver} er rykket op fra ventelisten.`);
      } else {
        toast.success("Du er meldt ud af ligaen.");
      }
      // Best-effort: fjern Discord-rolle
      try { await removeDiscord({ data: { leagueId } }); } catch (e) { console.error(e); }
      setOpen(false);
      qc.invalidateQueries({ queryKey: ["league-signups", leagueId] });
    } catch (e: any) {
      toastError(e?.message ?? "Kunne ikke melde dig ud.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <Button variant="outline" size="sm" className="gap-2">
          <UserMinus className="h-4 w-4" /> Meld dig ud
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Meld dig ud af ligaen?</AlertDialogTitle>
          <AlertDialogDescription>
            Din tilmelding bliver slettet. Hvis du stod på griddet, rykker den første på ventelisten automatisk op og får besked.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={loading}>Annullér</AlertDialogCancel>
          <AlertDialogAction onClick={(e) => { e.preventDefault(); void onConfirm(); }} disabled={loading}>
            {loading ? "Melder ud…" : "Ja, meld mig ud"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function EditEntryDialog({ leagueId }: { leagueId: string }) {
  const { user, isAdmin } = useAuth();
  const qc = useQueryClient();
  const updateEntry = useServerFn(updateMyLeagueEntry);
  const changeClass = useServerFn(changeMyLeagueClass);
  const suggestCategoryFn = useServerFn(suggestSignupCategory);
  const { data: signups } = useLeagueSignups(leagueId);
  const { data: myTeams } = useMyTeams(user?.id);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const myEntry = useMemo(
    () => (signups ?? []).find((s) => user && s.user_id === user.id) as any,
    [signups, user],
  );

  const { data: league } = useQuery({
    queryKey: ["league-lock-settings", leagueId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("leagues")
        .select("car_lock_never,car_lock_at,class_configs")
        .eq("id", leagueId)
        .single();
      if (error) throw error;
      return data;
    },
  });

  const lockNever = !!(league as any)?.car_lock_never;
  const lockAtRaw = (league as any)?.car_lock_at ?? null;
  const lockAtDate = lockAtRaw ? new Date(lockAtRaw) : null;
  const locked =
    !isAdmin && !lockNever && !!lockAtDate && Date.now() >= lockAtDate.getTime();

  const [carModel, setCarModel] = useState<string>("");
  const [teamId, setTeamId] = useState<string>("");
  const [carClass, setCarClass] = useState<string>("");

  useEffect(() => {
    if (myEntry) {
      setCarClass(myEntry.car_class);
      setCarModel(myEntry.car_model ?? "");
      setTeamId(myEntry.team_id ?? "");
    }
  }, [myEntry?.id, open]);

  const classCfgs = (Array.isArray(league?.class_configs) ? league.class_configs : []) as unknown as (ClassConfig & { allowed_cars?: string[] })[];
  const classChanged = !!myEntry && !!carClass && carClass !== myEntry.car_class;
  const isSplit = isSplitClass(classCfgs, carClass);
  const { data: suggestion } = useQuery({
    queryKey: ["signup-category-suggestion", leagueId, carClass, user?.id],
    enabled: open && !!user && classChanged && isSplit,
    staleTime: 60_000,
    queryFn: () => suggestCategoryFn({ data: { leagueId, carClass } }),
  });

  if (!user || !myEntry) return null;

  const allCars = CARS_BY_CLASS[carClass] ?? [];
  const cfgForClass = classCfgs.find((c) => c.car_class === carClass);
  const carClasses = Array.from(new Set(classCfgs.map((c) => c.car_class)));
  const newCategory = isSplit ? suggestion?.category ?? null : cfgForClass?.driver_category ?? null;
  const newCap = seatCap(classCfgs, carClass, newCategory);
  const seatsTaken = (signups ?? []).filter(
    (s) => s.car_class === carClass && (!isSplit || s.driver_category === newCategory) && !s.waitlist,
  ).length;
  const losesSeat = classChanged && !myEntry.waitlist && newCap != null && seatsTaken >= newCap;
  const waitingForCategory = classChanged && isSplit && !suggestion;
  const allowedList = cfgForClass?.allowed_cars?.length ? cfgForClass.allowed_cars : undefined;
  const cars = allowedList ? allCars.filter((c) => allowedList.includes(c)) : allCars;

  const save = async () => {
    if (locked) return toastError("Tilmeldingen er låst.");
    if (!carModel) return toastError("Vælg din bil.");
    setSaving(true);
    try {
      if (classChanged) {
        const res = await changeClass({ data: { leagueId, carClass, carModel, teamId: teamId || null, acceptWaitlist: losesSeat } });
        toast.success(res.waitlist ? "Du har skiftet klasse og står på ventelisten." : "Du har skiftet klasse.");
        qc.invalidateQueries({ queryKey: ["league-results", leagueId] });
        qc.invalidateQueries({ queryKey: ["my-championship-position", leagueId] });
        qc.invalidateQueries({ queryKey: ["my-entry", leagueId] });
      } else {
        await updateEntry({ data: { leagueId, carModel, teamId: teamId || null } });
        toast.success("Tilmelding opdateret.");
      }
      setOpen(false);
      qc.invalidateQueries({ queryKey: ["league-signups", leagueId] });
    } catch (err) {
      toastError(err instanceof Error ? err.message : "Kunne ikke opdatere tilmeldingen.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline" className="gap-2">
          <SettingsIcon className="h-4 w-4" /> Rediger tilmelding
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Rediger din tilmelding</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div className="rounded-md border border-border bg-muted/40 p-2 text-xs text-muted-foreground">
            {classDisplayNameFor(classCfgs, myEntry.car_class, myEntry.driver_category)} · #{myEntry.car_number}
          </div>
          {carClasses.length > 1 && (
            <div className="space-y-2">
              <div>
                <Label htmlFor="edit-entry-class">Bilklasse</Label>
                <Select
                  value={carClass}
                  onValueChange={(v) => { setCarClass(v); setCarModel(v === myEntry.car_class ? myEntry.car_model ?? "" : ""); }}
                  disabled={locked}
                >
                  <SelectTrigger id="edit-entry-class"><SelectValue placeholder="Vælg klasse" /></SelectTrigger>
                  <SelectContent>
                    {carClasses.map((cls) => {
                      const options = classCfgs.filter((c) => c.car_class === cls);
                      return <SelectItem key={cls} value={cls}>{options.length === 1 && options[0] ? classDisplayName(options[0]) : cls}</SelectItem>;
                    })}
                  </SelectContent>
                </Select>
              </div>
              {classChanged && (
                <div className="space-y-1 rounded-md border border-border bg-muted/40 p-2 text-xs text-muted-foreground">
                  {isSplit && (
                    <p>
                      {newCategory
                        ? `Du placeres i ${classDisplayNameFor(classCfgs, carClass, newCategory)} ud fra dit niveau. Fordelingen kan ændre sig, indtil den låses.`
                        : "Beregner din division…"}
                    </p>
                  )}
                  <p>Du får et nyt kørenummer og udgår af dit teams lineup i den gamle klasse. Dine resultater dér bevares.</p>
                </div>
              )}
              {losesSeat && (
                <p role="alert" className="rounded-md border border-amber-500/40 bg-amber-500/5 p-2 text-xs">
                  Klassen er fyldt ({seatsTaken}/{newCap}). Skifter du, mister du din nuværende plads og kommer på ventelisten.
                </p>
              )}
            </div>
          )}
          {cars.length > 0 && (
            <div>
              <Label>Bil</Label>
              <Select value={carModel} onValueChange={setCarModel} disabled={locked}>
                <SelectTrigger><SelectValue placeholder={`Vælg ${carClass}-bil`} /></SelectTrigger>
                <SelectContent>
                  {cars.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}
          <div>
            <Label>Team</Label>
            <Select value={teamId || "none"} onValueChange={(v) => setTeamId(v === "none" ? "" : v)} disabled={locked}>
              <SelectTrigger><SelectValue placeholder="Intet team" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Intet team</SelectItem>
                {(myTeams ?? []).map((t) => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          {locked && (
            <p className="rounded-md border border-dashed border-border bg-muted/40 p-2 text-xs text-muted-foreground">
              Tilmeldingen er låst{lockAtDate ? ` (siden ${lockAtDate.toLocaleString("da-DK")})` : ""} – kontakt en admin, hvis noget skal rettes.
            </p>
          )}
          {!locked && !lockNever && lockAtDate && (
            <p className="rounded-md border border-dashed border-border bg-muted/40 p-2 text-xs text-muted-foreground">
              Tilmeldingen låses {lockAtDate.toLocaleString("da-DK")}
              {isAdmin ? " (admins kan fortsat redigere)" : ""}.
            </p>
          )}
        </div>
        <DialogFooter>
          <Button onClick={save} disabled={locked || saving || !carModel || waitingForCategory}>{saving ? "Gemmer…" : losesSeat ? "Skift til venteliste" : classChanged ? "Skift klasse" : "Gem"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
