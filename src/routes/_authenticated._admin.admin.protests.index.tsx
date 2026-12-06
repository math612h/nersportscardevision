import { parseServerSetup, serverName, type ServerKey } from "@/lib/league-servers";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { ArrowLeft } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

type ProtestSearch = { liga?: string; afdeling?: string; server?: string };

export const Route = createFileRoute("/_authenticated/_admin/admin/protests/")({
  validateSearch: (search: Record<string, unknown>): ProtestSearch => ({
    server: typeof search["server"] === "string" ? search["server"] : undefined,
    liga: typeof search.liga === "string" && search.liga ? search.liga : undefined,
    afdeling: typeof search.afdeling === "string" && search.afdeling ? search.afdeling : undefined,
  }),
  head: () => ({ meta: [{ title: "Stewards · Protester | LMU Danmark" }, { name: "description", content: "Serveropdelte protestsager og afgørelser." }, { property: "og:title", content: "Stewards | LMU Danmark" }, { property: "og:description", content: "Serveropdelte protestsager og afgørelser." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: AdminProtests,
});

const ALL = "__alle__";

function AdminProtests() {
  const { isAdmin } = useAuth();
  const navigate = useNavigate({ from: Route.fullPath });
  const { liga, afdeling, server } = Route.useSearch();

  const { data } = useQuery({
    queryKey: ["protests-admin"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("protests")
        .select("*, divisions(id, name, leagues(id, name, server_setup)), protest_involved(id,response)")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });

  // Navne på klagere (submitted_by → profiles.display_name)
  const submitterIds = [...new Set((data ?? []).map((p: any) => p.submitted_by).filter(Boolean))];
  const { data: submitters } = useQuery({
    enabled: submitterIds.length > 0,
    queryKey: ["protest-submitters", submitterIds],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("id, display_name")
        .in("id", submitterIds);
      if (error) throw error;
      return data ?? [];
    },
  });
  const submitterName = new Map((submitters ?? []).map((s: any) => [s.id, s.display_name]));

  // Unikke ligaer og afdelinger udledt af de hentede protester
  const leagues = new Map<string, string>();
  const divisions = new Map<string, { name: string; leagueId: string | null }>();
  for (const p of data ?? []) {
    const d = (p as any).divisions;
    if (d?.leagues?.id) leagues.set(d.leagues.id, d.leagues.name);
    if (d?.id) divisions.set(d.id, { name: d.name, leagueId: d?.leagues?.id ?? null });
  }

  const visibleDivisions = liga
    ? [...divisions.entries()].filter(([, d]) => d.leagueId === liga)
    : [...divisions.entries()];

  const servers = new Map<string, string>();
  for (const p of data ?? []) {
    const l = (p as any).divisions?.leagues;
    if (!l || (liga && l.id !== liga)) continue;
    const key = (p as any).server_key;
    servers.set(`${l.id}|${key ?? 'legacy'}`, key ? serverName(parseServerSetup(l.server_setup), key as ServerKey) : 'Historisk · server ikke registreret');
  }
  const filtered = (data ?? []).filter((p: any) => {
    if (liga && p.divisions?.leagues?.id !== liga) return false;
    if (afdeling && p.divisions?.id !== afdeling) return false;
    if (server && `${p.divisions?.leagues?.id}|${p.server_key ?? "legacy"}` !== server) return false;
    return true;
  });

  const setLiga = (v: string) =>
    navigate({ search: { liga: v === ALL ? undefined : v, afdeling: undefined, server: undefined }, replace: true });
  const setAfdeling = (v: string) =>
    navigate({ search: (prev: ProtestSearch) => ({ ...prev, afdeling: v === ALL ? undefined : v }), replace: true });

  return (
    <div className="space-y-4">
      {isAdmin && (
        <Link to="/admin" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-3 w-3" /> Tilbage til admin
        </Link>
      )}
      <h1 className="text-2xl font-bold">Alle protester</h1>

      <div className="flex flex-wrap gap-2">
        <Select value={liga ?? ALL} onValueChange={setLiga}>
          <SelectTrigger className="w-[220px]"><SelectValue placeholder="Alle ligaer" /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Alle ligaer</SelectItem>
            {[...leagues.entries()].map(([id, name]) => (
              <SelectItem key={id} value={id}>{name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={afdeling ?? ALL} onValueChange={setAfdeling}>
          <SelectTrigger className="w-[220px]"><SelectValue placeholder="Alle afdelinger" /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Alle afdelinger</SelectItem>
            {visibleDivisions.map(([id, d]) => (
              <SelectItem key={id} value={id}>{d.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={server ?? ALL} onValueChange={v => navigate({ search: prev => ({ ...prev, server: v === ALL ? undefined : v }), replace: true })}>
          <SelectTrigger className="w-[220px]"><SelectValue placeholder="Alle servere" /></SelectTrigger>
          <SelectContent><SelectItem value={ALL}>Alle servere</SelectItem>{[...servers].map(([id, name]) => <SelectItem key={id} value={id}>{name}</SelectItem>)}</SelectContent>
        </Select>
      </div>

      {filtered.length === 0 && <p className="text-muted-foreground">Ingen protester.</p>}
      <div className="space-y-3">
        {filtered.map((p: any) => {
          const total = p.protest_involved?.length ?? 0;
          const answered = (p.protest_involved ?? []).filter((r: any) => r.response).length;
          return (
            <Link key={p.id} to="/admin/protests/$protestId" params={{ protestId: p.id }}>
              <Card className="cursor-pointer transition hover:border-primary">
                <CardHeader>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <CardTitle className="text-base">{p.divisions?.leagues?.name} · {p.divisions?.name}</CardTitle>
                      <CardDescription>{format(new Date(p.created_at), "dd MMM yyyy HH:mm")}{p.window_closes_at ? ` · Indsendelsesfrist ${format(new Date(p.window_closes_at), "dd MMM HH:mm")}` : ""}</CardDescription>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      <Badge variant="outline">{p.server_key ? serverName(parseServerSetup(p.divisions?.leagues?.server_setup), p.server_key) : "Historisk · server ikke registreret"}</Badge>
                      {p.lap_number != null && <Badge variant="outline">Omg. {p.lap_number}</Badge>}
                      {p.corner && <Badge variant="outline">{p.corner}</Badge>}
                      {p.status === "ruled"
                        ? <Badge>Afgjort</Badge>
                        : <Badge variant="secondary">Åben · {answered}/{total} svar</Badge>}
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="space-y-2 text-sm">
                  <div className="flex flex-wrap gap-x-4 gap-y-1">
                    <p>
                      <span className="text-muted-foreground">Klager:</span>{" "}
                      <span className="font-medium">{submitterName.get(p.submitted_by) ?? "Ukendt"}</span>
                    </p>
                    {p.involved_drivers && (
                      <p>
                        <span className="text-muted-foreground">Indklaget:</span>{" "}
                        <span className="font-medium">{p.involved_drivers}</span>
                      </p>
                    )}
                  </div>
                  <p className="line-clamp-2 whitespace-pre-wrap">{p.description}</p>
                </CardContent>
              </Card>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
