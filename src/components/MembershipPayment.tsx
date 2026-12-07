import { useCallback, useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CreditCard, FileText } from "lucide-react";
import statutesAsset from "@/assets/vedtaegter-lmu-danmark.pdf.asset.json";
import { Checkbox } from "./ui/checkbox";
import { Input } from "./ui/input";
import { supabase } from "@/integrations/supabase/client";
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
  const [accepted, setAccepted] = useState(false);
  const [proceed, setProceed] = useState(false);
  const [needsEmail, setNeedsEmail] = useState(false);
  const [email, setEmail] = useState("");
  useEffect(() => { if (!open) { setProceed(false); setAccepted(false); } }, [open]);
  useEffect(() => {
    if (!open) return;
    void supabase.auth.getUser().then(({ data }) => setNeedsEmail(!(data.user?.email && data.user.email_confirmed_at)));
  }, [open]);
  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  useEffect(() => {
    if (!open || !proceed) return;
    let cancelled = false;
    setSecret(null); setError(null);
    async function load() {
      try {
        const result = await create({ data: { leagueId, environment: getStripeEnvironment(), origin: window.location.origin, ...(needsEmail ? { email: email.trim() } : {}) } });
        if (cancelled) return;
        if ("error" in result) setError(result.error); else setSecret(result.clientSecret);
      } catch (e) { if (!cancelled) setError(e instanceof Error ? e.message : "Betalingen kunne ikke åbnes."); }
    }
    void load();
    return () => { cancelled = true; };
  }, [open, proceed, leagueId, create, needsEmail, email]);
  const fetchClientSecret = useCallback(async () => {
    if (!secret) throw new Error("Betalingen er ikke klar.");
    return secret;
  }, [secret]);
  return <>
    <Button size="lg" disabled={disabled} onClick={() => setOpen(true)} className="gap-2"><CreditCard className="h-5 w-5" />Betal kontingent</Button>
    <Dialog open={open} onOpenChange={setOpen}><DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader><DialogTitle>Kontingent til LMU Danmark</DialogTitle></DialogHeader>
      <PaymentTestModeBanner />
      {!proceed ? <div className="space-y-4 text-sm">
        <p>Kontingentet er <strong>150 kr.</strong> og giver medlemskab af LMU Danmark i <strong>6 måneder</strong> fra betalingsdagen.</p>
        <p>Det er <strong>ikke et abonnement</strong> – der trækkes ikke automatisk penge igen. Når medlemskabet udløber, skal du selv forny det ved at betale kontingent på ny.</p>
        <p>Som medlem accepterer du foreningens vedtægter. Læs dem her:</p>
        <a href={statutesAsset.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-md border px-3 py-2 font-medium text-primary hover:bg-muted"><FileText className="h-4 w-4" />Vedtægter for LMU Danmark (PDF)</a>
        <label className="flex items-start gap-2"><Checkbox checked={accepted} onCheckedChange={(v) => setAccepted(v === true)} className="mt-0.5" /><span>Jeg har læst og accepterer vedtægterne og forstår, at medlemskabet ikke fornyes automatisk.</span></label>
        {needsEmail && <div className="space-y-1"><label htmlFor="membership-email" className="font-medium">Din e-mail (påkrævet)</label>
          <Input id="membership-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="navn@eksempel.dk" />
          <p className="text-xs text-muted-foreground">Din profil mangler en e-mail. Vi sender din velkomstmail og medlemsinformation hertil.</p></div>}
        <Button size="lg" className="w-full gap-2" disabled={!accepted || (needsEmail && !emailValid)} onClick={() => setProceed(true)}><CreditCard className="h-5 w-5" />Betal 150 kr.</Button>
      </div> : error ? <p role="alert" className="text-destructive">{error}</p> : secret ? <StripeEmbeddedCheckoutBox fetchClientSecret={fetchClientSecret} /> : <p>Henter betaling…</p>}
    </DialogContent></Dialog>
  </>;
}