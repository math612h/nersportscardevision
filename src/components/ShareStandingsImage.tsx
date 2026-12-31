import { parseServerSetup, raceDateForResult } from "@/lib/league-servers";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Image as ImageIcon, Download, Copy, Share2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { aggregateStandings, compareStandings, type StandingsEntry } from "@/lib/league-standings";
import { sortClassCategoryKeys } from "@/lib/driver-categories";
import { classDisplayNameFor, type ClassDisplayConfig } from "@/lib/class-display";
import { computeTeamRacePoints } from "@/lib/team-points";
import { shareStandingsScope } from "@/lib/share-standings-scope";
import logoAsset from "@/assets/lmu-logo.png.asset.json";

type Row = { pos: number; name: string; number: number | null; team: string | null; points: number; logo?: string | null };

// Billedets farver (tegnes på canvas, ikke i app-temaet).
const C = {
  bg1: "#06121f", bg2: "#0b2238", accent: "#38bdf8", text: "#f1f5f9", muted: "#94a3b8",
  row: "rgba(255,255,255,0.04)", gold: "#f5c542", silver: "#cbd5e1", bronze: "#d08a4a",
};
const MEDAL = [C.gold, C.silver, C.bronze];

function loadImage(src: string) {
  return new Promise<HTMLImageElement | null>((res) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => res(img);
    img.onerror = () => res(null);
    img.src = src;
  });
}

function fit(ctx: CanvasRenderingContext2D, s: string, max: number) {
  if (ctx.measureText(s).width <= max) return s;
  let t = s;
  while (t.length > 1 && ctx.measureText(t + "…").width > max) t = t.slice(0, -1);
  return t + "…";
}

