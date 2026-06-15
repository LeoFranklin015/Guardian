"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Wallet, Copy, LogOut } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { shortAddr } from "@/lib/demo";
import { usdcBalanceOf } from "@/lib/chain";
import { useWallet } from "./wallet-provider";

const NAV = [
  { href: "/guardian", label: "Guardian" },
  { href: "/seller", label: "Seller" },
];

function ConnectButton() {
  const { owner, connecting, connect, disconnect } = useWallet();
  const [balance, setBalance] = useState<string | null>(null);

  useEffect(() => {
    if (!owner) { setBalance(null); return; }
    let active = true;
    setBalance(null);
    usdcBalanceOf(owner as `0x${string}`)
      .then((b) => { if (active) setBalance(b); })
      .catch(() => { if (active) setBalance(null); });
    return () => { active = false; };
  }, [owner]);

  if (owner) {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button className="inline-flex cursor-pointer items-center gap-1.5 rounded-sm border border-border px-2.5 py-1.5 font-mono text-xs transition-colors hover:bg-muted">
            <Wallet className="h-3.5 w-3.5" /> {shortAddr(owner)}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          <DropdownMenuLabel className="font-normal">
            <div className="text-xs text-muted-foreground">Connected wallet</div>
            <div className="font-mono text-sm">{shortAddr(owner)}</div>
            <div className="mt-3 text-xs text-muted-foreground">USDC balance</div>
            <div className="font-display text-lg leading-tight">
              {balance === null ? "…" : `$${Number(balance).toFixed(2)}`}
            </div>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onClick={() => { navigator.clipboard?.writeText(owner); toast.success("Address copied"); }}
          >
            <Copy className="h-4 w-4" /> Copy address
          </DropdownMenuItem>
          <DropdownMenuItem onClick={disconnect} variant="destructive">
            <LogOut className="h-4 w-4" /> Disconnect
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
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
