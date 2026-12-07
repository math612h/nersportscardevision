import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { BadgeCheck, Download, Eye } from "lucide-react";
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
  const [busy, setBusy] = useState<"all" | "active" | null>(null);
  const { data, isLoading, error } = useQuery({ queryKey: ["association-members"], queryFn: () => list() });
  const now = Date.now();
  const rows = (data ?? []).filter((m) => `${m.name ?? ""} ${m.email ?? ""}`.toLowerCase().includes(search.toLowerCase()));
  const activeCount = (data ?? []).filter((m) => m.validUntil && new Date(m.validUntil).getTime() > now).length;
  return <div className="space-y-6">
    <div className="flex items-center gap-3">
      <BadgeCheck className="h-6 w-6 text-primary" />
      <h1 className="text-2xl font-bold">Foreningens medlemmer</h1>
    </div>
    <p className="text-sm text-muted-foreground">{activeCount} aktive medlemmer · {(data ?? []).length} har betalt kontingent i alt</p>
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" className="gap-2" disabled={!data?.length || !!busy} onClick={() => { setBusy("active"); void downloadMembersPdf(data ?? [], true).finally(() => setBusy(null)); }}><Download className="h-4 w-4" />PDF – kun aktive</Button>
      <Button variant="outline" className="gap-2" disabled={!data?.length || !!busy} onClick={() => { setBusy("all"); void downloadMembersPdf(data ?? [], false).finally(() => setBusy(null)); }}><Download className="h-4 w-4" />PDF – alle medlemmer</Button>
    </div>
    <Input placeholder="Søg efter navn eller e-mail…" value={search} onChange={(e) => setSearch(e.target.value)} className="max-w-sm" />
    {isLoading ? <p className="text-muted-foreground">Indlæser…</p> : error ? <p role="alert" className="text-destructive">{(error as Error).message}</p> :
      <div className="space-y-2">
        {rows.map((m) => {
          const active = !!m.validUntil && new Date(m.validUntil).getTime() > now;
          return <Card key={m.userId}><CardContent className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2"><span className="truncate font-medium">{m.name || "(uden navn)"}</span>
                {active ? <Badge className="bg-green-600 text-white text-xs">Aktiv</Badge> : <Badge variant="outline" className="text-xs">Udløbet</Badge>}</div>
              {m.email && <p className="truncate text-sm">{m.email}</p>}
              <p className="text-sm text-muted-foreground">{active ? "Udløber" : "Udløb"} {fmt(m.validUntil)} · senest betalt {fmt(m.lastPaid)}</p>
            </div>
            <Link to="/admin/brugere/$userId" params={{ userId: m.userId }}><Button variant="ghost" size="icon" aria-label="Se brugerdata"><Eye className="h-4 w-4" /></Button></Link>
          </CardContent></Card>;
        })}
        {rows.length === 0 && <p className="text-muted-foreground">Ingen medlemmer endnu.</p>}
      </div>}
  </div>;
}

type Member = { name: string | null; email: string | null; firstPaid: string | null; validUntil: string | null };

async function downloadMembersPdf(members: Member[], onlyActive: boolean) {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const now = Date.now();
  const rows = members.filter((m) => !onlyActive || (!!m.validUntil && new Date(m.validUntil).getTime() > now))
    .sort((a, b) => (a.name ?? "").localeCompare(b.name ?? "", "da"));
  const activeCount = members.filter((m) => m.validUntil && new Date(m.validUntil).getTime() > now).length;
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const short = (d: string | null) => d ? new Date(d).toLocaleDateString("da-DK", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Copenhagen" }) : "-";
  const fit = (t: string, w: number, f = font, size = 9) => { let s = t; while (s.length > 1 && f.widthOfTextAtSize(s, size) > w) s = s.slice(0, -1); return s === t ? t : s.slice(0, -1) + "…"; };
  const cols = [{ x: 40, w: 150, h: "Navn" }, { x: 195, w: 175, h: "E-mail" }, { x: 375, w: 45, h: "Status" }, { x: 425, w: 65, h: "Indmeldt" }, { x: 495, w: 65, h: "Udløber" }];
  let page = doc.addPage([595, 842]);
  let y = 800;
  page.drawText("LMU Danmark – Medlemsfortegnelse", { x: 40, y, size: 16, font: bold });
  y -= 20;
  page.drawText(`Udtrukket ${short(new Date().toISOString())} · ${activeCount} aktive · ${members.length} i alt${onlyActive ? " · viser kun aktive" : ""}`, { x: 40, y, size: 10, font, color: rgb(0.35, 0.35, 0.35) });
  y -= 28;
  const header = () => { cols.forEach((c) => page.drawText(c.h, { x: c.x, y, size: 9, font: bold })); y -= 6; page.drawLine({ start: { x: 40, y }, end: { x: 555, y }, thickness: 0.5 }); y -= 14; };
  header();
  for (const m of rows) {
    if (y < 50) { page = doc.addPage([595, 842]); y = 800; header(); }
    const active = !!m.validUntil && new Date(m.validUntil).getTime() > now;
    const vals = [m.name || "(uden navn)", m.email ?? "", active ? "Aktiv" : "Udløbet", short(m.firstPaid), short(m.validUntil)];
    cols.forEach((c, i) => page.drawText(fit(vals[i] ?? "", c.w), { x: c.x, y, size: 9, font }));
    y -= 15;
  }
  const bytes = await doc.save();
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
  const a = document.createElement("a");
  a.href = url; a.download = `lmu-danmark-medlemmer-${new Date().toISOString().slice(0, 10)}.pdf`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
