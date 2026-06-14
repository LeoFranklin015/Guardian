// Shared types + constants for the dashboard. All live data now comes from the
// backend API (lib/api.ts) backed by MongoDB — there is no demo/fallback data here.

export const BASESCAN = "https://sepolia.basescan.org";

// The configured ward (the person who interacts over WhatsApp). Identity only —
// not financial data; the agent's bound lives entirely in the on-chain delegation.
export const ward = { name: "Grandma Jo", whatsapp: "+91 98765 43210" };

// A merchant is the unit the guardian approves and the delegation pays.
export interface Merchant {
  id: string;
  name: string;
  category: string;
  payTo: string; // USDC payout address — the delegation's allowed recipient
  approved: boolean;
}

// Products belong to a merchant; a purchase settles to the merchant's payTo.
export interface Product {
  id: string;
  merchantId: string;
  name: string;
  description: string;
  priceUsdc: string;
  deliverable: string;
}

export interface Bounds {
  capUsdc: string;
  perTxLimitUsdc: string;
  approvedMerchants: { id: string; name: string }[];
  expiresAt: number;
}

export type EventKind = "purchase" | "refused" | "flagged";
export interface ActivityEvent {
  id: string;
  kind: EventKind;
  title: string;
  detail: string;
  amountUsdc?: string;
  txHash?: string;
  at: string; // ISO
  reason?: string;
}

export interface Alert {
  id: string;
  at: string;
  message: string;
  reasons: string[];
  status: "pending" | "approved" | "denied";
}

export const shortAddr = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
export const shortTx = (a: string) => `${a.slice(0, 10)}…${a.slice(-6)}`;
