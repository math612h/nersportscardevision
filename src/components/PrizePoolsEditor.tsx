import { usePrizeSponsors } from "@/hooks/use-prize-sponsors";
import type { EventSettings } from "@/lib/tracks";
import { movePrize, prizePools, withPrizePools, type PrizePool } from "@/lib/prize-pools";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";


export function PrizePoolsEditor({ value, onChange }: { value: EventSettings; onChange: (next: EventSettings) => void }) {
  const { data: sponsors = [], isError } = usePrizeSponsors();
  const pools = prizePools(value);
  const save = (next: PrizePool[]) => onChange(withPrizePools(value, next));
  const update = (id: string, next: Partial<PrizePool>) => save(pools.map((p) => p.id === id ? { ...p, ...next } : p));
  const nextPosition = Math.max(0, ...pools.flatMap((p) => p.podium.map((prize) => prize.position))) + 1;
  return <div className="space-y-4">
    <p className="text-xs text-muted-foreground">Saml præmierne under deres sponsor. Sponsorens navn vises én gang over puljen.</p>
    {isError && <p role="alert" className="text-sm text-destructive">Sponsorlisten kunne ikke hentes. Præmierne kan stadig redigeres.</p>}
    {pools.map((pool, poolIndex) => <section key={pool.id} className="space-y-3 rounded-md border border-border p-3" aria-label={`Præmiepulje ${poolIndex + 1}`}>
      <div className="flex flex-wrap items-center gap-2">
        <Select value={pool.sponsor_id ?? "none"} onValueChange={(id) => update(pool.id, { sponsor_id: id === "none" ? null : id, sponsor_name: sponsors.find((s) => s.id === id)?.name ?? null })}>
          <SelectTrigger aria-label={`Sponsor for pulje ${poolIndex + 1}`} className="min-w-0 flex-1"><SelectValue placeholder="Vælg sponsor" /></SelectTrigger>
          <SelectContent><SelectItem value="none">Uden sponsor</SelectItem>
            {pool.sponsor_id && !sponsors.some((s) => s.id === pool.sponsor_id) && <SelectItem value={pool.sponsor_id}>{pool.sponsor_name ?? "Tidligere sponsor"}</SelectItem>}
            {sponsors.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
          </SelectContent>
        </Select>
        <Button type="button" variant="outline" size="sm" disabled={pool.podium.length > 0 || pool.raffle.length > 0} onClick={() => save(pools.filter((p) => p.id !== pool.id))}>Fjern tom pulje</Button>
      </div>
      {(["podium", "raffle"] as const).map((kind) => <div key={kind} className="space-y-2">
        <h3 className="text-sm font-semibold">{kind === "podium" ? "Podiepræmier" : "Lodtrækningspræmier"}</h3>
        {pool[kind].map((item, index) => <div key={index} className="flex flex-wrap gap-2">
          {kind === "podium" && <Input type="number" min={1} max={100} aria-label={`Placering for podiepræmie ${index + 1} i pulje ${poolIndex + 1}`} className="w-20" value={pool.podium[index]?.position ?? 1} onChange={(e) => update(pool.id, { podium: pool.podium.map((p, i) => i === index ? { ...p, position: Math.min(100, Math.max(1, Number(e.target.value) || 1)) } : p) })} />}
          <Input className="min-w-0 flex-1 basis-40" aria-label={`${kind === "podium" ? "Podiepræmie" : "Lodtrækningspræmie"} ${index + 1} i pulje ${poolIndex + 1}`} value={typeof item === "string" ? item : item.text} onChange={(e) => kind === "podium" ? update(pool.id, { podium: pool.podium.map((p, i) => i === index ? { ...p, text: e.target.value } : p) }) : update(pool.id, { raffle: pool.raffle.map((p, i) => i === index ? e.target.value : p) })} />
          {pools.length > 1 && <Select value={pool.id} onValueChange={(id) => save(movePrize(pools, pool.id, id, kind, index))}>
            <SelectTrigger aria-label={`Flyt ${kind === "podium" ? "podiepræmie" : "lodtrækningspræmie"} ${index + 1} fra pulje ${poolIndex + 1}`} className="w-36"><SelectValue /></SelectTrigger>
            <SelectContent>{pools.map((p, i) => <SelectItem key={p.id} value={p.id}>{p.sponsor_name ?? `Pulje ${i + 1}`}</SelectItem>)}</SelectContent>
          </Select>}
          <Button type="button" variant="outline" size="sm" onClick={() => kind === "podium" ? update(pool.id, { podium: pool.podium.filter((_, i) => i !== index) }) : update(pool.id, { raffle: pool.raffle.filter((_, i) => i !== index) })}>Fjern</Button>
        </div>)}
        <Button type="button" variant="outline" size="sm" onClick={() => kind === "podium" ? update(pool.id, { podium: [...pool.podium, { text: "", position: nextPosition }] }) : update(pool.id, { raffle: [...pool.raffle, ""] })}>{kind === "podium" ? "Tilføj podiepræmie" : "Tilføj lodtrækningspræmie"}</Button>
      </div>)}
    </section>)}
    <Button type="button" variant="outline" className="w-full" onClick={() => save([...pools, { id: crypto.randomUUID(), sponsor_id: null, sponsor_name: null, podium: [], raffle: [] }])}>Tilføj sponsorpulje</Button>
  </div>;
}
