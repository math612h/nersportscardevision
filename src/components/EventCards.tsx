import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { Trophy } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

type CardLeague = {
  id: string;
  name: string;
  card_image_url: string;
  separate_division_standings: boolean;
};

/** Spillekort for alle offentlige ligaer med et forsidekort-billede. */
export function EventCards() {
  const navigate = useNavigate();
  const { data: leagues = [] } = useQuery({
    queryKey: ["home-event-cards"],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("leagues")
        .select("id, name, card_image_url, separate_division_standings, sort_order, created_at")
        .eq("published", true)
        .not("card_image_url", "is", null)
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: false });
      if (error) throw error;
      const rows = (data ?? []) as CardLeague[];
      const paths = rows.map((r) => r.card_image_url).filter((p) => !/^https?:\/\//.test(p));
      const signed = new Map<string, string>();
      if (paths.length) {
        const { data: s } = await supabase.storage
          .from("league-banners")
          .createSignedUrls(paths, 60 * 60 * 24);
        for (const x of s ?? []) if (x.path && x.signedUrl) signed.set(x.path, x.signedUrl);
      }
      return rows.map((r) => ({
        ...r,
        src: /^https?:\/\//.test(r.card_image_url) ? r.card_image_url : signed.get(r.card_image_url) ?? null,
      }));
    },
  });

  if (leagues.length === 0) return null;

  return (
    <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {leagues.map((l) => (
        <div
          key={l.id}
          role="link"
          tabIndex={0}
          aria-label={l.name}
          onClick={() => navigate({ to: "/ligaer/$leagueId", params: { leagueId: l.id } })}
          onKeyDown={(e) => {
            if (e.key === "Enter") navigate({ to: "/ligaer/$leagueId", params: { leagueId: l.id } });
          }}
          className="group relative aspect-[5/7] cursor-pointer overflow-hidden rounded-xl border border-border bg-muted shadow-sm transition hover:-translate-y-0.5 hover:shadow-lg focus-visible:outline-2 focus-visible:outline-primary"
        >
          {l.src && (
            <img src={l.src} alt={l.name} loading="lazy" className="h-full w-full object-cover" />
          )}
          <div className="absolute inset-x-0 bottom-0 flex flex-col gap-1.5 bg-linear-to-t from-black/80 via-black/50 to-transparent p-2 pt-8 sm:flex-row sm:p-3">
            <Link
              to="/ligaer/$leagueId"
              params={{ leagueId: l.id }}
              onClick={(e) => e.stopPropagation()}
              className="flex-1 rounded-md bg-primary px-2 py-1.5 text-center text-xs font-semibold text-primary-foreground hover:bg-primary/90 sm:text-sm"
            >
              Tilmeld
            </Link>
            {!l.separate_division_standings && (
              <Link
                to="/ligaer/$leagueId/stillinger"
                params={{ leagueId: l.id }}
                onClick={(e) => e.stopPropagation()}
                className="flex flex-1 items-center justify-center gap-1 rounded-md border border-white/30 bg-black/40 px-2 py-1.5 text-xs font-semibold text-white backdrop-blur-sm hover:bg-black/60 sm:text-sm"
              >
                <Trophy className="h-3.5 w-3.5" /> Stilling
              </Link>
            )}
          </div>
        </div>
      ))}
    </section>
  );
}
