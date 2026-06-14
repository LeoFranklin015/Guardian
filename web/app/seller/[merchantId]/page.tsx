"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Copy, Plus, Receipt, ArrowUpRight, Boxes, BadgeCheck, Clock, Wallet } from "lucide-react";
import { toast } from "sonner";
import { Header } from "@/components/dashboard/header";
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardAction } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableHeader, TableBody, TableHead, TableRow, TableCell } from "@/components/ui/table";
import { Dialog, DialogTrigger, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter, DialogClose } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { BASESCAN, shortAddr, shortTx, type Merchant, type Product, type ActivityEvent } from "@/lib/demo";

const ENDPOINT_BASE = "https://agent.guardian.app";

function Stat({ icon: Icon, label, value }: { icon: React.ElementType; label: string; value: string }) {
  return (
    <Card className="hover-lift">
      <CardContent className="flex items-center gap-4 py-5">
        <span className="grid h-11 w-11 place-items-center rounded-sm bg-muted text-foreground">
          <Icon className="h-5 w-5" />
        </span>
        <div>
          <div className="font-display text-2xl leading-none">{value}</div>
          <div className="mt-1 text-xs text-muted-foreground">{label}</div>
        </div>
      </CardContent>
    </Card>
  );
}

export default function MerchantPage() {
  const params = useParams<{ merchantId: string }>();
  const [merchant, setMerchant] = useState<Merchant | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [items, setItems] = useState<Product[]>([]);
  const [sales, setSales] = useState<ActivityEvent[]>([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", priceUsdc: "", deliverable: "" });

  useEffect(() => {
    Promise.all([api.getMerchants(), api.getProducts(params.merchantId), api.getActivity()])
      .then(([ms, ps, act]) => {
        setMerchant(ms.find((m) => m.id === params.merchantId) ?? null);
        setItems(ps);
        setSales(act.filter((e) => e.kind === "purchase"));
      })
      .catch(() => toast.error("Couldn't reach the API — is `npm run api` running on :4000?"))
      .finally(() => setLoaded(true));
  }, [params.merchantId]);

  if (loaded && !merchant) {
    return (
      <>
        <Header />
        <main className="mx-auto max-w-6xl px-6 py-20 text-center">
          <p className="text-muted-foreground">Merchant not found.</p>
          <Button asChild variant="outline" className="mt-4"><Link href="/seller"><ArrowLeft className="h-4 w-4" /> Back to merchants</Link></Button>
        </main>
      </>
    );
  }

  // Sales attributed to this merchant's products (by product name).
  const productNames = new Set(items.map((p) => p.name));
  const merchantSales = sales.filter((s) => productNames.has(s.title));
  const revenue = merchantSales.reduce((sum, s) => sum + Number(s.amountUsdc ?? 0), 0);

  function copy(text: string, label: string) {
    navigator.clipboard?.writeText(text);
    toast.success(label, { description: text });
  }

  async function create() {
    if (!merchant) return;
    if (!form.name || !form.priceUsdc) {
      toast.error("Name and price are required");
      return;
    }
    try {
      const p = await api.createProduct({ merchantId: merchant.id, name: form.name, priceUsdc: form.priceUsdc, deliverable: form.deliverable || "RECEIPT" });
      setItems((prev) => [p, ...prev]);
      setForm({ name: "", priceUsdc: "", deliverable: "" });
      setOpen(false);
      toast.success("Product added", { description: `${p.name} is now a live x402 endpoint` });
    } catch (e) {
      toast.error((e as Error)?.message ?? "Failed to add product");
    }
  }

  return (
    <>
      <Header />
      <main className="mx-auto max-w-6xl px-6 py-10">
        <Link href="/seller" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> All merchants
        </Link>

        {/* merchant identity — what the guardian approves & the delegation pays */}
        <Card className="mt-4 mb-8 hover-lift">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 font-display text-2xl">
              {merchant?.name ?? "Loading…"}
              {merchant && <Badge variant="secondary" className="font-normal">{merchant.category}</Badge>}
            </CardTitle>
            <CardDescription>The delegation pays this merchant, not individual products.</CardDescription>
            <CardAction>
              {merchant && (merchant.approved ? (
                <Badge className="bg-emerald-50 text-emerald-700"><BadgeCheck className="h-3 w-3" /> Approved by guardian</Badge>
              ) : (
                <Badge variant="secondary" className="bg-amber-50 text-amber-700"><Clock className="h-3 w-3" /> Awaiting approval</Badge>
              ))}
            </CardAction>
          </CardHeader>
          <CardContent>
            <div className="flex items-center justify-between rounded-sm bg-muted px-3 py-2.5">
              <span className="inline-flex items-center gap-2 text-sm text-muted-foreground">
                <Wallet className="h-4 w-4" /> Payout address (USDC)
              </span>
              <button onClick={() => merchant && copy(merchant.payTo, "Payout address copied")} className="inline-flex items-center gap-2 font-mono text-xs hover:text-foreground">
                {merchant ? shortAddr(merchant.payTo) : "…"} <Copy className="h-3.5 w-3.5 opacity-60" />
              </button>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              Once approved, the ward&apos;s delegation lets the agent pay <span className="text-foreground">this address</span> for any
              product below — up to the guardian&apos;s per-transaction and monthly caps.
            </p>
          </CardContent>
        </Card>

        <div className="mb-8 grid gap-4 sm:grid-cols-3">
          <Stat icon={Boxes} label="Products" value={String(items.length)} />
          <Stat icon={Receipt} label="Sales settled" value={String(merchantSales.length)} />
          <Stat icon={Wallet} label="Revenue (USDC)" value={`$${revenue.toFixed(2)}`} />
        </div>

        <Card className="mb-8">
          <CardHeader>
            <CardTitle>Products</CardTitle>
            <CardDescription>Each row is a 402-gated endpoint. Payment settles to the merchant payout above.</CardDescription>
            <CardAction>
              <Dialog open={open} onOpenChange={setOpen}>
                <DialogTrigger asChild>
                  <Button size="sm" disabled={!merchant}><Plus className="h-4 w-4" /> New product</Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>New product</DialogTitle>
                    <DialogDescription>Sold under {merchant?.name}. Settles to the merchant payout — no separate address.</DialogDescription>
                  </DialogHeader>
                  <div className="grid gap-4 py-2">
                    <div className="grid gap-2">
                      <Label htmlFor="n">Product name</Label>
                      <Input id="n" placeholder="Metformin 500mg refill" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div className="grid gap-2">
                        <Label htmlFor="p">Price (USDC)</Label>
                        <Input id="p" inputMode="decimal" placeholder="1.00" value={form.priceUsdc} onChange={(e) => setForm({ ...form, priceUsdc: e.target.value })} />
                      </div>
                      <div className="grid gap-2">
                        <Label htmlFor="d">Deliverable</Label>
                        <Input id="d" placeholder="VOUCHER-RX-7741" value={form.deliverable} onChange={(e) => setForm({ ...form, deliverable: e.target.value })} />
                      </div>
                    </div>
                    {merchant && (
                      <div className="rounded-sm bg-muted px-3 py-2.5 text-xs text-muted-foreground">
                        Payout: <span className="font-mono text-foreground">{shortAddr(merchant.payTo)}</span> (inherited from {merchant.name})
                      </div>
                    )}
                  </div>
                  <DialogFooter>
                    <DialogClose asChild><Button variant="ghost">Cancel</Button></DialogClose>
                    <Button onClick={create}>Add product</Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            </CardAction>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Product</TableHead>
                  <TableHead>Price</TableHead>
                  <TableHead>x402 endpoint</TableHead>
                  <TableHead className="text-right">Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="py-8 text-center text-sm text-muted-foreground">No products yet — add one to publish an endpoint.</TableCell>
                  </TableRow>
                ) : (
                  items.map((p) => {
                    const url = `${ENDPOINT_BASE}/buy/${p.id}`;
                    return (
                      <TableRow key={p.id}>
                        <TableCell>
                          <div className="font-medium">{p.name}</div>
                          {p.description && <div className="text-xs text-muted-foreground">{p.description}</div>}
                        </TableCell>
                        <TableCell className="font-mono">${Number(p.priceUsdc).toFixed(2)}</TableCell>
                        <TableCell>
                          <button onClick={() => copy(url, "Endpoint copied")} className="group inline-flex items-center gap-2 rounded-sm bg-muted px-2.5 py-1.5 font-mono text-xs text-muted-foreground transition-colors hover:text-foreground">
                            /buy/{p.id}
                            <Copy className="h-3.5 w-3.5 opacity-50 group-hover:opacity-100" />
                          </button>
                        </TableCell>
                        <TableCell className="text-right">
                          <Badge variant="secondary" className="bg-emerald-50 text-emerald-700">Live</Badge>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Sales</CardTitle>
            <CardDescription>Settled purchases — guardian funds moved directly to this merchant&apos;s payout.</CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Product</TableHead>
                  <TableHead>Amount</TableHead>
                  <TableHead>Deliverable</TableHead>
                  <TableHead className="text-right">Tx</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {merchantSales.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="py-8 text-center text-sm text-muted-foreground">No settled sales yet.</TableCell>
                  </TableRow>
                ) : (
                  merchantSales.map((s) => (
                    <TableRow key={s.id}>
                      <TableCell className="font-medium">{s.title}</TableCell>
                      <TableCell className="font-mono">${Number(s.amountUsdc).toFixed(2)}</TableCell>
                      <TableCell className="font-mono text-xs">{s.detail.includes("VOUCHER") ? s.detail.split("voucher ")[1] : "—"}</TableCell>
                      <TableCell className="text-right">
                        {s.txHash ? (
                          <a href={`${BASESCAN}/tx/${s.txHash}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-mono text-xs text-foreground underline-offset-4 hover:underline">
                            {shortTx(s.txHash)} <ArrowUpRight className="h-3.5 w-3.5" />
                          </a>
                        ) : "—"}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </main>
    </>
  );
}
