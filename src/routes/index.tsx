import { createFileRoute, Link, ClientOnly } from "@tanstack/react-router";
import { parseServerSetup, serverForClass, serverName, raceDateFor, hasSplitDates, type ServerKey } from "@/lib/league-servers";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { lazy, Suspense, useEffect, useState } from "react";
import { ArrowUpRight, Calendar, CalendarClock, ChevronDown, ChevronUp, EyeOff, ExternalLink, KeyRound, MapPin, MessageCircle, MessageSquare, MessageSquareWarning, MoreHorizontal, Smartphone, Trophy, Users, Video } from "lucide-react";
import { format } from "date-fns";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useProfileComplete } from "@/hooks/use-profile-complete";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getTrackImageFile } from "@/lib/tracks";
import { trackLabel } from "@/components/DivisionTrackVisual";
import { compareCategories } from "@/lib/driver-categories";
import { DonateButton } from "@/components/DonateButton";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import DOMPurify from "isomorphic-dompurify";
import { AddressConsentBanner } from "@/components/AddressConsentBanner";
import { UserAvatarOnly } from "@/components/UserAvatar";
import { TeamAvatarOnly } from "@/components/TeamAvatar";
import { getCurrentWeekStartISO, shiftWeek, weekLabel, youtubeEmbedUrl } from "@/lib/overtaking-utils";
import { DonorFrame } from "@/lib/donation-tier";
import { isResultsPublished } from "@/lib/results-visibility";
import { ResultsStatusBadge } from "@/components/ResultsStatusBadge";
import { LivestreamSection, useLiveStatus } from "@/components/LivestreamSection";
import { PracticeDaySection } from "@/components/PracticeDaySection";
import { DriverBox } from "@/components/DriverBox";
import { EventCards } from "@/components/EventCards";

const DriversBriefing = lazy(() => import("@/components/DriversBriefing").then(m => ({ default: m.DriversBriefing })));


const PAGE_TITLE = "Nyheder — LMU Danmark";
const PAGE_DESC =
  "Seneste afviklede løb i LMU Danmark med baneinfo, klassevindere og top 3-resultater.";
const PAGE_URL = "https://danishenduranceseries.dk/";

type ResultRow = {
  car_number?: number;
  user_id?: string;

  driver_name: string;
  car_class: string;
  driver_category?: string;
  class_position?: number;
  points?: number;
  penalty_points?: number;

  dns?: boolean;
  dnf?: boolean;
};

export const Route = createFileRoute("/")({
  component: NewsHome,
  head: () => ({
    meta: [
      { title: PAGE_TITLE },
      { name: "description", content: PAGE_DESC },
      { property: "og:title", content: PAGE_TITLE },
      { property: "og:description", content: PAGE_DESC },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { property: "og:url", content: PAGE_URL },
    ],
    links: [{ rel: "canonical", href: PAGE_URL }],
  }),
});

