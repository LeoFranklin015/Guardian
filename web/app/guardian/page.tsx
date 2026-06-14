"use client";

import { useEffect, useState } from "react";
import {
  ShieldCheck, Wallet, Copy, ArrowUpRight, CheckCircle2, ShieldAlert, Ban,
  MessageCircle, Pencil, Loader2, Check,
} from "lucide-react";
import { toast } from "sonner";
import { Header } from "@/components/dashboard/header";
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardAction } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogTrigger, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { ward, BASESCAN, shortAddr, shortTx, type Bounds, type Alert, type ActivityEvent } from "@/lib/demo";
import { grantUsdcDelegation, persistGrant, DELEGATE, type Grant } from "@/lib/chain";
import { api } from "@/lib/api";
import { useWallet } from "@/components/dashboard/wallet-provider";

const DEFAULT_DRAFT: Bounds = { capUsdc: "10", perTxLimitUsdc: "5", approvedMerchants: [], expiresAt: Date.parse("2026-09-30") };

function useCountUp(target: number, run: boolean) {
  const [v, setV] = useState(0);
  useEffect(() => {
    if (!run) { setV(target); return; }
    let raf = 0; const start = performance.now(); const dur = 900;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / dur);
      setV(target * (1 - Math.pow(1 - p, 3)));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, run]);
  return v;
}

const KIND = {
  purchase: { icon: CheckCircle2, cls: "text-emerald-600", chip: "bg-emerald-50 text-emerald-700" },
  refused: { icon: Ban, cls: "text-red-600", chip: "bg-red-50 text-red-700" },
  flagged: { icon: ShieldAlert, cls: "text-amber-600", chip: "bg-amber-50 text-amber-700" },
} as const;

