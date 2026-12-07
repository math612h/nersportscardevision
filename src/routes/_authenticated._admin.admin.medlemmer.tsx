import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft, BadgeCheck, Eye } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { listAssociationMembers } from "@/lib/members.functions";

export const Route = createFileRoute("/_authenticated/_admin/admin/medlemmer")({ component: MembersPage });

const fmt = (d: string | null) => d ? new Date(d).toLocaleDateString("da-DK", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Copenhagen" }) : "–";

function MembersPage() {
  const list = useServerFn(listAssociationMembers);
  const [search, setSearch] = useState("");
  const { data, isLoading, error } = useQuery({ queryKey: ["association-members"], queryFn: () => list() });
  const now = Date.now();
  const rows = (data ?? []).filter((m) => (m.name ?? "").toLowerCase().includes(search.toLowerCase()));
  const activeCount = (data ?? []).filter((m) => m.validUntil && new Date(m.validUntil).getTime() > now).length;
  return <div className="space-y-6">
    <div className="flex items-center gap-3">
      <Link to="/admin/brugere"><Button variant="outline" size="icon" aria-label="Tilbage til brugere"><ArrowLeft className="h-4 w-4" /></Button></Link>
      <BadgeCheck className="h-6 w-6 text-primary" />
      <h1 className="text-2xl font-bold">Foreningens medlemmer</h1>
    </div>
    <p className="text-sm text-muted-foreground">{activeCount} aktive medlemmer · {(data ?? []).length} har betalt kontingent i alt</p>
    <Input placeholder="Søg efter navn…" value={search} onChange={(e) => setSearch(e.target.value)} className="max-w-sm" />
    {isLoading ? <p className="text-muted-foreground">Indlæser…</p> : error ? <p role="alert" className="text-destructive">{(error as Error).message}</p> :
      <div className="space-y-2">
        {rows.map((m) => {
          const active = !!m.validUntil && new Date(m.validUntil).getTime() > now;
          return <Card key={m.userId}><CardContent className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2"><span className="truncate font-medium">{m.name || "(uden navn)"}</span>
                {active ? <Badge className="bg-green-600 text-white text-xs">Aktiv</Badge> : <Badge variant="outline" className="text-xs">Udløbet</Badge>}</div>
              <p className="text-sm text-muted-foreground">{active ? "Udløber" : "Udløb"} {fmt(m.validUntil)} · senest betalt {fmt(m.lastPaid)}</p>
            </div>
            <Link to="/admin/brugere/$userId" params={{ userId: m.userId }}><Button variant="ghost" size="icon" aria-label="Se brugerdata"><Eye className="h-4 w-4" /></Button></Link>
          </CardContent></Card>;
        })}
        {rows.length === 0 && <p className="text-muted-foreground">Ingen medlemmer endnu.</p>}
      </div>}
  </div>;
}
