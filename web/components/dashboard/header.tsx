"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Shield, Wallet } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { shortAddr } from "@/lib/demo";
import { useWallet } from "./wallet-provider";

const NAV = [
  { href: "/guardian", label: "Guardian" },
  { href: "/seller", label: "Seller" },
];

function ConnectButton() {
  const { owner, connecting, connect } = useWallet();
  if (owner) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-sm border border-border px-2.5 py-1.5 font-mono text-xs">
        <Wallet className="h-3.5 w-3.5" /> {shortAddr(owner)}
      </span>
    );
  }
  return (
    <Button size="sm" disabled={connecting} onClick={() => connect().catch((e) => toast.error((e as Error)?.message ?? "Connection failed"))}>
      <Wallet className="h-4 w-4" /> {connecting ? "Connecting…" : "Connect MetaMask"}
    </Button>
  );
}

export function Header() {
  const pathname = usePathname();
  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background/80 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
        <Link href="/" className="flex items-center gap-2.5">
          <span className="grid h-7 w-7 place-items-center rounded-sm bg-primary text-primary-foreground">
            <Shield className="h-4 w-4" strokeWidth={2.5} />
          </span>
          <span className="font-display text-xl tracking-tight">Guardian</span>
        </Link>

        <nav className="flex items-center gap-1">
          {NAV.map((n) => {
            const active = pathname?.startsWith(n.href);
            return (
              <Link
                key={n.href}
                href={n.href}
                className={cn(
                  "rounded-sm px-3.5 py-2 text-sm transition-colors",
                  active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {n.label}
              </Link>
            );
          })}
          <span className="mx-2 hidden items-center gap-1.5 rounded-sm border border-border px-2.5 py-1.5 font-mono text-xs text-muted-foreground sm:inline-flex">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            Base Sepolia
          </span>
          <ConnectButton />
        </nav>
      </div>
    </header>
  );
}
