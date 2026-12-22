import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { da } from "date-fns/locale";
import { Check, HelpCircle, Vote } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { getTrackImageFile } from "@/lib/tracks";
import { divisionTrackDisplay, pollPercentages, type DivisionTrackFields } from "@/lib/track-plan";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type ImageMap = Record<string, string> | undefined;
const fmt = (iso: string | null) => (iso ? format(new Date(iso), "d. MMM 'kl.' HH:mm", { locale: da }) : "");
const imgFor = (track: string | null, m: ImageMap) => { const f = getTrackImageFile(track); return f ? m?.[f] ?? null : null; };

/** Every image file a list of divisions may need, poll options included. */
export function divisionTrackFiles(divisions: (DivisionTrackFields & Record<string, unknown>)[]): string[] {
  const set = new Set<string>();
  for (const d of divisions) {
    const v = divisionTrackDisplay(d);
    const tracks = v.kind === "track" ? [v.track] : v.kind === "poll" ? v.options.map((o) => o.track) : [];
    for (const t of tracks) { const f = getTrackImageFile(t); if (f) set.add(f); }
  }
  return Array.from(set);
}

/** Fills the card's image area: TBA question mark, split poll images or the track photo. */
export function DivisionTrackImage({ division, imageMap, alt }: { division: DivisionTrackFields; imageMap: ImageMap; alt: string }) {
  const v = divisionTrackDisplay(division);
  if (v.kind === "tba") {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-1 bg-linear-to-br from-primary/30 via-muted to-background">
        <HelpCircle className="h-12 w-12 text-primary sm:h-14 sm:w-14" strokeWidth={1.5} />
        <span className="px-2 text-center text-base font-black tracking-[0.2em] sm:text-lg">TO BE ANNOUNCED</span>
        {v.revealAt && <span className="px-2 text-center text-xs font-medium text-foreground/80">Afsløres {fmt(v.revealAt)}</span>}
      </div>
    );
  }
  if (v.kind === "poll") {
    return (
      <div className="flex h-full w-full">
        {v.options.map((o, i) => {
          const url = imgFor(o.track, imageMap);
          return (
            <div key={i} className={`relative h-full min-w-0 flex-1 overflow-hidden ${i > 0 ? "border-l-2 border-white" : ""}`}>
              {url ? <img src={url} alt={o.track} className="h-full w-full object-cover" loading="lazy" /> : <div className="h-full w-full bg-muted" />}
            </div>
          );
        })}
      </div>
    );
  }
  const url = imgFor(v.track, imageMap);
  return url
    ? <img src={url} alt={alt} className="h-full w-full object-cover transition duration-500 group-hover:scale-105" loading="lazy" />
    : <div className="h-full w-full bg-linear-to-br from-primary/25 via-primary/10 to-transparent" />;
}

export function trackLabel(division: DivisionTrackFields): string | null {
  const v = divisionTrackDisplay(division);
  if (v.kind === "tba") return v.revealAt ? `TO BE ANNOUNCED · afsløres ${fmt(v.revealAt)}` : "TO BE ANNOUNCED";
  if (v.kind === "poll") {
    if (v.phase === "upcoming") return `Baneafstemning åbner ${fmt(v.opensAt)}`;
    if (v.phase === "open") return `Baneafstemning · lukker ${fmt(v.closesAt)}`;
    return "Afstemningen er lukket – banen findes";
  }
  return v.track ? `${v.track}${v.layout ? ` · ${v.layout}` : ""}` : null;
}

