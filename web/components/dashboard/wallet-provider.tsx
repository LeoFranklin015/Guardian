"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { connectGuardian, restoreConnection, type Connection } from "@/lib/chain";

interface WalletState {
  owner: string | null;
  connection: Connection | null;
  connecting: boolean;
  connect: () => Promise<Connection>;
  disconnect: () => void;
}

const WalletContext = createContext<WalletState | null>(null);

export function useWallet(): WalletState {
  const ctx = useContext(WalletContext);
  if (!ctx) throw new Error("useWallet must be used within <WalletProvider>");
  return ctx;
}

export function WalletProvider({ children }: { children: React.ReactNode }) {
  const [connection, setConnection] = useState<Connection | null>(null);
  const [connecting, setConnecting] = useState(false);

  const connect = useCallback(async () => {
    setConnecting(true);
    try {
      const c = await connectGuardian();
      setConnection(c);
      return c;
    } finally {
      setConnecting(false);
    }
  }, []);

  const disconnect = useCallback(() => setConnection(null), []);

  useEffect(() => {
    let active = true;
    // Silent restore (no popup) if the wallet already authorized this site.
    restoreConnection().then((c) => { if (active && c) setConnection(c); }).catch(() => {});

    const eth = (window as unknown as {
      ethereum?: { on?: (e: string, cb: (...a: unknown[]) => void) => void; removeListener?: (e: string, cb: (...a: unknown[]) => void) => void };
    }).ethereum;
    if (!eth?.on) return () => { active = false; };

    // The smart account is derived from the owner EOA, so reset on any account/chain change.
    const reset = () => setConnection(null);
    eth.on("accountsChanged", reset);
    eth.on("chainChanged", reset);
    return () => {
      active = false;
      eth.removeListener?.("accountsChanged", reset);
      eth.removeListener?.("chainChanged", reset);
    };
  }, []);

  return (
    <WalletContext.Provider value={{ owner: connection?.owner ?? null, connection, connecting, connect, disconnect }}>
      {children}
    </WalletContext.Provider>
  );
}
