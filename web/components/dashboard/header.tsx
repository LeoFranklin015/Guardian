"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Wallet } from "lucide-react";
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
          <svg viewBox="0 0 64 64" className="h-7 w-7" role="img" aria-label="Guardian" fill="none">
            <defs>
              <linearGradient id="guardianHeaderLogo" x1="8" y1="8" x2="56" y2="56" gradientUnits="userSpaceOnUse">
                <stop stopColor="#2DD4BF" />
                <stop offset="1" stopColor="#0D9488" />
              </linearGradient>
            </defs>
            <rect x="8" y="8" width="48" height="40" rx="15" fill="url(#guardianHeaderLogo)" />
            <path d="M22 45 L12 58 L34 46 Z" fill="url(#guardianHeaderLogo)" />
            <path d="M39 21 A10 10 0 1 0 39 35 L39 28 L32 28" stroke="#FFFFFF" strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          </svg>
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
