import { isResultsPublished } from "@/lib/results-visibility";

type ImageDivision = { id: string; name: string; settings: any };

// Samme afgrænsning bruges til både kører- og teambilledet.
export function shareStandingsScope<T extends ImageDivision>(
  divisions: T[], separate: boolean, selectedId: string, dropRounds: number,
) {
  const available = divisions.filter(d => d.settings?.completed && isResultsPublished(d.settings) && Array.isArray(d.settings?.results));
  const selected = separate ? available.find(d => d.id === selectedId) ?? available[available.length - 1] : undefined;
  const completed = separate ? (selected ? [selected] : []) : available;
  const last = completed[completed.length - 1];
  return {
    available, completed, selected,
    drop: separate ? 0 : Math.max(0, Number(dropRounds) || 0),
    subtitle: selected ? selected.name : last ? `Efter ${last.name} · ${completed.length} afd.` : "Ingen afdelinger kørt",
  };
}