function NewsHome() {
  const { isAdmin, user, isGuest } = useAuth();
  const { complete: profileComplete, signedIn } = useProfileComplete();
  const { t } = useTranslation();
  const gated = signedIn && !profileComplete && !isGuest;
  const qc = useQueryClient();
  const liveStatus = useLiveStatus();

  const { data: pendingIncidents = 0 } = useQuery({
    queryKey: ["home-pending-incidents", user?.id],
    enabled: !!user,
    refetchInterval: 60_000,
    queryFn: async () => {
      const [{ data: protests, error: pe }, { data: offers, error: oe }] = await Promise.all([
        supabase
          .from("protest_involved")
          .select("id, response, protests!inner(status)")
          .eq("user_id", user!.id)
          .is("response", null),
        supabase
          .from("division_reserve_offers")
          .select("id,expires_at,status")
          .eq("offered_user_id", user!.id)
          .eq("status", "pending"),
      ]);
      if (pe) throw pe;
      if (oe) throw oe;
      const protestCount = (protests ?? []).filter((r: any) => r.protests?.status !== "ruled").length;
      const now = Date.now();
      const offerCount = (offers ?? []).filter((o: any) => new Date(o.expires_at).getTime() > now).length;
      return protestCount + offerCount;
    },
  });
  const { data: divisions, isLoading } = useQuery({
    queryKey: ["home-recent-results"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("divisions")
        .select("id,league_id,name,track,layout,race_date,created_at,settings,leagues(name)")
        .order("race_date", { ascending: false, nullsFirst: false })
        .limit(50);
      if (error) throw error;
      const completed = (data ?? []).filter(
        (d: any) =>
          d.settings?.completed &&
          isResultsPublished(d.settings) &&
          !d.settings?.hidden_from_home &&
          Array.isArray(d.settings?.results) &&
          d.settings.results.some((r: ResultRow) => Number(r.class_position) > 0 && !r.dns && !r.dnf),
      );
      // Sortér efter hvornår afdelingen blev meldt afsluttet (fallback: løbsdato)
      const ts = (d: any) => {
        const c = d.settings?.completed_at ?? d.race_date ?? d.created_at;
        return c ? new Date(c).getTime() : 0;
      };
      return completed.sort((a: any, b: any) => ts(b) - ts(a));
    },
  });

  const hideLatest = async (d: any) => {
    if (!confirm(`Skjul "${d.name}" fra forsiden?`)) return;
    const newSettings = { ...(d.settings ?? {}), hidden_from_home: true };
    const { error } = await supabase
      .from("divisions")
      .update({ settings: newSettings as any })
      .eq("id", d.id);
    if (error) return toast.error(error.message);
    toast.success("Skjult fra forsiden");
    qc.invalidateQueries({ queryKey: ["home-recent-results"] });
  };

  const latest = divisions?.[0] as any | undefined;
  const trackFile = getTrackImageFile(latest?.track);

  const { data: trackImageMap } = useQuery({
    queryKey: ["home-track-image", trackFile ?? "none"],
    enabled: !!trackFile,
    queryFn: async () => {
      const { data, error } = await supabase.storage
        .from("track-images")
        .createSignedUrls([trackFile!], 60 * 60 * 24 * 7);
      if (error) throw error;
      return data?.[0]?.signedUrl ?? null;
    },
  });

  const groupedResults = groupTopThree((latest?.settings?.results ?? []) as ResultRow[]);

  // Team-stilling for seneste løb: median af lineup-medlemmernes positioner;
  // P1 = 30 point, derefter ligaens points_per_position. Min. 2 deltagende.
  const { data: latestTeamStandings } = useQuery({
    queryKey: ["home-latest-team-standings-v3", latest?.id, latest?.league_id],
    enabled: !!latest?.id && !!latest?.league_id,
    queryFn: async () => {
      const results = (latest?.settings?.results ?? []) as ResultRow[];
      if (results.length === 0) return [] as { car_class: string; teams: { teamId: string; name: string; points: number; drivers: number }[] }[];

      const [{ data: leagueRow }, { data: teamEntries, error: teamEntriesError }] = await Promise.all([
        supabase.from("leagues").select("points_system").eq("id", latest.league_id).maybeSingle(),
        (supabase as any)
          .from("league_team_entries")
          .select("id, team_id, car_class, status, teams:team_id(name), league_team_lineup(user_id, status, effective_from, effective_until)")
          .eq("league_id", latest.league_id)
          .eq("status", "confirmed"),
      ]);
      if (teamEntriesError) throw teamEntriesError;

      const pointsPerPosition: number[] = Array.isArray((leagueRow?.points_system as any)?.points_per_position)
        ? (leagueRow!.points_system as any).points_per_position.map((n: any) => Number(n) || 0) : [];

      const { computeTeamRacePoints } = await import("@/lib/team-points");
      const teams = ((teamEntries ?? []) as any[]).flatMap((e) => {
        const acceptedRows = ((e.league_team_lineup ?? []) as any[]).filter((l) => l.status === "accepted");
        const accepted = acceptedRows.map((l) => l.user_id as string);
        if (accepted.length < 2) return [];
        return [{
          teamId: e.team_id,
          teamName: e.teams?.name ?? "Team",
          carClass: e.car_class,
          userIds: new Set(accepted),
          effectiveFrom: new Map<string, string | null>(
            acceptedRows.map((l) => [l.user_id as string, (l.effective_from as string | null) ?? null]),
          ),
          effectiveUntil: new Map<string, string | null>(
            acceptedRows.map((l) => [l.user_id as string, (l.effective_until as string | null) ?? null]),
          ),
        }];
      });
      if (teams.length === 0) return [];

      const ranked = computeTeamRacePoints({
        results: results.map((r) => ({
          user_id: r.user_id ?? null,
          car_class: r.car_class,
          class_position: r.class_position ?? null,
          dns: r.dns,
          dnf: r.dnf,
        })),
        teams,
        pointsPerPosition,
        raceDate: (latest as any)?.race_date ?? null,
      });
      const groups: { car_class: string; teams: { teamId: string; name: string; points: number; drivers: number }[] }[] = [];
      for (const [cls, list] of ranked.entries()) {
        const teamsList = list
          .filter((t) => t.rank > 0)
          .slice(0, 3)
          .map((t) => ({ teamId: t.teamId, name: t.teamName, points: t.points, drivers: t.participants }));
        if (teamsList.length > 0) groups.push({ car_class: cls, teams: teamsList });
      }
      return groups;
    },
  });



  if (gated) {
    return (
      <div className="space-y-10">
        <ProfileCompletionGate />
      </div>
    );
  }

  return (
    <div className="space-y-10">
      {user && !isGuest && <ProfileCompletionGate />}
      {user && !isGuest && <AddressConsentBanner />}
      <header className="relative space-y-3">
        <div className="absolute right-0 top-0 flex items-center gap-1.5">
          <DonateButton size="sm" variant="primary" />
        </div>

        <div className="space-y-1 pr-32">
          <p className="text-xs font-medium uppercase tracking-[0.18em] text-primary">
            {t("home.kicker")}
          </p>
          <h1 className="text-2xl font-bold tracking-tight">{t("home.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("home.subtitle")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" className="gap-2">
                <MoreHorizontal className="h-4 w-4" /> {t("home.more")}
                {user && pendingIncidents > 0 && (
                  <span className="ml-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold leading-none text-destructive-foreground">
                    {pendingIncidents}
                  </span>
                )}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-52">
              <DropdownMenuItem asChild>
                <Link to="/ugens-overhaling"><Video className="h-4 w-4" /> Ugens Overhaling</Link>
              </DropdownMenuItem>
              {user && (
                <DropdownMenuItem asChild>
                  <Link to="/mine-protests" className="relative">
                    <MessageSquareWarning className="h-4 w-4" /> {t("home.incidents")}
                    {pendingIncidents > 0 && (
                      <span className="ml-auto flex h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold leading-none text-destructive-foreground">
                        {pendingIncidents}
                      </span>
                    )}
                  </Link>
                </DropdownMenuItem>
              )}
              <DropdownMenuItem asChild>
                <Link to="/lmu/teams"><ArrowUpRight className="h-4 w-4" /> {t("home.teams")}</Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link to="/brugere"><Users className="h-4 w-4" /> {t("home.users")}</Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <a href="https://discord.gg/bwVMAfrm55" target="_blank" rel="noopener noreferrer">
                  <MessageCircle className="h-4 w-4" /> {t("home.discord")}
                </a>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link to="/app-guide"><Smartphone className="h-4 w-4" /> {t("home.appGuide")}</Link>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      <EventCards />


      <NextEventCard />
      <PracticeDaySection />

      <NewsPostsSection />



      {(() => {
        const hasLink = !!(liveStatus?.manualEnabled && liveStatus?.manualVideoId);
        const linkedLive = !!liveStatus?.isLive && (!hasLink || liveStatus?.videoId === liveStatus?.manualVideoId);
        return linkedLive
          ? <LivestreamSection status={liveStatus} mode="live" />
          : <LivestreamSection status={liveStatus} mode="last" />;
      })()}

      {!liveStatus?.isLive && isLoading && (
        <div className="h-96 animate-pulse rounded-xl border border-border bg-card/50" />
      )}

      {!liveStatus?.isLive && !isLoading && !latest && (
        <section className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
          {t("home.emptyState")}
        </section>
      )}

      {!liveStatus?.isLive && latest && (
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-2 text-primary">
            <div className="flex items-center gap-2">
              <Trophy className="h-4 w-4" />
              <h2 className="text-xs font-semibold uppercase tracking-[0.18em]">Seneste løb</h2>
            </div>
            {isAdmin && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => hideLatest(latest)}
                className="gap-1 text-xs text-muted-foreground hover:text-destructive"
              >
                <EyeOff className="h-3.5 w-3.5" /> Skjul fra forsiden
              </Button>
            )}
          </div>
          <article className="overflow-hidden rounded-xl border border-border bg-card">
            <Link
              to="/ligaer/$leagueId"
              params={{ leagueId: latest.league_id }}
              className="group relative block aspect-[16/9] w-full overflow-hidden bg-muted transition-opacity hover:opacity-95 sm:aspect-[21/9]"
            >
              {trackImageMap ? (
                <img
                  src={trackImageMap}
                  alt={latest.track ?? latest.name}
                  className="h-full w-full object-cover"
                  loading="eager"
                />
              ) : (
                <div className="h-full w-full bg-gradient-to-br from-primary/25 via-primary/10 to-transparent" />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-card via-card/45 to-transparent" />
              <div className="absolute bottom-0 left-0 right-0 space-y-3 p-4 sm:p-6">
                <div className="flex flex-wrap gap-2">
                  <Badge variant="secondary">Afsluttet</Badge>
                  <ResultsStatusBadge confirmed={!!latest.settings?.results_confirmed} published />

                  {latest.leagues?.name && <Badge variant="outline">{latest.leagues.name}</Badge>}
                  {latest.race_date && (
                    <Badge variant="outline" className="gap-1">
                      <Calendar className="h-3 w-3" />
                      {format(new Date(latest.race_date), "dd MMM yyyy")}
                    </Badge>
                  )}
                </div>
                <div>
                  <h2 className="text-xl font-bold tracking-tight sm:text-3xl">{latest.name}</h2>
                  {latest.track && (
                    <p className="mt-1 flex items-center gap-1 text-sm text-muted-foreground">
                      <MapPin className="h-3.5 w-3.5" />
                      {latest.track}
                      {latest.layout ? ` · ${latest.layout}` : ""}
                    </p>
                  )}
                </div>
                <p className="text-xs font-medium text-primary">Se ligaside →</p>
              </div>
            </Link>

            <div className="space-y-5 p-4 sm:p-6">
              {groupedResults.map((group) => {
                return (
                <div key={group.key} className="space-y-3 rounded-md border border-border p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold">{group.label}</h3>
                    {group.winner && (
                      <Badge className="gap-1">
                        <Trophy className="h-3 w-3" />
                        {group.winner.driver_name}
                      </Badge>
                    )}
                  </div>
                  <ol className="grid gap-2 sm:grid-cols-3">
                    {group.top.map((row) => {
                      const pos = Number(row.class_position);
                      const medal =
                        pos === 1
                          ? "bg-amber-400/20 text-amber-700 ring-1 ring-amber-400/40 dark:text-amber-300"
                          : pos === 2
                          ? "bg-slate-300/30 text-slate-700 ring-1 ring-slate-400/40 dark:text-slate-200"
                          : pos === 3
                          ? "bg-orange-500/15 text-orange-700 ring-1 ring-orange-500/30 dark:text-orange-300"
                          : "bg-background";
                      return (
                        <li
                          key={`${group.key}-${row.class_position}-${row.driver_name}`}
                          className="flex items-center gap-2 rounded-md bg-muted/50 px-3 py-2 text-sm"
                        >
                          <span className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded font-semibold tabular-nums ${medal}`}>
                            {row.class_position}
                          </span>
                          <UserAvatarOnly userId={row.user_id ?? null} fallbackName={row.driver_name} size="sm" />
                          <span className="min-w-0 flex-1 truncate font-medium">
                            {row.driver_name}
                          </span>
                          <span className="ml-auto shrink-0 text-xs tabular-nums text-muted-foreground">
                            {Math.max(0, (row.points ?? 0) - Math.max(0, row.penalty_points ?? 0))} p
                          </span>
                        </li>

                      );
                    })}
                  </ol>

                </div>
                );
              })}

              {(latestTeamStandings ?? []).map((tg) => (
                <div key={`teams-${tg.car_class}`} className="space-y-3 rounded-md border border-border p-3">
                  <div className="flex items-center gap-2">
                    <Users className="h-4 w-4 text-primary" />
                    <h3 className="text-sm font-semibold">Team-stilling · {tg.car_class}</h3>
                  </div>
                  <ol className="grid gap-2 sm:grid-cols-3">
                    {tg.teams.map((tm, i) => {
                      const pos = i + 1;
                      const medal =
                        pos === 1
                          ? "bg-amber-400/20 text-amber-700 ring-1 ring-amber-400/40 dark:text-amber-300"
                          : pos === 2
                          ? "bg-slate-300/30 text-slate-700 ring-1 ring-slate-400/40 dark:text-slate-200"
                          : "bg-orange-500/15 text-orange-700 ring-1 ring-orange-500/30 dark:text-orange-300";
                      return (
                        <li
                          key={tm.teamId}
                          className="flex items-center gap-2 rounded-md bg-muted/50 px-3 py-2 text-sm"
                        >
                          <span className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded font-semibold tabular-nums ${medal}`}>
                            {pos}
                          </span>
                          <TeamAvatarOnly teamId={tm.teamId} fallbackName={tm.name} size="sm" />
                          <span className="min-w-0 flex-1 truncate font-medium">{tm.name}</span>
                          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                            {tm.points} p
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                </div>
              ))}
            </div>
          </article>
        </section>
      )}





    </div>
  );
}

function groupTopThree(results: ResultRow[]) {
  // Gruppér pr. bilklasse — og pr. kategori (Pro/Am) når klassen er opdelt
  const byClass = new Map<string, ResultRow[]>();
  for (const r of results) {
    if (r.dns || r.dnf || !r.driver_name) continue;
    const cls = r.car_class ?? "Ukendt klasse";
    (byClass.get(cls) ?? byClass.set(cls, []).get(cls)!).push(r);
  }
  const groups: { key: string; cls: string; label: string; top: ResultRow[]; winner: ResultRow | undefined }[] = [];
  for (const [cls, rows] of byClass) {
    const cats = Array.from(new Set(rows.map((r) => r.driver_category).filter(Boolean) as string[]))
      .sort(compareCategories);
    const subgroups =
      cats.length > 1
        ? cats.map((cat) => ({
            key: `${cls} · ${cat}`,
            label: `${cls} · ${cat}`,
            rows: rows.filter((r) => r.driver_category === cat),
          }))
        : [{ key: cls, label: cls, rows }];
    for (const sg of subgroups) {
      const top = sg.rows
        .filter((r) => Number(r.class_position) > 0)
        .sort((a, b) => Number(a.class_position) - Number(b.class_position))
        .slice(0, 3);
      if (top.length > 0) groups.push({ key: sg.key, cls, label: sg.label, top, winner: top[0] });
    }
  }
  return groups;
}

type NewsPost = {
  id: string;
  title: string;
  body: string | null;
  image_path: string | null;
  expires_at: string;
};

function NewsPostsSection() {
  const { data: posts } = useQuery({
    queryKey: ["home-news-posts"],
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("news_posts")
        .select("id,title,body,image_path,expires_at")
        .gt("expires_at", new Date().toISOString())
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as NewsPost[];
    },
  });

  const imagePaths = (posts ?? []).map((p) => p.image_path).filter((p): p is string => !!p);

  const { data: imageMap } = useQuery({
    queryKey: ["home-news-images", imagePaths.sort().join(",")],
    enabled: imagePaths.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase.storage
        .from("news-images")
        .createSignedUrls(imagePaths, 60 * 60 * 24 * 7);
      if (error) throw error;
      const m: Record<string, string> = {};
      data?.forEach((d) => {
        if (d.path && d.signedUrl) m[d.path] = d.signedUrl;
      });
      return m;
    },
  });

  if (!posts || posts.length === 0) return null;

  return (
    <section className="space-y-4">
      {posts.map((post) => {
        return (
          <article
            key={post.id}
            className="overflow-hidden rounded-xl border border-primary/30 bg-card"
          >
            <div className="space-y-3 p-4 sm:p-6">
              <p className="text-xs font-medium uppercase tracking-[0.18em] text-primary">Nyhed</p>
              <h2 className="text-xl font-bold tracking-tight sm:text-2xl">{post.title}</h2>
              {post.body && (
                <>
                  <div
                    className="prose-news text-sm text-foreground/90 line-clamp-3"
                    dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(post.body) }}
                  />
                  <Link
                    to="/nyheder"
                    hash={`post-${post.id}`}
                    className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                  >
                    <ChevronDown className="h-3.5 w-3.5" /> Se mere...
                  </Link>
                </>
              )}
            </div>
            {post.image_path && imageMap?.[post.image_path] && (
              <div className="relative max-h-64 w-full overflow-hidden">
                <img
                  src={imageMap[post.image_path]}
                  alt={post.title}
                  className="h-full w-full object-cover"
                  loading="lazy"
                />
              </div>
            )}
          </article>
        );
      })}
    </section>
  );
}

function ProfileCompletionGate() {
  const { user } = useAuth();
  const { data: status } = useQuery({
    queryKey: ["onboarding-status", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const [{ data: profile }, { data: priv }] = await Promise.all([
        supabase.from("profiles").select("display_name, lmu_name, accepts_danish, media_consent").eq("id", user!.id).maybeSingle(),
        (supabase as unknown as { from: (t: string) => any }).from("profiles_private")
          .select("discord_user_id, address, postal_code, city").eq("user_id", user!.id).maybeSingle(),
      ]);
      const p = (priv ?? {}) as any;
      const pr = (profile ?? {}) as any;
      const email = (user?.email ?? "").trim();
      const hasRealEmail = !!email && !email.endsWith("@no-email.lmudanmark.dk");
      const complete = !!p.discord_user_id
        && !!(pr.lmu_name ?? "").trim()
        && !!(pr.display_name ?? "").trim()
        && hasRealEmail
        && pr.accepts_danish === true
        && pr.media_consent === true;
      return { complete };
    },
  });
  if (!status || status.complete) return null;
  return (
    <section className="rounded-2xl border-2 border-destructive/50 bg-destructive p-6 text-destructive-foreground shadow-lg sm:p-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <h2 className="text-xl font-bold tracking-tight sm:text-2xl">
            Udfyld og færdiggør din profil for at fortsætte
          </h2>
          <p className="text-sm text-destructive-foreground/80">
            Du skal udfylde alle felter på din profil, før du kan bruge platformen fuldt ud.
          </p>
        </div>
        <Button asChild size="lg" variant="secondary" className="shrink-0 font-semibold">
          <Link to="/profil">Gå til min profil</Link>
        </Button>
      </div>
    </section>
  );
}

function OvertakingWinnerSection() {
  // Sidste afsluttede uge = for én uge siden (mandag).
  const lastWeek = shiftWeek(getCurrentWeekStartISO(), -1);

  const { data: clips = [] } = useQuery({
    queryKey: ["home-overtaking-clips", lastWeek],
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("overtaking_clips")
        .select("id,user_id,youtube_id,title,week_start")
        .eq("week_start", lastWeek);
      if (error) throw error;
      return (data ?? []) as Array<{ id: string; user_id: string; youtube_id: string; title: string | null; week_start: string }>;
    },
  });

  const clipIds = clips.map((c) => c.id);

  const { data: votes = [] } = useQuery({
    queryKey: ["home-overtaking-vote-counts", lastWeek, clipIds.join(",")],
    enabled: clipIds.length > 0,
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc("overtaking_vote_counts", { _clip_ids: clipIds });
      if (error) throw error;
      return (data ?? []) as Array<{ clip_id: string; votes: number }>;
    },
  });

  const winner = (() => {
    if (clips.length === 0) return null;
    const counts = new Map<string, number>();
    votes.forEach((v) => counts.set(v.clip_id, Number(v.votes) || 0));
    let best: (typeof clips)[number] | null = null;
    let bestCount = 0;
    for (const c of clips) {
      const n = counts.get(c.id) ?? 0;
      if (n > bestCount) { best = c; bestCount = n; }
    }
    return best && bestCount > 0 ? { clip: best, votes: bestCount } : null;
  })();

  const { data: profile } = useQuery({
    queryKey: ["home-overtaking-winner-profile", winner?.clip.user_id],
    enabled: !!winner,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("profiles").select("id,display_name,lmu_name").eq("id", winner!.clip.user_id).maybeSingle();
      if (error) throw error;
      return data as { id: string; display_name: string | null; lmu_name: string | null } | null;
    },
  });

  if (!winner) return null;

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-2 text-primary">
        <div className="flex items-center gap-2">
          <Video className="h-4 w-4" />
          <h2 className="text-xs font-semibold uppercase tracking-[0.18em]">Ugens Overhaling</h2>
        </div>
        <Link
          to="/ugens-overhaling"
          className="text-xs font-medium text-primary hover:underline"
        >
          Se alle klip →
        </Link>
      </div>
      <article className="overflow-hidden rounded-xl border border-amber-400/40 bg-card">
        <div className="aspect-video w-full bg-muted">
          <iframe
            src={youtubeEmbedUrl(winner.clip.youtube_id)}
            title={winner.clip.title ?? "Ugens Overhaling"}
            className="h-full w-full"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
            loading="lazy"
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="flex items-center gap-3">
            <UserAvatarOnly userId={winner.clip.user_id} fallbackName={profile?.display_name ?? "Kører"} size="md" />
            <div>
              <p className="text-sm font-semibold">{profile?.display_name ?? profile?.lmu_name ?? "Kører"}</p>
              <p className="text-xs text-muted-foreground">{weekLabel(lastWeek)}</p>
            </div>
          </div>
          <Badge className="gap-1"><Trophy className="h-3 w-3" /> {winner.votes} stemmer</Badge>
        </div>
      </article>
    </section>
  );
}

