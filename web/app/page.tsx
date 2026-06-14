import Link from "next/link";
import { Header } from "@/components/dashboard/header";
import { Button } from "@/components/ui/button";
import { Shield, MessageCircle, ShieldCheck, Store, ArrowRight } from "lucide-react";

const STEPS = [
  { icon: Shield, title: "Guardian scopes a bound", body: "Connect MetaMask, set a cap, approved sellers and an expiry — then grant one delegation.", tag: "ERC-7710" },
  { icon: MessageCircle, title: "Ward asks on WhatsApp", body: "A text, voice note, or photo. No wallet, no app, no crypto — ever.", tag: "Venice AI" },
  { icon: ShieldCheck, title: "The bound holds", body: "The agent screens for scams and reverts on-chain if a request is out of scope.", tag: "the wall" },
  { icon: Store, title: "Pays the seller", body: "x402 carries the delegation; the 1Shot relayer settles in USDC — guardian to merchant, direct.", tag: "x402 · 1Shot" },
];

export default function Home() {
  return (
    <>
      <Header />
      <main className="noise-overlay">
        <section className="relative mx-auto max-w-4xl px-6 pt-24 pb-20 text-center">
          <span className="animate-char-in inline-flex items-center gap-2 rounded-full border border-border px-3.5 py-1.5 text-xs text-muted-foreground">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Bounded agent payments · live on Base Sepolia
          </span>
          <h1 className="mt-7 font-display text-6xl leading-[1.05] tracking-tight sm:text-7xl">
            <span className="block overflow-hidden">
              <span className="animate-char-in inline-block" style={{ animationDelay: "0.12s" }}>Give an agent real</span>
            </span>
            <span className="block overflow-hidden">
              <span className="animate-char-in inline-block" style={{ animationDelay: "0.24s" }}>
                spending power. <em className="italic text-muted-foreground">Safely.</em>
              </span>
            </span>
          </h1>
          <p className="animate-char-in mx-auto mt-7 max-w-xl text-lg leading-relaxed text-muted-foreground" style={{ animationDelay: "0.4s" }}>
            A guardian scopes an on-chain delegation once. Their ward pays bills and shops over WhatsApp —
            and the agent <span className="text-foreground">cannot</span> spend a cent outside the bound.
          </p>
          <div className="animate-char-in mt-9 flex flex-wrap items-center justify-center gap-3" style={{ animationDelay: "0.52s" }}>
            <Button asChild size="lg">
              <Link href="/guardian">Open Guardian Console <ArrowRight className="h-4 w-4" /></Link>
            </Button>
            <Button asChild size="lg" variant="outline">
              <Link href="/seller">Seller Studio</Link>
            </Button>
          </div>
          <div className="animate-char-in mt-8 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 font-mono text-xs text-muted-foreground" style={{ animationDelay: "0.62s" }}>
            <span>gas paid in USDC</span><span>·</span>
            <span>guardian never shares a key</span><span>·</span>
            <span>scam-screened</span>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-6 pb-28">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((s, i) => (
              <div
                key={s.title}
                className="hover-lift animate-char-in rounded-md border border-border bg-card p-6"
                style={{ animationDelay: `${0.7 + i * 0.1}s` }}
              >
                <div className="mb-5 flex items-center justify-between">
                  <span className="grid h-11 w-11 place-items-center rounded-sm bg-muted">
                    <s.icon className="h-5 w-5" strokeWidth={2} />
                  </span>
                  <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">{`0${i + 1}`}</span>
                </div>
                <h3 className="font-display text-xl tracking-tight">{s.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{s.body}</p>
                <span className="mt-4 inline-block rounded-sm bg-muted px-2.5 py-1 font-mono text-[11px]">{s.tag}</span>
              </div>
            ))}
          </div>
          <div className="mt-12 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-center text-xs text-muted-foreground">
            <span>Built on</span>
            <span className="text-foreground">MetaMask Smart Accounts Kit</span>
            <span className="text-foreground">x402</span>
            <span className="text-foreground">1Shot relayer</span>
            <span className="text-foreground">Venice AI</span>
          </div>
        </section>
      </main>
    </>
  );
}
