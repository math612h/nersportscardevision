import type { EventSettings } from "@/lib/tracks";
import { groupedPrizePools, prizeCount } from "@/lib/prize-pools";
import { usePrizeSponsors } from "@/hooks/use-prize-sponsors";
import { Gift, ChevronDown } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";

export function PrizePoolsView({ settings }: { settings: EventSettings }) {
  const { data: sponsors = [] } = usePrizeSponsors();
  const total = prizeCount(settings);
  if (!total) return null;
  const groups = groupedPrizePools(settings, sponsors);
  return <section id="praemier">
    <Collapsible defaultOpen><Card>
      <CollapsibleTrigger className="group flex w-full items-center justify-between gap-2 p-4 text-left hover:bg-muted/30">
        <div className="flex items-center gap-2 text-primary"><Gift className="h-4 w-4" /><span className="text-xs font-semibold uppercase tracking-[0.18em]">Præmier</span><Badge variant="outline" className="text-[10px]">{total} præmier</Badge></div>
        <ChevronDown className="h-4 w-4 text-muted-foreground transition group-data-[state=open]:rotate-180" />
      </CollapsibleTrigger>
      <CollapsibleContent><CardContent className="space-y-5 border-t border-border py-4">
        {groups.map((group) => <section key={group.id} className="space-y-3" aria-label={`Præmier fra ${group.name}`}>
          <h3 className="text-base font-semibold text-primary">{group.name}</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            {(["podium", "raffle"] as const).map((kind) => group[kind].length > 0 && <div key={kind} className="space-y-2">
              <h4 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">{kind === "podium" ? "Podiepræmier" : "Lodtrækningspræmier"}</h4>
              <ul className="space-y-2">{(kind === "podium" ? [...group.podium].sort((a,b) => a.position - b.position) : group.raffle).map((item, i) => <li key={i} className="flex items-start gap-3 rounded-md border border-border bg-muted/20 px-3 py-2 text-sm">
                <span className="mt-0.5 inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-primary/15 px-1.5 text-[10px] font-semibold text-primary">{typeof item === "string" ? i + 1 : `P${item.position}`}</span>
                <span className="min-w-0 break-words leading-snug">{typeof item === "string" ? item : item.text}</span>
              </li>)}</ul>
            </div>)}
          </div>
        </section>)}
      </CardContent></CollapsibleContent>
    </Card></Collapsible>
  </section>;
}