function NextEventCard() {
  const { user: nextUser } = useAuth();
  const { data: next } = useQuery({
    queryKey: ["home-next-event", nextUser?.id ?? "anon"],
    refetchInterval: 5 * 60_000,
    queryFn: async () => {
      const cutoff = Date.now() - 6 * 60 * 60_000;
      const nowIso = new Date(cutoff).toISOString();
      const { data, error } = await supabase
        .from("divisions")
        .select("id,league_id,name,track,layout,track_mode,tba_reveal_at,poll_options,poll_opens_at,poll_closes_at,race_date,am_race_date,settings,leagues(name,briefing_required,server_setup)")
        .or(`race_date.gte.${nowIso},am_race_date.gte.${nowIso}`)
        .order("race_date", { ascending: true })
        .limit(20);
      if (error) throw error;
      const rows = (data ?? []).filter((d: any) => !d.settings?.hidden_from_home);
      const leagueIds = Array.from(new Set(rows.map((d: any) => d.league_id)));
      let myEntries: { league_id: string | null; division_id: string | null; car_class: string | null; driver_category: string | null }[] = [];
      if (nextUser && leagueIds.length) {
        const { data: ents } = await supabase.from("entries").select("league_id,division_id,car_class,driver_category")
          .eq("user_id", nextUser.id).is("withdrawn_at", null).eq("waitlist", false).in("league_id", leagueIds);
        myEntries = ents ?? [];
      }
      // Each division gets the start time that applies to this driver (their class's server).
      const personal = rows.flatMap((d: any) => {
        const setup = parseServerSetup(d.leagues?.server_setup);
        const entries = myEntries.filter(e => e.league_id === d.league_id && (!e.division_id || e.division_id === d.id));
        const split = hasSplitDates(d);
        const keys: ServerKey[] = entries.length ? [...new Set(entries.map(e => serverForClass(setup,e.car_class,e.driver_category)))] : split ? ["server1", "server2"] : ["server1"];
        return keys.map((k) => {
          const other: ServerKey = k === "server1" ? "server2" : "server1";
          return {
            ...d,
            race_date: raceDateFor(d, k),
            server_key: k,
            server_label: serverName(setup,k),
            _server: serverName(setup, k),
            _mine: entries.length > 0,
            _other: split ? { name: serverName(setup, other), date: raceDateFor(d, other) } : null,
          };
        });
      }).filter((d: any) => d.race_date && Date.parse(d.race_date) >= cutoff)
        .sort((a: any, b: any) => Date.parse(a.race_date) - Date.parse(b.race_date));
      return personal[0] ?? null;
    },
  });

  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);

  if (!next?.race_date) return null;

  const raceMs = new Date(next.race_date).getTime();
  if (raceMs - nowTick <= 12 * 60 * 60_000) {
    return (
      <div className="space-y-3">
        <RaceDaySection next={next} />
        <DriverBox leagueId={next.league_id} />
      </div>
    );
  }

  const eventDate = new Date(next.race_date);
  const diffMs = eventDate.getTime() - nowTick;
  const totalMin = Math.max(0, Math.floor(diffMs / 60_000));
  const days = Math.floor(totalMin / (60 * 24));
  const hours = Math.floor((totalMin % (60 * 24)) / 60);
  const mins = totalMin % 60;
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
    <div className="space-y-3">
    <section>
      <Link
        to="/ligaer/$leagueId"
        params={{ leagueId: next.league_id }}
        className="group relative block overflow-hidden rounded-xl border border-primary/30 bg-card p-3 transition hover:border-primary"
      >
        {/* checker stripe */}
        <div
          className="absolute inset-y-0 left-0 w-1.5 opacity-90"
          style={{
            backgroundImage:
              "repeating-linear-gradient(0deg, hsl(var(--foreground)) 0 6px, transparent 6px 12px), repeating-linear-gradient(90deg, hsl(var(--foreground)) 0 6px, transparent 6px 12px)",
            backgroundSize: "6px 12px, 12px 6px",
          }}
          aria-hidden
        />
        {/* speed glow */}
        <div
          className="pointer-events-none absolute -right-10 -top-10 h-32 w-32 rounded-full bg-primary/20 blur-3xl transition group-hover:bg-primary/30"
          aria-hidden
        />

        <div className="relative pl-3">
          <div className="flex items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.22em] text-primary">
              <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-primary shadow-[0_0_8px_hsl(var(--primary))]" />
              På gridden
            </p>
            <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
              {dateStr} · {timeStr}
            </p>
          </div>

          <h2 className="mt-1.5 text-base font-black tracking-tight sm:text-lg">
            {next.leagues?.name ? `${next.leagues.name} — ` : ""}{next.name}
          </h2>

          {trackLabel(next) && (
            <p className="mt-0.5 flex items-center gap-1 truncate text-[11px] text-muted-foreground">
              <MapPin className="h-3 w-3" />
              {trackLabel(next)}
            </p>
          )}
          {next._server && (
            <p className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-primary">
              {next._mine ? "Dit løb · " : ""}{next._server}
            </p>
          )}

          <div className="mt-3 flex items-center justify-between gap-3 rounded-lg border border-primary/20 bg-background/40 px-3 py-2">
            <div className="flex items-center gap-3 sm:gap-4">
              <Unit v={days} label="dg" />
              <span className="font-mono text-lg font-bold text-primary/40">:</span>
              <Unit v={hours} label="tm" />
              <span className="font-mono text-lg font-bold text-primary/40">:</span>
              <Unit v={mins} label="min" />
            </div>
            <span className="hidden items-center gap-1 text-xs font-semibold text-primary transition group-hover:translate-x-0.5 sm:inline-flex">
              Se liga <ArrowUpRight className="h-3.5 w-3.5" />
            </span>
          </div>
          {next._other?.date && (
            <p className="mt-2 text-[11px] text-muted-foreground">
              {next._other.name} kører {new Date(next._other.date).toLocaleDateString("da-DK", { weekday: "long", day: "numeric", month: "short" })} kl. {new Date(next._other.date).toLocaleTimeString("da-DK", { hour: "2-digit", minute: "2-digit" })}
            </p>
          )}
        </div>
      </Link>
    </section>
    <DriverBox leagueId={next.league_id} />
    </div>
  );
}