export default function GuardianPage() {
  const [granted, setGranted] = useState(false);
  const [bounds, setBounds] = useState<Bounds | null>(null);
  const [activity, setActivity] = useState<ActivityEvent[]>([]);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [merchantList, setMerchantList] = useState<{ id: string; name: string }[]>([]);
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<"idle" | "connecting" | "signing" | "granted">("idle");
  const [owner, setOwner] = useState<string | null>(null);
  const [guardianAddr, setGuardianAddr] = useState<string | null>(null);
  const [grant, setGrant] = useState<Grant | null>(null);
  const [draft, setDraft] = useState<Bounds>(DEFAULT_DRAFT);
  const wallet = useWallet();

  // All data comes from the backend DB. No demo fallback.
  useEffect(() => {
    api.getActivity().then(setActivity).catch(() => toast.error("Couldn't load activity — is `npm run api` running on :4000?"));
    api.getAlerts().then(setAlerts).catch(() => {});
    api.getMerchants().then((ms) => setMerchantList(ms.map((m) => ({ id: m.id, name: m.name })))).catch(() => {});
    api.getGrant().then((g) => {
      if (!g?.grant) return;
      setGrant(g.grant as unknown as Grant);
      setGuardianAddr(g.grant.guardianSmartAccount);
      if (g.grant.owner) setOwner(g.grant.owner);
      if (g.bounds) { setBounds(g.bounds as Bounds); setDraft(g.bounds as Bounds); }
      setGranted(true);
    }).catch(() => {});
  }, []);

  // Reflect a header-initiated connect in the delegation card.
  useEffect(() => {
    if (!wallet.connection) return;
    setGuardianAddr(wallet.connection.smartAccountAddress);
    setOwner(wallet.connection.owner);
  }, [wallet.connection]);

  const spent = activity.filter((a) => a.kind === "purchase").reduce((s, a) => s + Number(a.amountUsdc ?? 0), 0);
  const cap = bounds ? Number(bounds.capUsdc) : 0;
  const remaining = useCountUp(Math.max(cap - spent, 0), granted && cap > 0);
  const pct = cap > 0 ? Math.min(100, (spent / cap) * 100) : 0;

  function toggleMerchant(id: string, name: string) {
    setDraft((d) => {
      const has = d.approvedMerchants.some((m) => m.id === id);
      return { ...d, approvedMerchants: has ? d.approvedMerchants.filter((m) => m.id !== id) : [...d.approvedMerchants, { id, name }] };
    });
  }

  async function connectAndGrant() {
    setStep("connecting");
    try {
      // 1. Reuse the header connection, or connect now (Smart Accounts Kit builds the Hybrid SA).
      const conn = wallet.connection ?? (await wallet.connect());
      setOwner(conn.owner);
      setGuardianAddr(conn.smartAccountAddress);

      // 2. Guardian signs the scoped USDC-transfer delegation in MetaMask (EIP-712 popup).
      setStep("signing");
      const g = await grantUsdcDelegation(conn, draft.capUsdc);

      // 3. Save to the DB (throws if the API is unreachable).
      await persistGrant(g, draft);

      setGrant(g);
      setBounds(draft);
      setGranted(true);
      setStep("granted");
      // Merchant approvals were synced server-side from the granted bounds.
      api.getMerchants().then((ms) => setMerchantList(ms.map((m) => ({ id: m.id, name: m.name })))).catch(() => {});
      toast.success("Delegation granted", { description: `Scoped to $${draft.capUsdc} USDC — signed in MetaMask, saved to the database.` });
    } catch (e) {
      setStep("idle");
      const err = e as { code?: number; message?: string };
      const rejected = err?.code === 4001 || /reject|denied/i.test(err?.message ?? "");
      toast.error(rejected ? "Signature rejected in MetaMask" : (err?.message ?? "Grant failed"));
    }
  }

  function resolveAlert(id: string, status: "approved" | "denied") {
    setAlerts((a) => a.map((x) => (x.id === id ? { ...x, status } : x)));
    api.resolveAlert(id, status).catch(() => {});
    toast[status === "approved" ? "success" : "message"](status === "approved" ? "Approved" : "Denied & dismissed");
  }

  function openModal() {
    setDraft(bounds ?? DEFAULT_DRAFT);
    setStep("idle"); // always show the connect/grant button when opening
    setOpen(true);
  }

  return (
    <>
      <Header />
      <main className="mx-auto max-w-6xl px-6 py-10">
        <div className="mb-8 flex items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-4xl tracking-tight">Guardian Console</h1>
            <p className="mt-2 max-w-xl text-muted-foreground">
              Scope a spending bound once. Your ward pays over WhatsApp — the agent can never cross it.
            </p>
          </div>
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <Button onClick={openModal} size="lg">
                <ShieldCheck className="h-4 w-4" /> {granted ? "Edit bounds & re-grant" : "Set bounds & grant"}
              </Button>
            </DialogTrigger>
            <GrantModal {...{ draft, setDraft, step, owner, grant, guardianAddr, merchantList, connectAndGrant, toggleMerchant, setOpen }} />
          </Dialog>
        </div>

        <div className="grid gap-5 lg:grid-cols-3">
          {/* ward */}
          <Card className="hover-lift">
            <CardHeader>
              <CardTitle className="text-base">Ward</CardTitle>
              <CardDescription>Interacts only over WhatsApp</CardDescription>
            </CardHeader>
            <CardContent className="flex items-center gap-3">
              <span className="grid h-12 w-12 place-items-center rounded-full bg-muted font-display text-lg">GJ</span>
              <div>
                <div className="font-medium">{ward.name}</div>
                <div className="flex items-center gap-1.5 text-sm text-muted-foreground"><MessageCircle className="h-3.5 w-3.5" /> {ward.whatsapp}</div>
              </div>
            </CardContent>
          </Card>

          {/* delegation status */}
          <Card className="hover-lift lg:col-span-2">
            <CardHeader>
              <CardTitle className="text-base">Delegation</CardTitle>
              <CardDescription>The on-chain authority + bound (MetaMask Smart Accounts Kit · ERC-7710)</CardDescription>
              <CardAction>
                <Badge className={granted ? "bg-emerald-50 text-emerald-700" : "bg-muted text-muted-foreground"}>
                  {granted ? <><Check className="h-3 w-3" /> Active</> : "Not granted"}
                </Badge>
              </CardAction>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex items-center justify-between rounded-sm bg-muted px-3 py-2.5">
                <span className="text-sm text-muted-foreground">Guardian smart account</span>
                {guardianAddr ? (
                  <button
                    onClick={() => { navigator.clipboard?.writeText(guardianAddr); toast.success("Address copied"); }}
                    className="inline-flex items-center gap-2 font-mono text-xs hover:text-foreground"
                  >
                    {shortAddr(guardianAddr)} <Copy className="h-3.5 w-3.5 opacity-60" />
                  </button>
                ) : (
                  <span className="text-xs text-muted-foreground">Connect MetaMask to view</span>
                )}
              </div>
              <div className="flex items-center justify-between rounded-sm bg-muted px-3 py-2.5">
                <span className="text-sm text-muted-foreground">Delegate · 1Shot relayer target</span>
                <span className="font-mono text-xs text-muted-foreground">{shortAddr(DELEGATE)}</span>
              </div>
              {grant && (
                <div className="flex items-center justify-between rounded-sm bg-emerald-50 px-3 py-2.5 text-emerald-800">
                  <span className="inline-flex items-center gap-1.5 text-sm"><Check className="h-3.5 w-3.5" /> Signed delegation</span>
                  <span className="font-mono text-xs">{shortTx(grant.signature)}</span>
                </div>
              )}
              <p className="text-xs text-muted-foreground">
                Fund the smart account with USDC. Payments move <span className="text-foreground">directly to the seller</span> via the
                1Shot relayer — gas paid in USDC, your key never leaves MetaMask.
              </p>
            </CardContent>
          </Card>

          {/* bounds */}
          <Card className="hover-lift lg:col-span-2">
            <CardHeader>
              <CardTitle className="text-base">Bounds</CardTitle>
              <CardDescription>Enforced on-chain by caveat — out-of-scope reverts</CardDescription>
              <CardAction><Button variant="ghost" size="sm" onClick={openModal}><Pencil className="h-3.5 w-3.5" /> {granted ? "Edit" : "Set"}</Button></CardAction>
            </CardHeader>
            {bounds ? (
              <CardContent className="grid grid-cols-2 gap-4 text-sm">
                <div><div className="text-muted-foreground">Monthly cap</div><div className="font-display text-xl">${bounds.capUsdc}</div></div>
                <div><div className="text-muted-foreground">Per-transaction</div><div className="font-display text-xl">${bounds.perTxLimitUsdc}</div></div>
                <div className="col-span-2">
                  <div className="text-muted-foreground">Approved merchants</div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {bounds.approvedMerchants.length === 0
                      ? <span className="text-xs text-muted-foreground">none</span>
                      : bounds.approvedMerchants.map((m) => <Badge key={m.id} variant="secondary">{m.name}</Badge>)}
                  </div>
                </div>
                <div className="col-span-2"><div className="text-muted-foreground">Expires</div><div>{new Date(bounds.expiresAt).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })}</div></div>
              </CardContent>
            ) : (
              <CardContent className="text-sm text-muted-foreground">
                No bound set yet. Connect MetaMask and grant a scoped delegation to begin.
              </CardContent>
            )}
          </Card>

          {/* budget */}
          <Card className="hover-lift">
            <CardHeader><CardTitle className="text-base">Remaining budget</CardTitle></CardHeader>
            <CardContent>
              <div className="font-display text-5xl tracking-tight">${remaining.toFixed(2)}</div>
              <div className="mt-1 text-sm text-muted-foreground">{bounds ? `of $${bounds.capUsdc} this month` : "no cap set"}</div>
              <Progress value={pct} className="mt-4" />
              <div className="mt-2 text-xs text-muted-foreground">${spent.toFixed(2)} spent</div>
            </CardContent>
          </Card>
        </div>

        {/* activity */}
        <Card className="mt-5">
          <CardHeader>
            <CardTitle className="text-base">Activity</CardTitle>
            <CardDescription>Every request the agent handled — paid, refused, or flagged.</CardDescription>
          </CardHeader>
          <CardContent className="divide-y divide-border">
            {activity.length === 0 ? (
              <div className="py-8 text-center text-sm text-muted-foreground">No activity yet.</div>
            ) : activity.map((e) => {
              const K = KIND[e.kind]; const Icon = K.icon;
              return (
                <div key={e.id} className="flex items-center gap-4 py-3.5 first:pt-0 last:pb-0">
                  <Icon className={`h-5 w-5 shrink-0 ${K.cls}`} />
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">{e.title}</div>
                    <div className="truncate text-sm text-muted-foreground">{e.detail}{e.reason ? ` · ${e.reason}` : ""}</div>
                  </div>
                  {e.amountUsdc && <span className="font-mono text-sm">${Number(e.amountUsdc).toFixed(2)}</span>}
                  {e.txHash ? (
                    <a href={`${BASESCAN}/tx/${e.txHash}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-sm bg-muted px-2 py-1 font-mono text-xs hover:text-foreground">
                      {shortTx(e.txHash)} <ArrowUpRight className="h-3 w-3" />
                    </a>
                  ) : <Badge variant="secondary" className={K.chip}>{e.kind}</Badge>}
                </div>
              );
            })}
          </CardContent>
        </Card>

        {/* alerts */}
        {alerts.some((a) => a.status === "pending") && (
          <Card className="mt-5 border-amber-300">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base"><ShieldAlert className="h-4 w-4 text-amber-600" /> Needs your approval</CardTitle>
              <CardDescription>The agent paused these and escalated to you.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {alerts.filter((a) => a.status === "pending").map((a) => (
                <div key={a.id} className="flex flex-col gap-3 rounded-sm bg-amber-50 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="font-medium text-amber-900">{a.message}</div>
                    <div className="mt-1 text-sm text-amber-700">{a.reasons.join(" · ")}</div>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <Button variant="outline" size="sm" onClick={() => resolveAlert(a.id, "denied")}><Ban className="h-3.5 w-3.5" /> Deny</Button>
                    <Button size="sm" onClick={() => resolveAlert(a.id, "approved")}><Check className="h-3.5 w-3.5" /> Approve once</Button>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        )}
      </main>
    </>
  );
}

function GrantModal({ draft, setDraft, step, owner, grant, guardianAddr, merchantList, connectAndGrant, toggleMerchant, setOpen }: {
  draft: Bounds; setDraft: (b: Bounds) => void; step: string; owner: string | null;
  grant: Grant | null; guardianAddr: string | null; merchantList: { id: string; name: string }[];
  connectAndGrant: () => void; toggleMerchant: (id: string, name: string) => void; setOpen: (b: boolean) => void;
}) {
  const busy = step === "connecting" || step === "signing";
  return (
    <DialogContent className="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>Set bounds &amp; grant</DialogTitle>
        <DialogDescription>Define the limit, then sign one delegation in MetaMask. The agent acts only within it.</DialogDescription>
      </DialogHeader>

      <div className="grid gap-4 py-1">
        <div className="grid grid-cols-2 gap-4">
          <div className="grid gap-2"><Label htmlFor="cap">Monthly cap (USDC)</Label><Input id="cap" value={draft.capUsdc} onChange={(e) => setDraft({ ...draft, capUsdc: e.target.value })} /></div>
          <div className="grid gap-2"><Label htmlFor="tx">Per-transaction (USDC)</Label><Input id="tx" value={draft.perTxLimitUsdc} onChange={(e) => setDraft({ ...draft, perTxLimitUsdc: e.target.value })} /></div>
        </div>
        <div className="grid gap-2">
          <Label>Approved merchants</Label>
          {merchantList.length === 0 ? (
            <p className="text-xs text-muted-foreground">No merchants yet — add one in the Seller Studio first.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {merchantList.map(({ id, name }) => {
                const on = draft.approvedMerchants.some((m) => m.id === id);
                return (
                  <button key={id} type="button" onClick={() => toggleMerchant(id, name)}
                    className={`rounded-sm border px-3 py-1.5 text-sm transition-colors ${on ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted-foreground hover:bg-muted"}`}>
                    {name}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <DialogFooter className="flex-col gap-2 sm:flex-col">
        {step === "granted" ? (
          <div className="w-full rounded-sm bg-emerald-50 p-3 text-sm text-emerald-800">
            <div className="flex items-center gap-2 font-medium"><Check className="h-4 w-4" /> Delegation granted{owner ? ` by ${shortAddr(owner)}` : ""}.</div>
            <div className="mt-2 space-y-1 font-mono text-xs text-emerald-700">
              {guardianAddr && <div className="flex justify-between gap-2"><span>smart account</span><span>{shortAddr(guardianAddr)}</span></div>}
              {grant && <div className="flex justify-between gap-2"><span>signature</span><span>{shortTx(grant.signature)}</span></div>}
              <div className="flex justify-between gap-2"><span>cap</span><span>${draft.capUsdc} USDC</span></div>
            </div>
            <p className="mt-2 text-emerald-700">Signed in MetaMask, saved to the database, enforced on-chain by the caveat.</p>
            <Button className="mt-3 w-full" onClick={() => setOpen(false)}>Done</Button>
          </div>
        ) : (
          <Button className="w-full" size="lg" disabled={busy} onClick={connectAndGrant}>
            {step === "connecting" && <><Loader2 className="h-4 w-4 animate-spin" /> Connecting MetaMask…</>}
            {step === "signing" && <><Loader2 className="h-4 w-4 animate-spin" /> Confirm in MetaMask…</>}
            {step === "idle" && <><Wallet className="h-4 w-4" /> Connect MetaMask &amp; grant</>}
          </Button>
        )}
        <p className="text-center text-xs text-muted-foreground">Signed with the MetaMask Smart Accounts Kit. Your key never leaves the wallet.</p>
      </DialogFooter>
    </DialogContent>
  );
}