async function drawStandings(canvas: HTMLCanvasElement, opts: { league: string; classLabel: string; subtitle: string; rows: Row[]; teams?: boolean; perDivision?: boolean }) {
  const W = 1080, PAD = 60, HEAD = 370, ROW = 72, FOOT = 110;
  const H = HEAD + Math.max(1, opts.rows.length) * ROW + FOOT;
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, C.bg2); g.addColorStop(1, C.bg1);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // diagonale racerstriber
  ctx.save(); ctx.globalAlpha = 0.08; ctx.fillStyle = C.accent;
  for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.moveTo(W - 380 + i * 70, 0); ctx.lineTo(W - 340 + i * 70, 0); ctx.lineTo(W - 640 + i * 70, H); ctx.lineTo(W - 680 + i * 70, H); ctx.fill(); }
  ctx.restore();
  ctx.fillStyle = C.accent; ctx.fillRect(0, 0, W, 8);

  const logo = await loadImage((logoAsset as any).url);
  if (logo) { const h = 90, w = (logo.width / logo.height) * h; ctx.drawImage(logo, PAD, 44, w, h); }
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = C.muted; ctx.font = "600 22px system-ui, sans-serif";
  ctx.textAlign = "right"; ctx.fillText("LMU DANMARK", W - PAD, 80);
  ctx.fillText(fit(ctx, opts.league.toUpperCase(), 520), W - PAD, 112);
  ctx.textAlign = "left";
  ctx.fillStyle = C.muted; ctx.font = "700 24px system-ui, sans-serif";
  ctx.fillText(opts.perDivision ? (opts.teams ? "AFDELINGENS TEAMSTILLING" : "AFDELINGENS RESULTATER") : opts.teams ? "TEAMSTILLING" : "MESTERSKABSSTILLING", PAD, 200);
  // tydelig klasse-badge
  ctx.font = "900 64px system-ui, sans-serif";
  const classLabel = fit(ctx, opts.classLabel, W - PAD * 2 - 44);
  const cw = ctx.measureText(classLabel).width;
  ctx.fillStyle = C.accent; ctx.beginPath(); ctx.roundRect(PAD - 4, 214, cw + 44, 84, 14); ctx.fill();
  ctx.fillStyle = C.bg1; ctx.fillText(classLabel, PAD + 18, 280);
  ctx.fillStyle = C.muted; ctx.font = "500 22px system-ui, sans-serif";
  ctx.fillText(fit(ctx, opts.subtitle, W - PAD * 2), PAD, 334);

  // kolonner
  const xPos = PAD + 40, xName = PAD + 110, xTeam = 600, xPts = W - PAD - 20;
  ctx.fillStyle = C.muted; ctx.font = "700 16px system-ui, sans-serif";
  ctx.fillText("POS", PAD + 18, HEAD - 6); ctx.fillText(opts.teams ? "TEAM" : "KØRER", xName, HEAD - 6); if (!opts.teams) ctx.fillText("TEAM", xTeam, HEAD - 6);
  const logos = await Promise.all(opts.rows.map((r) => (r.logo ? loadImage(r.logo) : Promise.resolve(null))));
  ctx.textAlign = "right"; ctx.fillText("POINT", xPts, HEAD - 6); ctx.textAlign = "left";

  opts.rows.forEach((r, i) => {
    const y = HEAD + 8 + i * ROW;
    const top3 = r.pos <= 3;
    ctx.fillStyle = top3 ? `${MEDAL[r.pos - 1]}22` : i % 2 ? "transparent" : C.row;
    ctx.beginPath(); ctx.roundRect(PAD, y, W - PAD * 2, ROW - 8, 10); ctx.fill();
    const cy = y + (ROW - 8) / 2;
    if (top3) {
      const col = MEDAL[r.pos - 1];
      ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(xPos - 12, cy - 30); ctx.lineTo(xPos - 4, cy - 14); ctx.lineTo(xPos + 4, cy - 14); ctx.lineTo(xPos + 12, cy - 30); ctx.fill();
      ctx.beginPath(); ctx.arc(xPos, cy + 3, 19, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = C.bg1; ctx.font = "900 22px system-ui, sans-serif"; ctx.textAlign = "center";
      ctx.fillText(String(r.pos), xPos, cy + 11); ctx.textAlign = "left";
    } else {
      ctx.fillStyle = C.text; ctx.font = "800 26px system-ui, sans-serif"; ctx.textAlign = "center";
      ctx.fillText(String(r.pos), xPos, cy + 9); ctx.textAlign = "left";
    }
    if (opts.teams) {
      const L = 48, lx = xName, ly = cy - L / 2;
      ctx.save(); ctx.beginPath(); ctx.roundRect(lx, ly, L, L, 8); ctx.fillStyle = "rgba(255,255,255,0.08)"; ctx.fill(); ctx.clip();
      const img = logos[i];
      if (img) { const sc = Math.min(L / img.width, L / img.height); const w = img.width * sc, h = img.height * sc; ctx.drawImage(img, lx + (L - w) / 2, ly + (L - h) / 2, w, h); }
      else { ctx.fillStyle = C.muted; ctx.font = "800 22px system-ui, sans-serif"; ctx.textAlign = "center"; ctx.fillText(r.name.slice(0, 1).toUpperCase(), lx + L / 2, cy + 8); ctx.textAlign = "left"; }
      ctx.restore();
      ctx.fillStyle = C.text; ctx.font = `${top3 ? 800 : 600} 28px system-ui, sans-serif`;
      ctx.fillText(fit(ctx, r.name, xPts - lx - L - 140), lx + L + 20, cy + 10);
      ctx.fillStyle = top3 ? MEDAL[r.pos - 1] : C.text; ctx.font = "900 28px system-ui, sans-serif"; ctx.textAlign = "right";
      ctx.fillText(String(r.points), xPts, cy + 10); ctx.textAlign = "left";
      return;
    }
    ctx.fillStyle = C.text; ctx.font = `${top3 ? 800 : 600} 26px system-ui, sans-serif`;
    const num = r.number != null ? `#${r.number} ` : "";
    ctx.fillText(fit(ctx, num + r.name, xTeam - xName - 20), xName, cy + 9);
    ctx.fillStyle = C.muted; ctx.font = "500 22px system-ui, sans-serif";
    ctx.fillText(fit(ctx, r.team ?? "—", xPts - xTeam - 120), xTeam, cy + 8);
    ctx.fillStyle = top3 ? MEDAL[r.pos - 1] : C.text; ctx.font = "900 28px system-ui, sans-serif"; ctx.textAlign = "right";
    ctx.fillText(String(r.points), xPts, cy + 10); ctx.textAlign = "left";
  });
  if (opts.rows.length === 0) { ctx.fillStyle = C.muted; ctx.font = "500 24px system-ui"; ctx.fillText("Ingen resultater endnu.", PAD, HEAD + 50); }

  ctx.fillStyle = C.accent; ctx.fillRect(PAD, H - FOOT + 30, W - PAD * 2, 2);
  ctx.fillStyle = C.muted; ctx.font = "600 20px system-ui, sans-serif";
  ctx.fillText("lmudanmark.dk", PAD, H - 40);
  ctx.textAlign = "right"; ctx.fillText(new Date().toLocaleDateString("da-DK", { day: "numeric", month: "long", year: "numeric" }), W - PAD, H - 40); ctx.textAlign = "left";
}