function RaceDaySection({ next }: { next: any }) {
  const { user, isAdmin, isSteward } = useAuth();
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const { data: myApproved } = useQuery({
    queryKey: ["home-raceday-approved", user?.id ?? "anon"],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("approved")
        .eq("id", user!.id)
        .maybeSingle();
      if (error) throw error;
      return !!data?.approved;
    },
  });

  const canSeeLobby = !!user && (myApproved || isAdmin || isSteward);
  const { data: lobby } = useQuery({
    queryKey: ["home-raceday-lobby", next.id, user?.id ?? "anon"],
    enabled: canSeeLobby,
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_division_lobby", { _division_id: next.id });
      if (error) throw error;
      const row = Array.isArray(data) ? data[0] ?? null : null;
      return (row ?? null) as {
        lobby_code: string | null;
        lobby_password: string | null;
        server_name: string | null;
        am_lobby_code: string | null;
        am_lobby_password: string | null;
        am_server_name: string | null;
      } | null;
    },
  });

  const eventDate = new Date(next.race_date);
  const diffMs = eventDate.getTime() - nowTick;
  const started = diffMs <= 0;
  const totalSec = Math.max(0, Math.floor(diffMs / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const timeStr = eventDate.toLocaleTimeString("da-DK", { hour: "2-digit", minute: "2-digit" });

  const briefingOpenMin =
    ((next.settings as any)?.event_settings?.briefing_open_minutes_before as number | undefined) ?? 30;
  const showBriefing = !!user && (next.leagues as any)?.briefing_required !== false;
  const setup = parseServerSetup(next.leagues?.server_setup);

  const hasPro = !!(lobby?.lobby_code || lobby?.lobby_password || lobby?.server_name);
  const hasAm = !!(lobby?.am_lobby_code || lobby?.am_lobby_password || lobby?.am_server_name);
  const lobbyRow = (label: string, value: string) => (
    <div className="flex items-center justify-between gap-3 rounded border border-border bg-background/60 px-3 py-1.5">
      <span className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</span>
      <span className="font-mono text-xs font-semibold sm:text-sm">{value}</span>
    </div>
  );

  const CdUnit = ({ v, label }: { v: number; label: string }) => (
    <div className="flex flex-col items-center">
      <span className="font-mono text-2xl font-bold tabular-nums leading-none text-primary sm:text-3xl">
        {String(v).padStart(2, "0")}
      </span>
      <span className="mt-1 text-[9px] uppercase tracking-[0.15em] text-muted-foreground">{label}</span>
    </div>
  );

  return (
    <section>
      <div className="relative overflow-hidden rounded-xl border-2 border-primary bg-card p-3 shadow-[0_0_30px_-10px_hsl(var(--primary)/0.5)] sm:p-4">
        {/* checker stripe */}
        <div
          className="absolute inset-y-0 left-0 w-1.5 opacity-90"
          style={{
            backgroundImage:
              "repeating-linear-gradient(0deg, hsl(var(--foreground)) 0 6px, transparent 6px 12px), repeating-linear-gradient(90deg, hsl(var(--foreground)) 0 6px, transparent 6px 12px)",
            backgroundSize: "6px 12px, 12px 6px",
          }}
          aria-hidden
        />
        {/* speed glow */}
        <div
          className="pointer-events-none absolute -right-10 -top-10 h-32 w-32 rounded-full bg-primary/25 blur-3xl"
          aria-hidden
        />

        <div className="relative pl-3">
          <div className="flex items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.22em] text-primary">
              <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-primary shadow-[0_0_8px_hsl(var(--primary))]" />
              Løbsdag
            </p>
            <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
              Start kl. {timeStr}
            </p>
          </div>

          <h2 className="mt-1.5 text-base font-black tracking-tight sm:text-lg">
            {next.leagues?.name ? `${next.leagues.name} — ` : ""}{next.name}
          </h2>

          {trackLabel(next) && (
            <p className="mt-0.5 flex items-center gap-1 truncate text-[11px] text-muted-foreground">
              <MapPin className="h-3 w-3" />
              {trackLabel(next)}
            </p>
          )}

          <div className="mt-3 flex items-center justify-center gap-3 rounded-lg border border-primary/20 bg-background/40 px-3 py-2.5 sm:gap-4">
            {started ? (
              <span className="flex items-center gap-2 py-1 text-sm font-bold text-primary">
                <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-primary shadow-[0_0_8px_hsl(var(--primary))]" />
                Løbet er i gang — held og lykke!
              </span>
            ) : (
              <>
                <CdUnit v={hrs} label="tm" />
                <span className="font-mono text-xl font-bold text-primary/40">:</span>
                <CdUnit v={mins} label="min" />
                <span className="font-mono text-xl font-bold text-primary/40">:</span>
                <CdUnit v={secs} label="sek" />
              </>
            )}
          </div>

          {showBriefing && (
            <div className="mt-3">
              <ClientOnly fallback={null}>
                <Suspense fallback={null}>
                  <DriversBriefing
                    serverKey={next.server_key ?? "server1"}
                    serverLabel={next.server_label ?? parseServerSetup(next.leagues?.server_setup).server1_name}
                    divisionId={next.id}
                    raceDate={next.race_date}
                    briefingOpenMinutesBefore={briefingOpenMin}
                  />
                </Suspense>
              </ClientOnly>
            </div>
          )}

          {canSeeLobby && (hasPro || hasAm) && (
            <div className="mt-3 space-y-2 rounded-lg border border-border bg-background/40 p-3">
              <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-primary">
                <KeyRound className="h-3 w-3" /> Lobby info
              </p>
              {hasPro && (
                <div className="space-y-1.5">
                  {hasAm && (
                    <p className="text-[10px] font-semibold tracking-wide text-primary">{serverName(setup, "server1")}</p>
                  )}
                  {lobby?.server_name && lobbyRow("Server navn", lobby.server_name)}
                  {lobby?.lobby_code && lobbyRow("Lobby code", lobby.lobby_code)}
                  {lobby?.lobby_password && lobbyRow("Password", lobby.lobby_password)}
                </div>
              )}
              {hasAm && (
                <div className="space-y-1.5">
                  <p className="text-[10px] font-semibold tracking-wide text-primary">{serverName(setup, "server2")}</p>
                  {lobby?.am_server_name && lobbyRow("Server navn", lobby.am_server_name)}
                  {lobby?.am_lobby_code && lobbyRow("Lobby code", lobby.am_lobby_code)}
                  {lobby?.am_lobby_password && lobbyRow("Password", lobby.am_lobby_password)}
                </div>
              )}
            </div>
          )}

          <div className="mt-3">
            <Button asChild variant="outline" size="sm" className="w-full gap-1.5">
              <Link
                to="/ligaer/$leagueId/afdeling/$divisionId"
                params={{ leagueId: next.league_id, divisionId: next.id }}
              >
                Se afdeling — deltagere, afbud & protester <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}





