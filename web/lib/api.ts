// Client for the backend dashboard API (server: `npm run api`).
// DB-only: no demo fallback. Reads throw on failure so the UI can surface
// "API unreachable" instead of silently showing stale/fake data.

import type { Merchant, Product, ActivityEvent, Alert, Ward } from "./demo";

const BASE = process.env.NEXT_PUBLIC_API_BASE ?? "";

function requireBase(): string {
  if (!BASE) throw new Error("NEXT_PUBLIC_API_BASE is not set (web/.env.local).");
  return BASE;
}

async function get<T>(path: string): Promise<T> {
  const base = requireBase();
  const res = await fetch(`${base}${path}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`GET ${path} → ${res.status}`);
  return res.json() as Promise<T>;
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const base = requireBase();
  const res = await fetch(`${base}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `POST ${path} → ${res.status}`);
  return res.json() as Promise<T>;
}

export interface StoredGrant {
  grant: { guardianSmartAccount: string; owner: string; signature: string; capUsdc: string; signedAt: number };
  bounds: { capUsdc: string; perTxLimitUsdc: string; approvedMerchants: { id: string; name: string }[]; expiresAt: number };
}

const qs = (params: Record<string, string | undefined>) => {
  const p = Object.entries(params).filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(v as string)}`);
  return p.length ? `?${p.join("&")}` : "";
};

export const api = {
  enabled: Boolean(BASE),
  base: BASE,

  getMerchants: () => get<Merchant[]>("/api/merchants"),
  getProducts: (merchantId?: string) => get<Product[]>(`/api/products${qs({ merchantId })}`),
  // Guardian-scoped: pass the connected wallet to see only this guardian's data.
  getActivity: (guardian?: string) => get<ActivityEvent[]>(`/api/activity${qs({ guardian })}`),
  getAlerts: (guardian?: string) => get<Alert[]>(`/api/alerts${qs({ guardian })}`),
  getGrant: (guardian?: string) => get<StoredGrant | null>(`/api/grant${qs({ guardian })}`),

  createMerchant: (input: { name: string; category: string; payTo: string }) => post<Merchant>("/api/merchants", input),
  createProduct: (input: { merchantId: string; name: string; priceUsdc: string; deliverable: string; description?: string }) =>
    post<Product>("/api/products", input),
  resolveAlert: (id: string, status: "approved" | "denied") => post(`/api/alerts/${id}/resolve`, { status }),
  approveAlert: (id: string) => post<{ ok: boolean; txHash?: string }>(`/api/alerts/${id}/approve`, {}),

  getWards: (guardian?: string) => get<Ward[]>(`/api/wards${qs({ guardian })}`),
  getWard: (guardian?: string, whatsapp?: string) => get<Ward | null>(`/api/ward${qs({ guardian, whatsapp })}`),
  checkWardJoin: (guardian?: string, whatsapp?: string) => get<Ward | null>(`/api/ward/check-join${qs({ guardian, whatsapp })}`),
  saveWard: (input: { name: string; whatsapp: string; guardian?: string }) => post<Ward>("/api/ward", input),
  onboardWard: (input: Ward) => post<{ ok: boolean; sid: string; ward: Ward }>("/api/ward/onboard", input),
  getConfig: () => get<{ sandboxNumber: string; keyword: string; joinLink: string; configured: boolean }>("/api/config"),
};