export function ShareStandingsImageButton({ leagueId }: { leagueId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <ImageIcon className="h-3 w-3 mr-1" /> Del stilling som billede
      </Button>
      {open && <ShareDialog leagueId={leagueId} onClose={() => setOpen(false)} />}
    </>
  );
}

function ShareDialog({ leagueId, onClose }: { leagueId: string; onClose: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [cls, setCls] = useState("");
  const [divisionId, setDivisionId] = useState("");
  const [blob, setBlob] = useState<Blob | null>(null);

  const { data } = useQuery({
    queryKey: ["share-standings", leagueId],
    queryFn: async () => {
      const [{ data: league }, { data: divisions }, { data: entries }] = await Promise.all([
        supabase.from("leagues").select("name,points_system,class_configs,server_setup,separate_division_standings").eq("id", leagueId).single(),
        supabase.from("divisions").select("id,name,settings,race_date,am_race_date").eq("league_id", leagueId).order("sort_order", { ascending: true, nullsFirst: false }).order("race_date", { ascending: true, nullsFirst: false }),
        supabase.from("entries").select("user_id,car_class,driver_category,car_number,team_id,withdrawn_at,division_id").eq("league_id", leagueId),
      ]);
      const teamIds = Array.from(new Set((entries ?? []).map((e: any) => e.team_id).filter(Boolean)));
      const [{ data: teams }, { data: teamEntries }] = await Promise.all([
        teamIds.length ? supabase.from("teams").select("id,name").in("id", teamIds) : Promise.resolve({ data: [] as any[] }),
        (supabase as any).from("league_team_entries")
          .select("team_id, car_class, teams:team_id(id, name, logo_url), league_team_lineup(user_id, status, effective_from, effective_until)")
          .eq("league_id", leagueId).eq("status", "confirmed"),
      ]);
      const logoPaths = Array.from(new Set(((teamEntries ?? []) as any[]).map((e) => e.teams?.logo_url).filter(Boolean))) as string[];
      const logoUrls: Record<string, string> = {};
      await Promise.all(logoPaths.map(async (path) => {
        const { data: s } = await supabase.storage.from("team-logos").createSignedUrl(path, 3600);
        if (s?.signedUrl) logoUrls[path] = s.signedUrl;
      }));
      return { league, divisions: divisions ?? [], entries: (entries ?? []) as any[], teams: Object.fromEntries((teams ?? []).map((t: any) => [t.id, t.name])) as Record<string, string>, teamEntries: (teamEntries ?? []) as any[], logoUrls };
    },
  });

  const computed = useMemo(() => {
    if (!data) return null;
    const separate = !!data.league?.separate_division_standings;
    const scope = shareStandingsScope(data.divisions, separate, divisionId, (data.league?.points_system as any)?.drop_rounds ?? 0);
    const { completed, drop } = scope;
    // En enkelt afdelings kategorier og numre følger dens gemte resultater, ikke senere tilmeldingsændringer.
    const all = aggregateStandings(completed, separate ? [] : data.entries as StandingsEntry[], drop);
    const cur = new Map<string, any>();
    for (const e of data.entries) if (!e.division_id && (!cur.has(`${e.user_id}|${e.car_class}`) || !e.withdrawn_at)) cur.set(`${e.user_id}|${e.car_class}`, e);
    const groups = new Map<string, Row[]>();
    const keys = sortClassCategoryKeys(Array.from(new Set(all.map((r) => `${r.car_class}|${r.driver_category}`))).sort(), "|");
    for (const k of keys) {
      const rows = all.filter((r) => `${r.car_class}|${r.driver_category}` === k).sort(compareStandings);
      groups.set(k, rows.map((r, i) => {
        const e = r.user_id ? cur.get(`${r.user_id}|${r.car_class}`) : undefined;
        return { pos: i + 1, name: r.driver_name, number: separate ? r.car_number : e?.car_number ?? r.car_number, team: e?.team_id ? data.teams[e.team_id] ?? null : null, points: r.total };
      }));
    }
    // Team-stillinger pr. klasse (samme regler som ligasiden: median-placering, min. 2 lineup-kørere, drop-runder).
    const pts = (data.league?.points_system as any)?.points_per_position;
    const pointsPerPosition = Array.isArray(pts) ? pts.map((n: any) => Number(n) || 0) : [];
    const infos = data.teamEntries.flatMap((e: any) => {
      const acc = ((e.league_team_lineup ?? []) as any[]).filter((l) => l.status === "accepted");
      if (acc.length < 2) return [];
      return [{ teamId: e.team_id, teamName: e.teams?.name ?? "Team", logo: e.teams?.logo_url ? data.logoUrls[e.teams.logo_url] ?? null : null, carClass: e.car_class,
        userIds: new Set(acc.map((l) => l.user_id as string)),
        effectiveFrom: new Map(acc.map((l) => [l.user_id as string, l.effective_from ?? null])),
        effectiveUntil: new Map(acc.map((l) => [l.user_id as string, l.effective_until ?? null])) }];
    });
    const tAgg = new Map<string, { info: any; rounds: Record<string, { points: number; rank: number }>; total: number }>();
    for (const t of infos) tAgg.set(`${t.carClass}|${t.teamId}`, { info: t, rounds: {}, total: 0 });
    for (const d of completed as any[]) {
      const ranked = computeTeamRacePoints({ results: d.settings?.results ?? [], teams: infos as any, pointsPerPosition, raceDate: d.race_date ?? null, raceDateForRow: row => raceDateForResult(parseServerSetup(data.league?.server_setup), d, row) });
      for (const [c, list] of ranked.entries()) for (const t of list) {
        if (!(d.settings?.results ?? []).some((r: any) => r.car_class === c)) continue;
        const a = tAgg.get(`${c}|${t.teamId}`); if (!a) continue;
        a.rounds[d.id] = { points: t.points, rank: t.rank }; a.total += t.points;
      }
    }
    if (drop > 0 && completed.length > drop) for (const a of tAgg.values()) {
      if (Object.keys(a.rounds).length <= drop) continue;
      const scored = Object.values(a.rounds).filter((s) => s.rank > 0).sort((x, y) => x.points - y.points);
      for (const s of scored.slice(0, drop)) a.total -= s.points;
    }
    for (const c of Array.from(new Set(infos.map((t: any) => t.carClass as string))).sort()) {
      const list = Array.from(tAgg.values()).filter((a) => a.info.carClass === c && (a.total > 0 || Object.keys(a.rounds).length > 0)).sort((x, y) => y.total - x.total);
      if (!list.length) continue;
      const k = `team:${c}`; keys.push(k);
      groups.set(k, list.map((a, i) => ({ pos: i + 1, name: a.info.teamName, number: null, team: null, points: a.total, logo: a.info.logo })));
    }
    return { groups, keys, subtitle: scope.subtitle, separate, divisions: scope.available, division: scope.selected };
  }, [data, divisionId]);

  const activeClass = computed?.keys.includes(cls) ? cls : computed?.keys[0] ?? "";

  useEffect(() => {
    setBlob(null);
    if (!computed || !activeClass || !canvasRef.current) return;
    let cancelled = false;
    const isTeam = activeClass.startsWith("team:");
    const [carClass = "", category = ""] = activeClass.split("|");
    const configs: ClassDisplayConfig[] = Array.isArray(data?.league?.class_configs) ? data.league.class_configs as ClassDisplayConfig[] : [];
    const label = isTeam ? `${activeClass.slice(5)} TEAMS` : classDisplayNameFor(configs, carClass, category);
    const draft = document.createElement("canvas");
    void drawStandings(draft, { league: data?.league?.name ?? "", classLabel: label, subtitle: computed.subtitle, rows: computed.groups.get(activeClass) ?? [], teams: isTeam, perDivision: computed.separate })
      .then(() => {
        const canvas = canvasRef.current;
        if (cancelled || !canvas) return;
        canvas.width = draft.width; canvas.height = draft.height;
        canvas.getContext("2d")!.drawImage(draft, 0, 0);
        draft.toBlob(b => { if (!cancelled) setBlob(b); }, "image/png");
      });
    return () => { cancelled = true; };
  }, [computed, activeClass, data]);

  const fileName = `${computed?.separate ? `resultat-${computed.division?.name ?? "afdeling"}` : "stilling"}-${activeClass}`.replace(/[^a-z0-9]+/gi, "-").toLowerCase() + ".png";
  const download = () => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = fileName;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  };
  const copy = async () => {
    try { await navigator.clipboard.write([new ClipboardItem({ "image/png": blob! })]); toast.success("Billedet er kopieret."); }
    catch { toast.error("Kunne ikke kopiere – brug Download i stedet."); }
  };
  const file = blob ? new File([blob], fileName, { type: "image/png" }) : null;
  const canShare = !!file && typeof navigator !== "undefined" && !!navigator.canShare?.({ files: [file] });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Del stilling som billede</DialogTitle>
          <DialogDescription>{data?.league?.separate_division_standings ? "Vælg afdeling og klasse eller teams. Billedet viser kun resultater fra den valgte afdeling." : "Samlet mesterskabsstilling for den valgte klasse eller teamstilling."}</DialogDescription>
        </DialogHeader>
        {!computed ? <p className="text-sm text-muted-foreground">Henter stilling…</p> : computed.divisions.length === 0 ? (
          <p className="text-sm text-muted-foreground">Der er ingen offentliggjorte resultater endnu.</p>
        ) : (
          <div className="space-y-3">
            {computed.separate && <div className="space-y-1">
              <Label htmlFor="share-division">Afdeling</Label>
              <Select value={computed.division?.id ?? ""} onValueChange={setDivisionId}>
                <SelectTrigger id="share-division"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {computed.divisions.map(d => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>}
            {computed.keys.length === 0 ? <p className="text-sm text-muted-foreground">Der er ingen resultater i den valgte afdeling.</p> : <>
            <div className="space-y-1">
              <Label htmlFor="share-class">Klasse / teams</Label>
              <Select value={activeClass} onValueChange={setCls}>
                <SelectTrigger id="share-class"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {computed.keys.map((k) => {
                    const [carClass = "", category = ""] = k.split("|");
                    const configs: ClassDisplayConfig[] = Array.isArray(data?.league?.class_configs) ? data.league.class_configs as ClassDisplayConfig[] : [];
                    return <SelectItem key={k} value={k}>{k.startsWith("team:") ? `Teams – ${k.slice(5)}` : classDisplayNameFor(configs, carClass, category)}</SelectItem>;
                  })}
                </SelectContent>
              </Select>
            </div>
            <canvas ref={canvasRef} className="w-full rounded-md border border-border" />
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={download} disabled={!blob}><Download className="h-3 w-3 mr-1" /> Download</Button>
              <Button size="sm" variant="outline" onClick={copy} disabled={!blob}><Copy className="h-3 w-3 mr-1" /> Kopiér</Button>
              {canShare && <Button size="sm" variant="outline" onClick={() => navigator.share({ files: [file!] }).catch(() => {})}><Share2 className="h-3 w-3 mr-1" /> Del</Button>}
            </div>
            </>}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
