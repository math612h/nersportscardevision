import { useCallback, useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CreditCard } from "lucide-react";
import { createMembershipCheckout, getMembershipStatus } from "@/lib/membership.functions";
import { getStripeEnvironment } from "@/lib/stripe";
import { membershipReturnState } from "@/lib/membership";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./ui/dialog";
import { StripeEmbeddedCheckoutBox } from "./StripeEmbeddedCheckoutBox";
import { PaymentTestModeBanner } from "./PaymentTestModeBanner";

export function useLeagueMembership(leagueId: string, userId: string | undefined, gated: boolean) {
  const status = useServerFn(getMembershipStatus);
  const qc = useQueryClient();
  const [returned, setReturned] = useState<{ sessionId: string; environment: "sandbox" | "live" } | null>(null);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const sessionId = params.get("membership_session");
    const mode = params.get("membership_mode");
    if (sessionId && /^cs_(live|test)_/.test(sessionId) && (mode === "sandbox" || mode === "live")) setReturned({ sessionId, environment: mode });
    else setReturned(null);
  }, [leagueId]);
  const query = useQuery({
    queryKey: ["membership", leagueId, userId, returned], enabled: !!userId && gated,
    queryFn: () => status({ data: { leagueId, environment: returned?.environment ?? "live", ...(returned ? { sessionId: returned.sessionId } : {}) } }),
    staleTime: 0, refetchOnWindowFocus: true,
    refetchInterval: (q) => returned && !(returned.environment === "sandbox" && q.state.data?.orderStatus === "paid") && !q.state.data?.error && membershipReturnState(!!q.state.data?.active, q.state.data?.orderStatus ?? null) === "pending" ? 3000 : false,
  });
  useEffect(() => {
    if (query.data?.active) void qc.invalidateQueries({ queryKey: ["league-signups", leagueId] });
  }, [query.data?.active, qc, leagueId]);
  return { active: !!query.data?.active, loading: query.isPending && gated && !!userId, error: query.data?.error ?? null,
    returned: !!returned, testReturn: returned?.environment === "sandbox", orderStatus: query.data?.orderStatus ?? null };
}

export function MembershipPaymentButton({ leagueId, disabled = false }: { leagueId: string; disabled?: boolean }) {
  const create = useServerFn(createMembershipCheckout);
  const [open, setOpen] = useState(false);
  const [secret, setSecret] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setSecret(null); setError(null);
    async function load() {
      try {
        const result = await create({ data: { leagueId, environment: getStripeEnvironment(), origin: window.location.origin } });
        if (cancelled) return;
        if ("error" in result) setError(result.error); else setSecret(result.clientSecret);
      } catch (e) { if (!cancelled) setError(e instanceof Error ? e.message : "Betalingen kunne ikke åbnes."); }
    }
    void load();
    return () => { cancelled = true; };
  }, [open, leagueId, create]);
  const fetchClientSecret = useCallback(async () => {
    if (!secret) throw new Error("Betalingen er ikke klar.");
    return secret;
  }, [secret]);
  return <>
    <Button size="lg" disabled={disabled} onClick={() => setOpen(true)} className="gap-2"><CreditCard className="h-5 w-5" />Betal kontingent</Button>
    <Dialog open={open} onOpenChange={setOpen}><DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader><DialogTitle>Kontingent til LMU Danmark</DialogTitle></DialogHeader>
      <PaymentTestModeBanner />
      {error ? <p role="alert" className="text-destructive">{error}</p> : secret ? <StripeEmbeddedCheckoutBox fetchClientSecret={fetchClientSecret} /> : <p>Henter betaling…</p>}
    </DialogContent></Dialog>
  </>;
}