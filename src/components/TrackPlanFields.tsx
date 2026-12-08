import { Plus, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { LMU_TRACKS } from "@/lib/tracks";
import { optionFromKey, trackKey, parsePollOptions, type TrackMode, type DivisionTrackFields } from "@/lib/track-plan";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";

export type TrackPlan = { mode: TrackMode; revealAt: string; options: string[]; opensAt: string; closesAt: string };

const toLocal = (iso?: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
const defaultKey = () => `0::${LMU_TRACKS[0]?.layouts[0] ?? ""}`;

export function emptyTrackPlan(): TrackPlan {
  return { mode: "fixed", revealAt: "", options: [defaultKey(), `1::${LMU_TRACKS[1]?.layouts[0] ?? ""}`], opensAt: "", closesAt: "" };
}

export function trackPlanFromDivision(d: DivisionTrackFields): TrackPlan {
  const opts = parsePollOptions(d.poll_options).map((o) => trackKey(o.track, o.layout));
  const mode = (d.track_mode === "tba" || d.track_mode === "poll" ? d.track_mode : "fixed") as TrackMode;
  return { mode, revealAt: toLocal(d.tba_reveal_at), options: opts.length >= 2 ? opts : emptyTrackPlan().options, opensAt: toLocal(d.poll_opens_at), closesAt: toLocal(d.poll_closes_at) };
}

export async function saveTrackPlan(divisionId: string, plan: TrackPlan, track: string, layout: string | null) {
  const iso = (v: string) => (v ? new Date(v).toISOString() : null);
  const { error } = await supabase.rpc("admin_set_division_track_plan" as any, {
    _division_id: divisionId, _mode: plan.mode, _track: track, _layout: layout,
    _reveal_at: plan.mode === "tba" ? iso(plan.revealAt) : null,
    _options: plan.mode === "poll" ? plan.options.map(optionFromKey) : null,
    _opens_at: plan.mode === "poll" ? iso(plan.opensAt) : null,
    _closes_at: plan.mode === "poll" ? iso(plan.closesAt) : null,
  } as any);
  return error;
}

export function trackPlanError(plan: TrackPlan): string | null {
  if (plan.mode === "tba" && !plan.revealAt) return "Vælg hvornår banen skal afsløres";
  if (plan.mode === "poll") {
    if (plan.options.length < 2 || plan.options.length > 4) return "Vælg 2–4 baner til afstemningen";
    if (new Set(plan.options).size !== plan.options.length) return "Den samme bane er valgt flere gange";
    if (!plan.opensAt || !plan.closesAt) return "Vælg hvornår afstemningen åbner og lukker";
    if (new Date(plan.closesAt) <= new Date(plan.opensAt)) return "Afstemningen skal lukke efter den åbner";
  }
  return null;
}

export function TrackSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger><SelectValue /></SelectTrigger>
      <SelectContent className="max-h-80">
        {LMU_TRACKS.map((t, i) => (
          <SelectGroup key={t.name}>
            <SelectLabel>{t.name}</SelectLabel>
            {t.layouts.map((l) => <SelectItem key={`${i}::${l}`} value={`${i}::${l}`}>{l}</SelectItem>)}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
}

const MODES: { key: TrackMode; label: string }[] = [
  { key: "fixed", label: "Fast bane" },
  { key: "tba", label: "TO BE ANNOUNCED" },
  { key: "poll", label: "Afstemning" },
];

export function TrackPlanFields({ plan, onChange, locked }: { plan: TrackPlan; onChange: (p: TrackPlan) => void; locked?: boolean }) {
  const set = (patch: Partial<TrackPlan>) => onChange({ ...plan, ...patch });
  return (
    <div className="space-y-3 rounded-md border border-border p-3">
      <Label>Banevisning</Label>
      <div className="grid grid-cols-3 gap-1 rounded-md bg-muted p-1">
        {MODES.map((m) => (
          <button key={m.key} type="button" onClick={() => set({ mode: m.key })}
            className={`rounded px-2 py-1.5 text-sm font-medium transition ${plan.mode === m.key ? "bg-background shadow-sm" : "text-muted-foreground"}`}>
            {m.label}
          </button>
        ))}
      </div>
      {plan.mode === "tba" && (
        <div>
          <Label>Banen vises i kalenderen fra</Label>
          <Input type="datetime-local" value={plan.revealAt} onChange={(e) => set({ revealAt: e.target.value })} />
          <p className="mt-1 text-xs text-muted-foreground">Indtil da vises “TO BE ANNOUNCED” og et spørgsmålstegn. Banen ovenfor holdes skjult for alle andre end admins.</p>
        </div>
      )}
      {plan.mode === "poll" && (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">Kun tilmeldte kørere kan stemme. Banen med flest stemmer sættes automatisk ind; ved stemmelighed trækkes lod. Banen ovenfor bruges ikke.</p>
          {plan.options.map((k, i) => (
            <div key={i} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
              <TrackSelect value={k} onChange={(v) => set({ options: plan.options.map((o, j) => (j === i ? v : o)) })} />
              <Button type="button" variant="ghost" size="icon" disabled={locked || plan.options.length <= 2}
                onClick={() => set({ options: plan.options.filter((_, j) => j !== i) })} aria-label="Fjern bane">
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          ))}
          {plan.options.length < 4 && !locked && (
            <Button type="button" variant="outline" size="sm" className="gap-1" onClick={() => set({ options: [...plan.options, defaultKey()] })}>
              <Plus className="h-4 w-4" /> Tilføj bane
            </Button>
          )}
          {locked && <p className="text-xs text-muted-foreground">Der er afgivet stemmer, så banerne kan ikke ændres.</p>}
          <div className="grid grid-cols-2 gap-2">
            <div><Label>Åbner</Label><Input type="datetime-local" value={plan.opensAt} onChange={(e) => set({ opensAt: e.target.value })} /></div>
            <div><Label>Lukker</Label><Input type="datetime-local" value={plan.closesAt} onChange={(e) => set({ closesAt: e.target.value })} /></div>
          </div>
        </div>
      )}
    </div>
  );
}
