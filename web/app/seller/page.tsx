"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Plus, ChevronRight, BadgeCheck, Clock, Boxes, Store, Wallet } from "lucide-react";
import { toast } from "sonner";
import { Header } from "@/components/dashboard/header";
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardAction } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogTrigger, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter, DialogClose } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { shortAddr, type Merchant, type Product, type ActivityEvent } from "@/lib/demo";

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

export default function SellerPage() {
  const [items, setItems] = useState<Merchant[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [sales, setSales] = useState<ActivityEvent[]>([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", category: "", payTo: "" });

  useEffect(() => {
    Promise.all([api.getMerchants(), api.getProducts(), api.getActivity()])
      .then(([m, p, a]) => {
        setItems(m);
        setProducts(p);
        setSales(a.filter((e) => e.kind === "purchase"));
      })
      .catch(() => toast.error("Couldn't reach the API — is `npm run api` running on :4000?"));
  }, []);

  const revenue = sales.reduce((s, x) => s + Number(x.amountUsdc ?? 0), 0);

  async function create() {
    if (!form.name || !form.payTo) {
      toast.error("Name and payout address are required");
      return;
    }
    try {
      const m = await api.createMerchant({ name: form.name, category: form.category || "Merchant", payTo: form.payTo });
      setItems((prev) => [...prev, m]);
      setForm({ name: "", category: "", payTo: "" });
      setOpen(false);
      toast.success("Merchant created", { description: `${m.name} is awaiting guardian approval` });
    } catch (e) {
      toast.error((e as Error)?.message ?? "Failed to create merchant");
    }
  }

  return (
    <>
      <Header />
      <main className="mx-auto max-w-6xl px-6 py-10">
        <div className="mb-8 flex items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-4xl tracking-tight">Seller Studio</h1>
            <p className="mt-2 max-w-xl text-muted-foreground">
              A merchant is the unit a guardian approves and the delegation pays. Open one to manage its products —
              each becomes a live <span className="font-mono text-foreground">x402</span> endpoint.
            </p>
          </div>
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <Button size="lg"><Plus className="h-4 w-4" /> Add merchant</Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>New merchant</DialogTitle>
                <DialogDescription>One payout address per merchant. It starts unapproved until a guardian allows it.</DialogDescription>
              </DialogHeader>
              <div className="grid gap-4 py-2">
                <div className="grid gap-2">
                  <Label htmlFor="n">Merchant name</Label>
                  <Input id="n" placeholder="Apollo Pharmacy" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="c">Category</Label>
                  <Input id="c" placeholder="Pharmacy" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="a">Payout address (USDC)</Label>
                  <Input id="a" className="font-mono text-xs" placeholder="0x…" value={form.payTo} onChange={(e) => setForm({ ...form, payTo: e.target.value })} />
                </div>
              </div>
              <DialogFooter>
                <DialogClose asChild><Button variant="ghost">Cancel</Button></DialogClose>
                <Button onClick={create}>Create merchant</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>

        <div className="mb-8 grid gap-4 sm:grid-cols-3">
          <Stat icon={Store} label="Merchants" value={String(items.length)} />
          <Stat icon={Boxes} label="Products" value={String(products.length)} />
          <Stat icon={Wallet} label="Revenue (USDC)" value={`$${revenue.toFixed(2)}`} />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {items.map((m) => {
            const count = products.filter((p) => p.merchantId === m.id).length;
            return (
              <Link key={m.id} href={`/seller/${m.id}`} className="block">
                <Card className="hover-lift h-full">
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                      {m.name}
                      <Badge variant="secondary" className="font-normal">{m.category}</Badge>
                    </CardTitle>
                    <CardDescription className="font-mono text-xs">{shortAddr(m.payTo)}</CardDescription>
                    <CardAction>
                      {m.approved ? (
                        <Badge className="bg-emerald-50 text-emerald-700"><BadgeCheck className="h-3 w-3" /> Approved</Badge>
                      ) : (
                        <Badge variant="secondary" className="bg-amber-50 text-amber-700"><Clock className="h-3 w-3" /> Awaiting</Badge>
                      )}
                    </CardAction>
                  </CardHeader>
                  <CardContent className="flex items-center justify-between text-sm text-muted-foreground">
                    <span className="inline-flex items-center gap-1.5"><Boxes className="h-4 w-4" /> {count} product{count === 1 ? "" : "s"}</span>
                    <span className="inline-flex items-center gap-1 text-foreground">Manage <ChevronRight className="h-4 w-4" /></span>
                  </CardContent>
                </Card>
              </Link>
            );
          })}
        </div>
      </main>
    </>
  );
}
