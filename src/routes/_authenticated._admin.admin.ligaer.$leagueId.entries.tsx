import { parseServerSetup, serverForClass, serverName } from "@/lib/league-servers";
import { classDisplayNameFor } from "@/lib/class-display";
import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Plus, Trash2, ArrowLeftRight, CheckCircle2, Clock, Split, Merge, UserPlus, Search } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useServerFn } from "@tanstack/react-start";
import { setProfileApproval } from "@/lib/leagues.functions";
import { splitClassIntoProAm } from "@/lib/league-split.functions";
import { sortSplitDrivers, type SplitDriver } from "@/lib/league-split";
import { mergeClassCategories } from "@/lib/league-merge.functions";
import { searchUsersForAdmin, adminAddEntryToLeague, adminPromoteWaitlistEntry } from "@/lib/league-admin-entries.functions";
import { adminDeleteEntryWithRoleCleanup } from "@/lib/discord-sync.functions";
import { CAR_CLASSES, DRIVER_CATEGORIES } from "@/lib/tracks";
import { CARS_BY_CLASS } from "@/lib/lmu-cars";
import { DonorFrame } from "@/lib/donation-tier";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";

export const Route = createFileRoute("/_authenticated/_admin/admin/ligaer/$leagueId/entries")({
  head: () => ({ meta: [{ title: "Deltagere · Admin | LMU Danmark" }, { name: "description", content: "Ligaens deltagere, klasser, servere og venteliste." }, { property: "og:title", content: "Deltagere | LMU Danmark" }, { property: "og:description", content: "Ligaens deltagere, klasser, servere og venteliste." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: AdminEntries,
});

function AdminEntries() {
  const { leagueId } = useParams({ from: "/_authenticated/_admin/admin/ligaer/$leagueId/entries" });
  const qc = useQueryClient();
  const { data: leagueSetup } = useQuery({ queryKey: ["entry-server-setup",leagueId], queryFn: async () => {
    const { data,error }=await supabase.from("leagues").select("server_setup,class_configs").eq("id",leagueId).single();
    if(error) throw error; return data;
  }});
  const setup=parseServerSetup(leagueSetup?.server_setup);

  const { data } = useQuery({
    queryKey: ["entries-admin", leagueId],
    queryFn: async () => {
      const { data: divisions, error: divisionsError } = await supabase.from("divisions").select("id,name").eq("league_id", leagueId);
      if (divisionsError) throw divisionsError;
      const divisionIds = (divisions ?? []).map((d) => d.id);
      const divisionNames = new Map((divisions ?? []).map((d) => [d.id, d.name]));

      const orFilter = divisionIds.length > 0
        ? `league_id.eq.${leagueId},division_id.in.(${divisionIds.join(",")})`
        : `league_id.eq.${leagueId}`;
      const { data: entries, error: entriesError } = await supabase
        .from("entries")
        .select("*")
        .is("withdrawn_at", null)
        .or(orFilter)
        .order("created_at");
      if (entriesError) throw entriesError;

      const userIds = Array.from(new Set((entries ?? []).map((e) => e.user_id).filter(Boolean)));
      let approvedMap = new Map<string, boolean>();
      if (userIds.length > 0) {
        const { data: profiles, error: pErr } = await supabase
          .from("profiles")
          .select("id,approved")
          .in("id", userIds);
        if (pErr) throw pErr;
        approvedMap = new Map((profiles ?? []).map((p) => [p.id, !!p.approved]));
      }

      return (entries ?? []).map((entry) => ({
        ...entry,
        divisionName: entry.division_id ? (divisionNames.get(entry.division_id) ?? "Ukendt") : "Liga-tilmelding",
        profileApproved: approvedMap.get(entry.user_id) ?? false,
      }));
    },
  });

  const delEntryFn = useServerFn(adminDeleteEntryWithRoleCleanup);
  const del = useMutation({
    mutationFn: async (id: string) => await delEntryFn({ data: { entryId: id } }),
    onSuccess: (res) => {
      toast.success(res?.roleRemoved ? "Fjernet – Discord-rolle fjernet" : "Fjernet");
      qc.invalidateQueries({ queryKey: ["entries-admin", leagueId] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const promoteFn = useServerFn(adminPromoteWaitlistEntry);
  const promoteMut = useMutation({
    mutationFn: async (id: string) => await promoteFn({ data: { entryId: id } }),
    onSuccess: () => {
      toast.success("Rykket op fra ventelisten");
      qc.invalidateQueries({ queryKey: ["entries-admin", leagueId] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const setApproval = useServerFn(setProfileApproval);
  const approvalMut = useMutation({
    mutationFn: async (vars: { targetUserId: string; approved: boolean }) =>
      setApproval({ data: vars }),
    onSuccess: (res) => {
      if (!res.changed) {
        toast.message(res.approved ? "Allerede godkendt" : "Allerede ikke-godkendt");
      } else {
        toast.success(res.approved ? "Profil godkendt – kører har fået besked" : "Godkendelse fjernet");
      }
      qc.invalidateQueries({ queryKey: ["entries-admin", leagueId] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const fmtDate = (v: string | null | undefined) => {
    if (!v) return "";
    try { return new Date(v).toLocaleDateString("da-DK", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" }); } catch { return ""; }
  };



  // Group by division → class → category
  const grouped = (data ?? []).reduce<Record<string, Record<string, Record<string, any[]>>>>((acc, e: any) => {
    const div = e.divisionName ?? "Ukendt";
    acc[div] ??= {};
    acc[div][e.car_class] ??= {};
    acc[div][e.car_class][e.driver_category] ??= [];
    acc[div][e.car_class][e.driver_category].push(e);
    return acc;
  }, {});

  return (
    <div className="space-y-4">
      <Link to="/admin/ligaer" className="inline-flex items-center gap-1 text-sm text-muted-foreground"><ArrowLeft className="h-3 w-3" /> Ligaer</Link>
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h1 className="text-2xl font-bold">Entries</h1>
        <div className="flex gap-2 flex-wrap">
          <AdminAddUserDialog leagueId={leagueId} onDone={() => qc.invalidateQueries({ queryKey: ["entries-admin", leagueId] })} />
          <EntryDialog leagueId={leagueId} onDone={() => qc.invalidateQueries({ queryKey: ["entries-admin", leagueId] })} />
        </div>
      </div>
      {Object.keys(grouped).length === 0 && <p className="text-muted-foreground">Ingen tilmeldinger endnu.</p>}
      {Object.entries(grouped).map(([div, classes]) => (
        <Card key={div}>
          <CardHeader><CardTitle className="text-base">{div}</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            {Object.entries(classes).map(([cls, cats]) => {
              const catKeys = Object.keys(cats);
              const totalInClass = catKeys.reduce((sum, k) => sum + cats[k].length, 0);
              const canSplit = catKeys.length === 1 && totalInClass >= 2 && div === "Liga-tilmelding";
              const canMerge = catKeys.length > 1 && div === "Liga-tilmelding";
              return (
              <div key={cls}>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-medium">{cls} <span className="text-xs text-muted-foreground">({totalInClass})</span></p>
                  <div className="flex items-center gap-1">
                    {canSplit && <SplitClassButton leagueId={leagueId} carClass={cls} onDone={() => qc.invalidateQueries({ queryKey: ["entries-admin", leagueId] })} />}
                    {canMerge && <MergeClassButton leagueId={leagueId} carClass={cls} onDone={() => qc.invalidateQueries({ queryKey: ["entries-admin", leagueId] })} />}
                  </div>
                </div>
                {Object.entries(cats).map(([cat, list]) => {
                  const sorted = [...list].sort((a, b) => +new Date(a.created_at) - +new Date(b.created_at));
                  const grid = sorted.filter((x) => !x.waitlist);
                  const wait = sorted.filter((x) => x.waitlist);
                  const renderRow = (e: any, opts: { waitlist: boolean; pos?: number }) => (
                    <DonorFrame as="li" userId={e.user_id} key={e.id} bare className={`flex items-center justify-between rounded border px-3 py-1.5 text-sm ${opts.waitlist ? "border-amber-500/40 bg-amber-500/5" : e.profileApproved ? "border-emerald-500/40 bg-emerald-500/5" : "border-border"}`}>
                      <span className="flex min-w-0 flex-1 items-center gap-2">
                        <span className="inline-flex h-6 w-12 shrink-0 items-center justify-center rounded bg-muted px-1 font-mono text-xs">
                          {opts.waitlist && opts.pos != null ? (
                            <span className="text-amber-700 dark:text-amber-300" title="Placering på ventelisten">V{opts.pos}</span>
                          ) : e.car_number != null ? (
                            <>#{e.car_number}</>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </span>
                        <span className="min-w-0 flex-1 truncate">{e.driver_name}</span>
                        <span className="shrink-0 whitespace-nowrap text-[10px] text-muted-foreground" title="Tilmeldt">{fmtDate(e.created_at)}</span>
                        {e.profileApproved ? (
                          <Badge variant="secondary" className="shrink-0 gap-1 whitespace-nowrap text-[10px] bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30">
                            <CheckCircle2 className="h-3 w-3" />Godkendt profil
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="shrink-0 gap-1 whitespace-nowrap text-[10px] border-amber-500/50 text-amber-600 dark:text-amber-400">
                            <Clock className="h-3 w-3" />Afventer
                          </Badge>
                        )}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        {opts.waitlist && (
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-7 gap-1 text-xs"
                            disabled={promoteMut.isPending}
                            onClick={() => promoteMut.mutate(e.id)}
                            title="Ryk op fra ventelisten"
                          >
                            <UserPlus className="h-3.5 w-3.5" /> Ryk op
                          </Button>
                        )}
                        <Button
                          variant={e.profileApproved ? "ghost" : "outline"}
                          size="sm"
                          className={`h-7 gap-1 text-xs ${e.profileApproved ? "text-emerald-600 dark:text-emerald-400" : ""}`}
                          disabled={approvalMut.isPending}
                          onClick={() => approvalMut.mutate({ targetUserId: e.user_id, approved: !e.profileApproved })}
                          title={e.profileApproved ? "Fjern godkendelse" : "Godkend profil"}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {e.profileApproved ? "Godkendt" : "Godkend"}
                        </Button>
                        <MoveEntryDialog entry={e} leagueId={leagueId} allEntries={data ?? []} onDone={() => qc.invalidateQueries({ queryKey: ["entries-admin", leagueId] })} />
                        <AlertDialog>
                          <AlertDialogTrigger asChild>
                            <Button variant="ghost" size="sm" title="Fjern fra ligaen"><Trash2 className="h-3.5 w-3.5" /></Button>
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>Fjern {e.driver_name} fra ligaen?</AlertDialogTitle>
                              <AlertDialogDescription>
                                Tilmeldingen slettes. Hvis køreren stod på griddet, rykker den første på ventelisten automatisk op.
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>Annullér</AlertDialogCancel>
                              <AlertDialogAction onClick={() => del.mutate(e.id)}>Fjern</AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>
                      </div>
                    </DonorFrame>
                  );
                  return (
                    <div key={cat} className="ml-2">
                      <p className="text-xs uppercase tracking-wide text-muted-foreground">{classDisplayNameFor(Array.isArray(leagueSetup?.class_configs) ? leagueSetup.class_configs as any[] : [], cls, cat)} · {serverName(setup, serverForClass(setup,cls,cat))}</p>
                      {grid.length > 0 && (
                        <ul className="space-y-1">{grid.map((e) => renderRow(e, { waitlist: false }))}</ul>
                      )}
                      {wait.length > 0 && (
                        <>
                          <p className="mt-2 text-[10px] uppercase tracking-wide text-amber-600 dark:text-amber-400">Venteliste ({wait.length})</p>
                          <ul className="space-y-1">{wait.map((e, i) => renderRow(e, { waitlist: true, pos: i + 1 }))}</ul>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
              );
            })}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

function EntryDialog({ leagueId, onDone }: { leagueId: string; onDone: () => void }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [divisionId, setDivisionId] = useState("");
  const [driverName, setDriverName] = useState("");
  const [carClass, setCarClass] = useState<string>(CAR_CLASSES[0]);
  const [category, setCategory] = useState<string>(DRIVER_CATEGORIES[0]);

  const { data: divisions } = useQuery({
    queryKey: ["entry-divisions", leagueId],
    queryFn: async () => {
      const { data, error } = await supabase.from("divisions").select("id,name,car_class,driver_category").eq("league_id", leagueId).order("sort_order", { ascending: true, nullsFirst: false }).order("race_date");
      if (error) throw error;
      return data;
    },
  });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return toast.error("Du skal være logget ind.");
    if (!divisionId) return toast.error("Vælg en afdeling.");
    const { error } = await supabase.from("entries").insert({
      division_id: divisionId,
      user_id: user.id,
      driver_name: driverName.trim(),
      car_class: carClass,
      driver_category: category,
    });
    if (error) return toast.error(error.message);
    toast.success("Entry tilføjet");
    setOpen(false);
    setDivisionId("");
    setDriverName("");
    onDone();
  };

  const chooseDivision = (id: string) => {
    setDivisionId(id);
    const division = divisions?.find((d) => d.id === id);
    if (division?.car_class) setCarClass(division.car_class);
    if (division?.driver_category) setCategory(division.driver_category);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button className="gap-1"><Plus className="h-4 w-4" /> Ny entry</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Tilføj entry</DialogTitle></DialogHeader>
        <form onSubmit={submit} className="space-y-3">
          <div><Label>Afdeling</Label>
            <Select value={divisionId} onValueChange={chooseDivision}>
              <SelectTrigger><SelectValue placeholder="Vælg afdeling" /></SelectTrigger>
              <SelectContent>{divisions?.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div><Label>Kørernavn</Label><Input required maxLength={80} value={driverName} onChange={(e) => setDriverName(e.target.value)} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><Label>Bilklasse</Label>
              <Select value={carClass} onValueChange={setCarClass}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{CAR_CLASSES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div><Label>Kategori</Label>
              <Select value={category} onValueChange={setCategory}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{DRIVER_CATEGORIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter><Button type="submit">Tilføj</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type EntryRow = {
  id: string;
  driver_name: string;
  car_class: string;
  driver_category: string;
  car_number: number | null;
};

function MoveEntryDialog({ entry, leagueId, allEntries, onDone }: { entry: EntryRow; leagueId: string; allEntries: EntryRow[]; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [carClass, setCarClass] = useState(entry.car_class);
  const [category, setCategory] = useState(entry.driver_category);
  const [carNumber, setCarNumber] = useState<number | null>(entry.car_number);

  const { data: league } = useQuery({
    queryKey: ["league-configs", leagueId],
    enabled: open,
    queryFn: async () => {
      const { data, error } = await supabase.from("leagues").select("class_configs").eq("id", leagueId).single();
      if (error) throw error;
      return data;
    },
  });

  const configs: Array<{ car_class: string; driver_category: string; number_from: number; number_to: number }> =
    Array.isArray((league as any)?.class_configs) ? (league as any).class_configs : [];

  const selected = configs.find((c) => c.car_class === carClass && c.driver_category === category);

  // Kørenumre er unikke pr. liga (på tværs af klasser), så hent alle brugte numre i ligaen
  const { data: leagueNumbers } = useQuery({
    queryKey: ["league-car-numbers", leagueId, open],
    enabled: open,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("entries")
        .select("id, car_number")
        .is("withdrawn_at", null)
        .eq("league_id", leagueId)
        .not("car_number", "is", null);
      if (error) throw error;
      return (data ?? []) as Array<{ id: string; car_number: number | null }>;
    },
  });

  const { taken, available } = useMemo(() => {
    if (!selected) return { taken: [] as number[], available: [] as number[] };
    const fromDb = (leagueNumbers ?? [])
      .filter((s) => s.id !== entry.id && s.car_number != null)
      .map((s) => s.car_number as number);
    const fromLocal = allEntries
      .filter((s) => s.id !== entry.id && s.car_number != null)
      .map((s) => s.car_number as number);
    const t = Array.from(new Set([...fromDb, ...fromLocal]));
    const a: number[] = [];
    for (let n = selected.number_from; n <= selected.number_to; n++) if (!t.includes(n)) a.push(n);
    return { taken: t, available: a };
  }, [allEntries, leagueNumbers, selected, entry.id]);


  const pickConfig = (key: string) => {
    const c = configs[Number(key)];
    if (!c) return;
    setCarClass(c.car_class);
    setCategory(c.driver_category);
    // reset number if outside new range or conflicting
    if (carNumber == null || carNumber < c.number_from || carNumber > c.number_to) setCarNumber(null);
  };

  const cfgIdx = configs.findIndex((c) => c.car_class === carClass && c.driver_category === category);

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (carNumber == null) return toast.error("Vælg et kørenummer.");
    const { error } = await supabase
      .from("entries")
      .update({ car_class: carClass, driver_category: category, car_number: carNumber })
      .eq("id", entry.id);
    if (error) {
      if ((error.message ?? "").includes("entries_league_car_number_uniq")) {
        return toast.error(`Kørenummer #${carNumber} er allerede brugt i ligaen — vælg et andet.`);
      }
      return toast.error(error.message);
    }
    toast.success("Flyttet");
    setOpen(false);
    onDone();
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm" title="Flyt"><ArrowLeftRight className="h-3.5 w-3.5" /></Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Flyt {entry.driver_name}</DialogTitle></DialogHeader>
        <form onSubmit={submit} className="space-y-3">
          {configs.length > 0 ? (
            <div>
              <Label>Klasse · kategori</Label>
              <Select value={cfgIdx >= 0 ? String(cfgIdx) : ""} onValueChange={pickConfig}>
                <SelectTrigger><SelectValue placeholder="Vælg klasse" /></SelectTrigger>
                <SelectContent>
                  {configs.map((c, i) => (
                    <SelectItem key={i} value={String(i)}>{c.car_class} · {c.driver_category} (#{c.number_from}-{c.number_to})</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <div><Label>Bilklasse</Label>
                <Select value={carClass} onValueChange={setCarClass}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{CAR_CLASSES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div><Label>Kategori</Label>
                <Select value={category} onValueChange={setCategory}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{DRIVER_CATEGORIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>
          )}
          {selected && (
            <div className="space-y-2">
              <Label>Kørenummer</Label>
              <div className="grid grid-cols-8 gap-1 rounded-md border border-border p-2 max-h-48 overflow-y-auto">
                {Array.from({ length: selected.number_to - selected.number_from + 1 }, (_, i) => selected.number_from + i).map((n) => {
                  const isTaken = taken.includes(n);
                  const isSel = carNumber === n;
                  return (
                    <button
                      key={n}
                      type="button"
                      disabled={isTaken}
                      onClick={() => setCarNumber(n)}
                      className={`rounded px-1 py-1 text-xs ${isTaken ? "bg-muted text-muted-foreground line-through cursor-not-allowed" : isSel ? "bg-primary text-primary-foreground" : "bg-card border border-border hover:bg-accent"}`}
                    >
                      {n}
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-muted-foreground">{available.length} ledige · {taken.length} optaget</p>
            </div>
          )}
          <DialogFooter><Button type="submit" disabled={carNumber == null}>Gem</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function SplitClassButton({ leagueId, carClass, onDone }: { leagueId: string; carClass: string; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [proDrivers, setProDrivers] = useState<SplitDriver[]>([]);
  const [amDrivers, setAmDrivers] = useState<SplitDriver[]>([]);
  const [moveCount, setMoveCount] = useState(1);
  const splitFn = useServerFn(splitClassIntoProAm);

  const { data: preview, isFetching, error } = useQuery({
    queryKey: ["split-preview", leagueId, carClass, open],
    enabled: open,
    staleTime: 0,
    queryFn: async () => splitFn({ data: { leagueId, carClass, dryRun: true } }),
  });

  useEffect(() => {
    if (!preview) return;
    setProDrivers(preview.proDrivers);
    setAmDrivers(preview.amDrivers);
  }, [preview]);

  const mut = useMutation({
    mutationFn: async () => splitFn({
      data: {
        leagueId,
        carClass,
        proEntryIds: proDrivers.map((driver) => driver.entry_id),
        amEntryIds: amDrivers.map((driver) => driver.entry_id),
      },
    }),
    onSuccess: (res) => {
      toast.success(`Publiceret: ${res.proCount} i Pro, ${res.amCount} i Am`);
      setOpen(false);
      onDone();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const moveOne = (driver: SplitDriver, from: "Pro" | "Am") => {
    if (from === "Pro") {
      if (proDrivers.length <= 1) return toast.error("Pro skal indeholde mindst én kører.");
      setProDrivers((current) => current.filter((item) => item.entry_id !== driver.entry_id));
      setAmDrivers((current) => sortSplitDrivers([...current, driver]));
      return;
    }
    if (amDrivers.length <= 1) return toast.error("Am skal indeholde mindst én kører.");
    setAmDrivers((current) => current.filter((item) => item.entry_id !== driver.entry_id));
    setProDrivers((current) => sortSplitDrivers([...current, driver]));
  };

  const moveMany = (from: "Pro" | "Am") => {
    const source = from === "Pro" ? proDrivers : amDrivers;
    const safeCount = Math.min(Math.max(1, moveCount), source.length - 1);
    if (safeCount < 1) return toast.error(`${from} skal indeholde mindst én kører.`);
    const moved = from === "Pro" ? source.slice(-safeCount) : source.slice(0, safeCount);
    const movedIds = new Set(moved.map((driver) => driver.entry_id));
    if (from === "Pro") {
      setProDrivers((current) => current.filter((driver) => !movedIds.has(driver.entry_id)));
      setAmDrivers((current) => sortSplitDrivers([...current, ...moved]));
    } else {
      setAmDrivers((current) => current.filter((driver) => !movedIds.has(driver.entry_id)));
      setProDrivers((current) => sortSplitDrivers([...current, ...moved]));
    }
  };

  const tierLabel = (percentile: number | null) => {
    if (percentile == null) return "Ingen tier";
    if (percentile >= 90) return "Top 10%";
    if (percentile >= 75) return "Top 25%";
    if (percentile >= 50) return "Top 50%";
    if (percentile >= 25) return "Top 75%";
    return "Nedre 25%";
  };

  const renderList = (title: "Pro" | "Am", list: SplitDriver[]) => (
    <div className="rounded-md border border-border">
      <div className="border-b border-border bg-muted/40 px-3 py-1.5 text-xs font-semibold">
        {title} <span className="text-muted-foreground">({list.length})</span>
      </div>
      <ol className="max-h-56 overflow-y-auto p-2 text-sm">
        {list.map((d, i) => (
          <li key={d.entry_id} className="flex items-center justify-between gap-2 rounded px-1.5 py-1 odd:bg-muted/30">
            <span className="min-w-0 truncate"><span className="text-muted-foreground mr-1.5">{i + 1}.</span>{d.driver_name}</span>
            <span className="flex shrink-0 items-center gap-2">
              <span className="text-right text-[10px] leading-tight text-muted-foreground">
                {d.hasRating && d.score != null ? <><strong className="block text-foreground">{d.score.toFixed(2)}</strong>{tierLabel(d.percentile)}</> : "Ingen rating"}
              </span>
              <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => moveOne(d, title)} title={`Flyt til ${title === "Pro" ? "Am" : "Pro"}`}>
                <ArrowLeftRight className="h-3.5 w-3.5" />
              </Button>
            </span>
          </li>
        ))}
      </ol>
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="h-7 gap-1 text-xs">
          <Split className="h-3.5 w-3.5" /> Opdel i Pro & Am
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader><DialogTitle>Forhåndsvisning: {carClass} opdelt i Pro & Am</DialogTitle></DialogHeader>
        <p className="text-xs text-muted-foreground">
          Fordelingen følger den klassespecifikke leaderboard-rating og tier. Du kan flytte kørere manuelt, før opdelingen publiceres.
        </p>
        {isFetching && <p className="text-sm text-muted-foreground">Beregner fordeling…</p>}
        {error && <p className="text-sm text-destructive">{(error as Error).message}</p>}
        {preview && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-end gap-2 rounded-md border border-border p-3">
              <div className="w-24">
                <Label htmlFor={`move-count-${carClass}`}>Antal</Label>
                <Input id={`move-count-${carClass}`} type="number" min={1} max={Math.max(proDrivers.length, amDrivers.length) - 1} value={moveCount} onChange={(event) => setMoveCount(Math.max(1, Number(event.target.value) || 1))} />
              </div>
              <Button variant="outline" onClick={() => moveMany("Am")} disabled={amDrivers.length <= 1}>Bedste Am til Pro</Button>
              <Button variant="outline" onClick={() => moveMany("Pro")} disabled={proDrivers.length <= 1}>Laveste Pro til Am</Button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {renderList("Pro", proDrivers)}
              {renderList("Am", amDrivers)}
            </div>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)} disabled={mut.isPending}>Annullér</Button>
          <Button onClick={() => mut.mutate()} disabled={mut.isPending || !preview || proDrivers.length === 0 || amDrivers.length === 0}>
            {mut.isPending ? "Publicerer…" : "Publicér opdeling"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function MergeClassButton({ leagueId, carClass, onDone }: { leagueId: string; carClass: string; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState<string>("Open");
  const mergeFn = useServerFn(mergeClassCategories);
  const mut = useMutation({
    mutationFn: async () => mergeFn({ data: { leagueId, carClass, targetCategory: category as "Pro" | "Am" | "Open" } }),
    onSuccess: (res) => {
      toast.success(`Samlet: ${res.moved} kørere i ${carClass} · ${res.category}`);
      setOpen(false);
      onDone();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm" className="h-7 gap-1 text-xs">
          <Merge className="h-3.5 w-3.5" /> Saml klasse
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Saml {carClass} til én klasse</DialogTitle></DialogHeader>
        <p className="text-sm text-muted-foreground">
          Alle kørere i {carClass} flyttes til én fælles kategori, og opdelingen fjernes fra ligasiden.
        </p>
        <div>
          <Label>Kategori</Label>
          <Select value={category} onValueChange={setCategory}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{DRIVER_CATEGORIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)} disabled={mut.isPending}>Annullér</Button>
          <Button onClick={() => mut.mutate()} disabled={mut.isPending}>{mut.isPending ? "Samler…" : "Saml klasse"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AdminAddUserDialog({ leagueId, onDone }: { leagueId: string; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [selectedUser, setSelectedUser] = useState<{ id: string; display_name: string | null } | null>(null);
  const [carClass, setCarClass] = useState<string>(CAR_CLASSES[0]);
  const [category, setCategory] = useState<string>(DRIVER_CATEGORIES[0]);
  const [carNumber, setCarNumber] = useState<number | null>(null);
  const [carModel, setCarModel] = useState<string>("");

  const searchFn = useServerFn(searchUsersForAdmin);
  const addFn = useServerFn(adminAddEntryToLeague);

  const { data: results, isFetching } = useQuery({
    queryKey: ["admin-user-search", query],
    enabled: open && query.trim().length >= 2,
    queryFn: async () => searchFn({ data: { q: query.trim() } }),
  });

  const { data: league } = useQuery({
    queryKey: ["league-cfg-admin-add", leagueId, open],
    enabled: open,
    queryFn: async () => {
      const { data, error } = await supabase.from("leagues").select("name, class_configs").eq("id", leagueId).single();
      if (error) throw error;
      return data;
    },
  });
  const configs: Array<{ car_class: string; driver_category: string; number_from: number; number_to: number; allowed_cars?: string[] }> =
    Array.isArray((league as any)?.class_configs) ? (league as any).class_configs : [];

  const selectedCfg = configs.find((c) => c.car_class === carClass && c.driver_category === category);

  const { data: allSignups } = useQuery({
    queryKey: ["league-signups-admin-add", leagueId, open],
    enabled: open,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("entries")
        .select("car_number")
        .is("withdrawn_at", null)
        .eq("league_id", leagueId);
      if (error) throw error;
      return (data ?? []) as Array<{ car_number: number | null }>;
    },
  });

  const { taken, available } = useMemo(() => {
    if (!selectedCfg) return { taken: [] as number[], available: [] as number[] };
    const t = (allSignups ?? [])
      .filter((s) => s.car_number != null)
      .map((s) => s.car_number as number);
    const a: number[] = [];
    for (let n = selectedCfg.number_from; n <= selectedCfg.number_to; n++) if (!t.includes(n)) a.push(n);
    return { taken: t, available: a };
  }, [allSignups, selectedCfg]);

  const allCars = CARS_BY_CLASS[carClass] ?? [];
  const cfgAllowed = configs.find((c) => c.car_class === carClass)?.allowed_cars;
  const cars = Array.isArray(cfgAllowed) && cfgAllowed.length > 0
    ? allCars.filter((c) => cfgAllowed.includes(c))
    : allCars;

  const addMut = useMutation({
    mutationFn: async () => {
      if (!selectedUser) throw new Error("Vælg en bruger.");
      if (carNumber == null) throw new Error("Vælg et kørenummer.");
      if (cars.length > 0 && !carModel) throw new Error("Vælg en bil.");
      return addFn({
        data: {
          leagueId,
          targetUserId: selectedUser.id,
          carClass,
          driverCategory: category,
          carNumber,
          teamId: null,
          carModel: carModel || null,
        },
      });
    },
    onSuccess: () => {
      toast.success(`${selectedUser?.display_name ?? "Brugeren"} er tilføjet til ligaen`);
      setOpen(false);
      setSelectedUser(null);
      setQuery("");
      setCarNumber(null);
      setCarModel("");
      onDone();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const pickCfg = (key: string) => {
    const c = configs[Number(key)];
    if (!c) return;
    setCarClass(c.car_class);
    setCategory(c.driver_category);
    setCarNumber(null);
    setCarModel("");
  };
  const cfgIdx = configs.findIndex((c) => c.car_class === carClass && c.driver_category === category);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" className="gap-1">
          <UserPlus className="h-4 w-4" /> Tilføj bruger til liga
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Tilføj bruger til {(league as any)?.name ?? "liga"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label>Søg bruger</Label>
            <div className="relative">
              <Search className="absolute left-2 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => { setQuery(e.target.value); setSelectedUser(null); }}
                placeholder="Navn eller LMU-navn (mindst 2 tegn)"
                className="pl-8"
              />
            </div>
            {query.trim().length >= 2 && !selectedUser && (
              <div className="mt-1 max-h-40 overflow-y-auto rounded border border-border">
                {isFetching && <p className="p-2 text-xs text-muted-foreground">Søger…</p>}
                {!isFetching && (results ?? []).length === 0 && (
                  <p className="p-2 text-xs text-muted-foreground">Ingen brugere fundet.</p>
                )}
                {(results ?? []).map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => { setSelectedUser({ id: u.id, display_name: u.display_name }); setQuery(u.display_name ?? ""); }}
                    className="block w-full px-2 py-1.5 text-left text-sm hover:bg-accent"
                  >
                    <span className="font-medium">{u.display_name ?? "(uden navn)"}</span>
                    {u.lmu_name && <span className="ml-2 text-xs text-muted-foreground">LMU: {u.lmu_name}</span>}
                    {!u.approved && <Badge variant="outline" className="ml-2 text-[10px]">Ikke godkendt</Badge>}
                  </button>
                ))}
              </div>
            )}
            {selectedUser && (
              <p className="mt-1 text-xs text-emerald-600 dark:text-emerald-400">
                Valgt: {selectedUser.display_name ?? selectedUser.id}
              </p>
            )}
          </div>

          {configs.length > 0 ? (
            <div>
              <Label>Klasse · kategori</Label>
              <Select value={cfgIdx >= 0 ? String(cfgIdx) : ""} onValueChange={pickCfg}>
                <SelectTrigger><SelectValue placeholder="Vælg klasse" /></SelectTrigger>
                <SelectContent>
                  {configs.map((c, i) => (
                    <SelectItem key={i} value={String(i)}>{c.car_class} · {c.driver_category} (#{c.number_from}-{c.number_to})</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Ligaen har ingen klasse-konfiguration.</p>
          )}

          {cars.length > 0 && (
            <div>
              <Label>Bil</Label>
              <Select value={carModel} onValueChange={setCarModel}>
                <SelectTrigger><SelectValue placeholder={`Vælg ${carClass}-bil`} /></SelectTrigger>
                <SelectContent>
                  {cars.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}

          {selectedCfg && (
            <div className="space-y-2">
              <Label>Kørenummer</Label>
              <div className="grid grid-cols-8 gap-1 rounded-md border border-border p-2 max-h-48 overflow-y-auto">
                {Array.from({ length: selectedCfg.number_to - selectedCfg.number_from + 1 }, (_, i) => selectedCfg.number_from + i).map((n) => {
                  const isTaken = taken.includes(n);
                  const isSel = carNumber === n;
                  return (
                    <button
                      key={n}
                      type="button"
                      disabled={isTaken}
                      onClick={() => setCarNumber(n)}
                      className={`rounded px-1 py-1 text-xs ${isTaken ? "bg-muted text-muted-foreground line-through cursor-not-allowed" : isSel ? "bg-primary text-primary-foreground" : "bg-card border border-border hover:bg-accent"}`}
                    >
                      {n}
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-muted-foreground">{available.length} ledige · {taken.length} optaget</p>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button
            onClick={() => addMut.mutate()}
            disabled={!selectedUser || carNumber == null || (cars.length > 0 && !carModel) || addMut.isPending}
          >
            {addMut.isPending ? "Tilføjer…" : "Tilføj"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