/** Vote button + dialog with anonymous percentages. Stops clicks from reaching a surrounding card link. */
export function TrackPollBox({ division, imageMap }: { division: DivisionTrackFields & { id: string; league_id: string }; imageMap: ImageMap }) {
  const v = divisionTrackDisplay(division);
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState<number | null>(null);
  const qc = useQueryClient();
  const isPoll = v.kind === "poll";

  const { data } = useQuery({
    queryKey: ["division-poll", division.id],
    enabled: isPoll,
    queryFn: async () => {
      const { data: res } = await supabase.rpc("division_poll_results" as any, { _division_id: division.id } as any);
      const { data: auth } = await supabase.auth.getUser();
      let mine: number | null = null;
      let eligible = false;
      if (auth.user) {
        const { data: vote } = await (supabase as any).from("division_poll_votes").select("option_index").eq("division_id", division.id).eq("user_id", auth.user.id).maybeSingle();
        mine = vote?.option_index ?? null;
        const { count } = await supabase.from("entries").select("id", { count: "exact", head: true })
          .eq("league_id", division.league_id).eq("user_id", auth.user.id).is("withdrawn_at", null).eq("waitlist", false);
        eligible = (count ?? 0) > 0;
      }
      const counts: Record<number, number> = {};
      for (const r of (Array.isArray(res) ? res : []) as { option_index: number; votes: number }[]) counts[r.option_index] = Number(r.votes);
      return { counts, mine, eligible, signedIn: !!auth.user };
    },
  });

  const vote = useMutation({
    mutationFn: async (idx: number) => {
      const { error } = await supabase.rpc("cast_division_poll_vote" as any, { _division_id: division.id, _option_index: idx } as any);
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Tak for din stemme!"); qc.invalidateQueries({ queryKey: ["division-poll", division.id] }); },
    onError: (e: Error) => toast.error(e.message),
  });

  if (v.kind !== "poll") return null;
  const votes = v.options.map((_, i) => data?.counts[i] ?? 0);
  const pct = pollPercentages(votes);
  const total = votes.reduce((a, b) => a + b, 0);
  const voted = data?.mine != null;
  const canVote = v.phase === "open" && !!data?.eligible && !voted;

  return (
    <div onClick={(e) => e.stopPropagation()}>
      <Button type="button" size="sm" variant={v.phase === "open" ? "default" : "outline"} className="w-full gap-1"
        onClick={(e) => { e.preventDefault(); setOpen(true); }}>
        <Vote className="h-4 w-4" /> {v.phase === "open" && !voted ? "Stem på bane" : "Se afstemning"}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Baneafstemning</DialogTitle>
            <DialogDescription>
              {v.phase === "upcoming" ? `Åbner ${fmt(v.opensAt)}` : v.phase === "open" ? `Lukker ${fmt(v.closesAt)}` : "Afstemningen er lukket"} · {total} {total === 1 ? "stemme" : "stemmer"} · anonym
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            {v.options.map((o, i) => {
              const url = imgFor(o.track, imageMap);
              const selected = choice === i;
              const mine = data?.mine === i;
              return (
                <button key={i} type="button" disabled={!canVote} onClick={() => setChoice(i)}
                  className={`overflow-hidden rounded-lg border text-left transition ${selected ? "border-primary ring-2 ring-primary" : "border-border"} ${canVote ? "hover:border-primary" : ""}`}>
                  <div className="relative aspect-video bg-muted">
                    {url && <img src={url} alt={o.track} className="h-full w-full object-cover" loading="lazy" />}
                    {mine && <Badge className="absolute right-2 top-2 gap-1"><Check className="h-3 w-3" /> Din stemme</Badge>}
                  </div>
                  <div className="space-y-1.5 p-2">
                    <p className="truncate text-sm font-semibold">{o.track}</p>
                    {o.layout && <p className="truncate text-xs text-muted-foreground">{o.layout}</p>}
                    <div className="h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full bg-primary" style={{ width: `${pct[i] ?? 0}%` }} /></div>
                    <p className="text-xs text-muted-foreground">{pct[i] ?? 0}% ({votes[i]} {votes[i] === 1 ? "stemme" : "stemmer"})</p>
                  </div>
                </button>
              );
            })}
          </div>
          {v.phase === "open" && !voted && (
            <div className="space-y-1">
              <Button className="w-full" disabled={!canVote || choice === null || vote.isPending} onClick={() => choice !== null && vote.mutate(choice)}>
                {data?.eligible ? "Afgiv stemme" : data?.signedIn ? "Kun tilmeldte kørere i ligaen kan stemme" : "Log ind som tilmeldt kører for at stemme"}
              </Button>
              {data?.eligible && <p className="text-center text-xs text-muted-foreground">Valget kan ikke ændres, når stemmen er afgivet.</p>}
            </div>
          )}
          <p className="text-xs text-muted-foreground">Banen med flest stemmer sættes automatisk ind, når afstemningen lukker. Ved stemmelighed trækkes lod.</p>
        </DialogContent>
      </Dialog>
    </div>
  );
}
