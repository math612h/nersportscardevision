export const LIVE_WEATHER_READING_LABEL = "LIVE Weather Reading";
export const LIVE_WEATHER_READING_DESCRIPTION =
  "Vejrudsigten fra banens lokation aflæses på afdelingsdagen og bruges til dagens afdeling. Derfor vises der ikke faste vejrikoner på forhånd.";

/** Text shown when a division's weather is read from the track location on race day. */
export function weatherOnDayLabel(_raceDate?: string | null): string {
  return LIVE_WEATHER_READING_LABEL;
}
