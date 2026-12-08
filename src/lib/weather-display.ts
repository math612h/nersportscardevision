import { format } from "date-fns";
import { da } from "date-fns/locale";

/** Text shown when a division's weather is read on race day. */
export function weatherOnDayLabel(raceDate: string | null | undefined): string {
  const d = raceDate ? new Date(raceDate) : null;
  return d && !isNaN(d.getTime()) ? `Aflæses ${format(d, "d. MMMM yyyy", { locale: da })}` : "Aflæses (dato for afdelingen)";
}
