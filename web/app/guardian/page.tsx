"use client";

import { useEffect, useRef, useState } from "react";
import {
  ShieldCheck, Wallet, Copy, ArrowUpRight, CheckCircle2, ShieldAlert, Ban,
  MessageCircle, Pencil, Loader2, Check, Send,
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
import { BASESCAN, shortAddr, shortTx, type Bounds, type Alert, type ActivityEvent, type Ward, type Merchant } from "@/lib/demo";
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

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "🙂";
  return (parts[0][0] + (parts[1]?.[0] ?? "")).toUpperCase();
}

// Twilio sandbox service window: a ward stays "connected" only while their last
// message is < 24h old. After that the window closes and they must re-join.
const WINDOW_MS = 24 * 60 * 60 * 1000;
const isWardConnected = (w: Ward | null | undefined) =>
  !!w?.lastSeenAt && Date.now() - Date.parse(w.lastSeenAt) < WINDOW_MS;
const timeAgo = (iso: string) => {
  const m = Math.floor((Date.now() - Date.parse(iso)) / 60000);
  if (m < 1) return "· just now";
  if (m < 60) return `· ${m}m ago`;
  return `· ${Math.floor(m / 60)}h ago`;
};

export default function GuardianPage() {
  const [granted, setGranted] = useState(false);
  const [bounds, setBounds] = useState<Bounds | null>(null);
  const [activity, setActivity] = useState<ActivityEvent[]>([]);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [merchantList, setMerchantList] = useState<Merchant[]>([]);
  const [wardInfo, setWardInfo] = useState<Ward | null>(null);
  const [joinLink, setJoinLink] = useState("");
  const [owner, setOwner] = useState<string | null>(null);
  const [guardianAddr, setGuardianAddr] = useState<string | null>(null);
  const [grant, setGrant] = useState<Grant | null>(null);
  const [draft, setDraft] = useState<Bounds>(DEFAULT_DRAFT);
  const [wardForm, setWardForm] = useState<Ward>({ name: "", whatsapp: "" });
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<"idle" | "connecting" | "signing" | "granted">("idle");
  const joinNotified = useRef(false);
  const wallet = useWallet();

  // Global (not guardian-specific): the merchant catalog + sandbox join link.
  useEffect(() => {
    api.getMerchants().then(setMerchantList).catch(() => {});
    api.getConfig().then((c) => setJoinLink(c.joinLink)).catch(() => {});
  }, []);

  // Guardian-scoped: once MetaMask connects, load only THIS guardian's ward + grant
  // + activity + alerts. A different wallet sees a different (or empty) set.
  useEffect(() => {
    const guardian = wallet.connection?.owner;
    if (!guardian) return;
    setOwner(guardian);
    setGuardianAddr(wallet.connection!.smartAccountAddress);
    api.getActivity(guardian).then(setActivity).catch(() => {});
    api.getAlerts(guardian).then(setAlerts).catch(() => {});
    api.getWard(guardian).then((w) => { if (w) { setWardInfo(w); setWardForm(w); if (isWardConnected(w)) joinNotified.current = true; } }).catch(() => {});
    api.getGrant(guardian).then((g) => {
      if (!g?.grant) return;
      setGrant(g.grant as unknown as Grant);
      setGuardianAddr(g.grant.guardianSmartAccount);
      if (g.bounds) { setBounds(g.bounds as Bounds); setDraft(g.bounds as Bounds); }
      setGranted(true);
    }).catch(() => {});
  }, [wallet.connection]);

  // Poll for THIS guardian's ward join + live activity/alerts (so refusals, flags
  // and purchases appear on the dashboard within seconds, no refresh).
  useEffect(() => {
    const guardian = wallet.connection?.owner;
    if (!guardian) return;
    const id = setInterval(() => {
      api.checkWardJoin(guardian).then((w) => {
        if (!w) return;
        setWardInfo(w);
        const conn = isWardConnected(w);
        if (conn && !joinNotified.current) {
          joinNotified.current = true;
          toast.success(`${w.name || "Your ward"} joined WhatsApp 🎉`, { description: "They're connected — the agent can help them now." });
        }
        if (!conn) joinNotified.current = false; // window closed — re-toast if they re-join
      }).catch(() => {});
      api.getActivity(guardian).then(setActivity).catch(() => {});
      api.getAlerts(guardian).then(setAlerts).catch(() => {});
    }, 6000);
    return () => clearInterval(id);
  }, [wallet.connection]);

  const wardConnected = isWardConnected(wardInfo);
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

  function openSetup() {
    setDraft(bounds ?? DEFAULT_DRAFT);
    setWardForm(wardInfo ?? { name: "", whatsapp: "" });
    setStep("idle");
    setOpen(true);
  }

  // Single step: connect → sign delegation → save grant + ward → reveal the ward's join link.
  async function runSetup() {
    const name = wardForm.name.trim();
    const whatsapp = wardForm.whatsapp.trim();
    if (!whatsapp) { toast.error("Ward WhatsApp number is required (E.164, e.g. +9170…)"); return; }
    if (!draft.capUsdc || Number(draft.capUsdc) <= 0) { toast.error("Set a monthly cap greater than 0"); return; }

    setStep("connecting");
    try {
      const conn = wallet.connection ?? (await wallet.connect());
      setOwner(conn.owner);
      setGuardianAddr(conn.smartAccountAddress);

      setStep("signing");
      // NOTE: no on-chain `payee` lock — MetaMask allows only one ERC-20 payee, but
      // the 1Shot redemption pays two (merchant + relayer fee). Merchant restriction
      // is enforced by the agent off-chain; the on-chain caveats are token + cap + delegate.
      const g = await grantUsdcDelegation(conn, draft.capUsdc); // MetaMask EIP-712 popup
      const ward = await api.saveWard({ name, whatsapp, guardian: conn.owner }); // save this ward, owned by this guardian
      await persistGrant(g, draft, whatsapp);                    // save grant LINKED to this ward + sync approvals

      if (!joinLink) { const cfg = await api.getConfig(); setJoinLink(cfg.joinLink); }

      setGrant(g);
      setBounds(draft);
      setWardInfo(ward);
      setGranted(true);
      setStep("granted");
      api.getMerchants().then(setMerchantList).catch(() => {});
      toast.success("Setup complete", { description: "Delegation granted and ward saved — share the WhatsApp link." });
    } catch (e) {
      setStep("idle");
      const err = e as { code?: number; message?: string };
      const rejected = err?.code === 4001 || /reject|denied/i.test(err?.message ?? "");
      toast.error(rejected ? "Signature rejected in MetaMask" : (err?.message ?? "Setup failed"));
    }
  }

  function denyAlert(id: string) {
    setAlerts((a) => a.map((x) => (x.id === id ? { ...x, status: "denied" } : x)));
    api.resolveAlert(id, "denied").catch(() => {});
    toast.message("Denied & dismissed");
  }

  // Approve a refused/flagged purchase → the agent executes it (within the on-chain cap).
  async function approveAlert(id: string) {
    setAlerts((a) => a.map((x) => (x.id === id ? { ...x, status: "approved" } : x)));
    try {
      const r = await api.approveAlert(id);
      toast.success("Approved & paid", { description: r.txHash ? `Settled · ${r.txHash.slice(0, 12)}…` : "Purchase executed." });
      const g = wallet.connection?.owner;
      if (g) api.getActivity(g).then(setActivity).catch(() => {});
    } catch (e) {
      setAlerts((a) => a.map((x) => (x.id === id ? { ...x, status: "pending" } : x)));
      toast.error((e as Error)?.message ?? "Couldn't execute the approved purchase");
    }
  }

  function copyLink() {
    if (!joinLink) return;
    navigator.clipboard?.writeText(joinLink);
    toast.success("Join link copied", { description: "Send it to your ward — they tap it and press Send." });
  }

  return (
    <>
      <Header />
      <main className="mx-auto max-w-6xl px-6 py-10">
        <div className="mb-8 flex items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-4xl tracking-tight">Guardian Console</h1>
            <p className="mt-2 max-w-xl text-muted-foreground">
              Set up your ward and scope their spending bound in one step. The agent can never cross it.
            </p>
          </div>
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <Button onClick={openSetup} size="lg">
                <ShieldCheck className="h-4 w-4" /> {granted ? "Edit setup" : "Set up & grant"}
              </Button>
            </DialogTrigger>
            <SetupModal {...{ draft, setDraft, wardForm, setWardForm, step, owner, grant, guardianAddr, merchantList, joinLink, runSetup, toggleMerchant, copyLink, setOpen }} />
          </Dialog>
        </div>

        <div className="grid gap-5 lg:grid-cols-3">
          {/* ward */}
          <Card className="hover-lift">
            <CardHeader>
              <CardTitle className="text-base">Ward</CardTitle>
              <CardDescription>Interacts only over WhatsApp</CardDescription>
              <CardAction><Button variant="ghost" size="sm" onClick={openSetup}>{wardInfo ? <><Pencil className="h-3.5 w-3.5" /> Edit</> : <><MessageCircle className="h-3.5 w-3.5" /> Set up</>}</Button></CardAction>
            </CardHeader>
            <CardContent>
              {wardInfo ? (
                <div className="space-y-3">
                  <div className="flex items-center gap-3">
                    <span className="grid h-12 w-12 place-items-center rounded-full bg-muted font-display text-lg">{initials(wardInfo.name)}</span>
                    <div className="min-w-0">
                      <div className="font-medium">{wardInfo.name || "Ward"}</div>
                      <div className="flex items-center gap-1.5 text-sm text-muted-foreground"><MessageCircle className="h-3.5 w-3.5" /> {wardInfo.whatsapp}</div>
                    </div>
                  </div>
                  {wardConnected ? (
                    <Badge className="bg-emerald-50 text-emerald-700">
                      <Check className="h-3 w-3" /> Connected · active {wardInfo.lastSeenAt ? timeAgo(wardInfo.lastSeenAt) : ""}
                    </Badge>
                  ) : (
                    <div className="flex items-center gap-2">
                      <Badge variant="secondary" className="bg-amber-50 text-amber-700"><Loader2 className="h-3 w-3 animate-spin" /> {wardInfo.joinedAt ? "Window expired — re-invite" : "Waiting to join"}</Badge>
                      {joinLink && (
                        <button onClick={copyLink} className="inline-flex items-center gap-1.5 rounded-sm bg-muted px-2.5 py-1.5 text-xs hover:text-foreground">
                          <Copy className="h-3.5 w-3.5" /> Copy join link
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div className="text-sm text-muted-foreground">{owner ? "No ward yet — add their name + WhatsApp number when you grant." : "Connect MetaMask to see your ward(s)."}</div>
              )}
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
                <span className="text-sm text-muted-foreground">Your wallet · Advanced Permissions (ERC-7715)</span>
                {guardianAddr ? (
                  <button onClick={() => { navigator.clipboard?.writeText(guardianAddr); toast.success("Address copied"); }} className="inline-flex items-center gap-2 font-mono text-xs hover:text-foreground">
                    {shortAddr(guardianAddr)} <Copy className="h-3.5 w-3.5 opacity-60" />
                  </button>
                ) : <span className="text-xs text-muted-foreground">Connect MetaMask to view</span>}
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
                Granted via MetaMask <span className="text-foreground">Advanced Permissions (ERC-7715)</span> — USDC spends straight from your
                connected wallet, no separate account to fund. Payments settle <span className="text-foreground">directly to the seller</span> via
                the 1Shot relayer; gas paid in USDC, your key never leaves MetaMask.
              </p>
            </CardContent>
          </Card>

          {/* bounds */}
          <Card className="hover-lift lg:col-span-2">
            <CardHeader>
              <CardTitle className="text-base">Bounds</CardTitle>
              <CardDescription>Enforced on-chain by caveat — out-of-scope reverts</CardDescription>
              <CardAction><Button variant="ghost" size="sm" onClick={openSetup}><Pencil className="h-3.5 w-3.5" /> {granted ? "Edit" : "Set"}</Button></CardAction>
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
              <CardContent className="text-sm text-muted-foreground">No bound set yet. Connect MetaMask and grant to begin.</CardContent>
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
                    <Button variant="outline" size="sm" onClick={() => denyAlert(a.id)}><Ban className="h-3.5 w-3.5" /> Deny</Button>
                    <Button size="sm" onClick={() => approveAlert(a.id)}><Check className="h-3.5 w-3.5" /> Approve &amp; pay</Button>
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

function SetupModal({ draft, setDraft, wardForm, setWardForm, step, owner, grant, guardianAddr, merchantList, joinLink, runSetup, toggleMerchant, copyLink, setOpen }: {
  draft: Bounds; setDraft: (b: Bounds) => void; wardForm: Ward; setWardForm: (w: Ward) => void;
  step: string; owner: string | null; grant: Grant | null; guardianAddr: string | null;
  merchantList: Merchant[]; joinLink: string;
  runSetup: () => void; toggleMerchant: (id: string, name: string) => void; copyLink: () => void; setOpen: (b: boolean) => void;
}) {
  const busy = step === "connecting" || step === "signing";

  if (step === "granted") {
    return (
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Check className="h-5 w-5 text-emerald-600" /> Setup complete</DialogTitle>
          <DialogDescription>Delegation granted{owner ? ` by ${shortAddr(owner)}` : ""} and ward saved. One last step:</DialogDescription>
        </DialogHeader>

        <div className="rounded-sm bg-emerald-50 p-3 text-sm text-emerald-800">
          <div className="space-y-1 font-mono text-xs text-emerald-700">
            {guardianAddr && <div className="flex justify-between gap-2"><span>smart account</span><span>{shortAddr(guardianAddr)}</span></div>}
            {grant && <div className="flex justify-between gap-2"><span>signature</span><span>{shortTx(grant.signature)}</span></div>}
            <div className="flex justify-between gap-2"><span>cap</span><span>${draft.capUsdc} USDC</span></div>
          </div>
        </div>

        <div className="rounded-sm border border-border p-3">
          <div className="flex items-center gap-2 text-sm font-medium"><Send className="h-4 w-4" /> Send {wardForm.name || "your ward"} their WhatsApp link</div>
          <p className="mt-1 text-xs text-muted-foreground">They open it, press <span className="font-medium text-foreground">Send</span> to join, then send one more message (e.g. &quot;hi&quot;) — the card flips to <span className="font-medium text-foreground">Connected</span> and the agent can help.</p>
          {joinLink ? (
            <>
              <div className="mt-3 flex items-center gap-2">
                <Input readOnly value={joinLink} className="bg-background font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
                <Button type="button" variant="outline" size="icon" onClick={copyLink}><Copy className="h-4 w-4" /></Button>
              </div>
              <a href={joinLink} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1.5 text-sm font-medium underline-offset-4 hover:underline">
                <Send className="h-3.5 w-3.5" /> Open in WhatsApp
              </a>
            </>
          ) : (
            <p className="mt-2 text-xs text-amber-700">Set <span className="font-mono">TWILIO_SANDBOX_KEYWORD</span> in .env to generate the join link.</p>
          )}
        </div>

        <DialogFooter><Button className="w-full" onClick={() => setOpen(false)}>Done</Button></DialogFooter>
      </DialogContent>
    );
  }

  return (
    <DialogContent className="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>Set up &amp; grant</DialogTitle>
        <DialogDescription>Add your ward, set the bound, and sign one delegation — all in one step.</DialogDescription>
      </DialogHeader>

      <div className="grid gap-5 py-1">
        {/* ward */}
        <div className="grid gap-3">
          <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Ward</div>
          <div className="grid grid-cols-2 gap-4">
            <div className="grid gap-2"><Label htmlFor="wn">Name</Label><Input id="wn" placeholder="Grandma Jo" value={wardForm.name} onChange={(e) => setWardForm({ ...wardForm, name: e.target.value })} /></div>
            <div className="grid gap-2"><Label htmlFor="ww">WhatsApp</Label><Input id="ww" className="font-mono" placeholder="+9170…" value={wardForm.whatsapp} onChange={(e) => setWardForm({ ...wardForm, whatsapp: e.target.value })} /></div>
          </div>
        </div>

        {/* bounds */}
        <div className="grid gap-3 border-t border-border pt-4">
          <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Spending bound</div>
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
      </div>

      <DialogFooter className="flex-col gap-2 sm:flex-col">
        <Button className="w-full" size="lg" disabled={busy} onClick={runSetup}>
          {step === "connecting" && <><Loader2 className="h-4 w-4 animate-spin" /> Connecting MetaMask…</>}
          {step === "signing" && <><Loader2 className="h-4 w-4 animate-spin" /> Confirm in MetaMask…</>}
          {step === "idle" && <><Wallet className="h-4 w-4" /> Connect MetaMask &amp; grant</>}
        </Button>
        <p className="text-center text-xs text-muted-foreground">Signs one ERC-7710 delegation with the MetaMask Smart Accounts Kit. Your key never leaves the wallet.</p>
      </DialogFooter>
    </DialogContent>
  );
}
