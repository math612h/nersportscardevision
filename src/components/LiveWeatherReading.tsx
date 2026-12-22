import { useId, useState } from "react";
import { HelpCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import {
  LIVE_WEATHER_READING_DESCRIPTION,
  LIVE_WEATHER_READING_LABEL,
} from "@/lib/weather-display";

export function LiveWeatherReading({ className = "" }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const contentId = useId();

  return (
    <span className={`inline-flex items-center gap-1.5 ${className}`}>
      <span>{LIVE_WEATHER_READING_LABEL}</span>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverAnchor asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-5 w-5 shrink-0 rounded-full text-muted-foreground hover:text-foreground"
            aria-label="Sådan fungerer LIVE Weather Reading"
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-controls={contentId}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              setOpen((current) => !current);
            }}
          >
            <HelpCircle className="h-3.5 w-3.5" />
          </Button>
        </PopoverAnchor>
        <PopoverContent id={contentId} align="start" className="w-72 text-sm">
          <p className="font-semibold">{LIVE_WEATHER_READING_LABEL}</p>
          <p className="mt-1 leading-relaxed text-muted-foreground">
            {LIVE_WEATHER_READING_DESCRIPTION}
          </p>
        </PopoverContent>
      </Popover>
    </span>
  );
}
