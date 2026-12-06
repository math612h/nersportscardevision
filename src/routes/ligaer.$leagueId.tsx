import { createFileRoute, Link, Outlet, useParams } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Eye } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { canViewLeague } from "@/lib/league-preview";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/ligaer/$leagueId")({
  component: LeagueAccessGate,
});

function LeagueAccessGate() {
  const { leagueId } = useParams({ from: "/ligaer/$leagueId" });
  const { isAdmin, loading } = useAuth();
  const { data: league, isLoading } = useQuery({
    queryKey: ["league-access", leagueId],
    enabled: !loading,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("leagues")
        .select("id,published")
        .eq("id", leagueId)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  if (loading || isLoading) {
    return <p className="py-12 text-center text-sm text-muted-foreground">Henter liga…</p>;
  }

  if (!canViewLeague(league ?? null, isAdmin)) {
    return (
      <div className="mx-auto max-w-lg space-y-4 rounded-xl border border-border bg-card p-8 text-center">
        <h1 className="text-xl font-bold">Ligaen er ikke tilgængelig</h1>
        <p className="text-sm text-muted-foreground">
          Ligaen er under opbygning og kan kun ses af administratorer.
        </p>
        <Button asChild variant="outline" size="sm">
          <Link to="/"><ArrowLeft className="h-4 w-4" /> Tilbage til forsiden</Link>
        </Button>
      </div>
    );
  }

  return (
    <>
      {league && !league.published && isAdmin && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary/40 bg-primary/10 px-4 py-3">
          <div className="flex items-center gap-2 text-sm">
            <Eye className="h-4 w-4 shrink-0 text-primary" />
            <span><strong>Admin-preview:</strong> Ligaen er under opbygning og kan kun ses af admins.</span>
          </div>
          <Button asChild variant="outline" size="sm">
            <Link to="/admin/ligaer">Tilbage til ligaadministration</Link>
          </Button>
        </div>
      )}
      <Outlet />
    </>
  );
}
