import type { Listing } from '../marketplace/types.js';
import type { PurchaseBounds } from '../bounds/types.js';

export interface ScamVerdict {
  flagged: boolean;
  reasons: string[];
}

/**
 * Fixed, deterministic scam/anomaly rubric (CLAUDE.md §6). Runs in CODE over the
 * message + resolved intent, NOT as an LLM instruction — so attacker-supplied
 * text is data and can never disable the screen (prompt-injection resistant).
 * Financial bounds (cap/per-tx/expiry) are enforced separately by checkPurchase.
 */
const PRESSURE: { re: RegExp; label: string }[] = [
  { re: /\burgent(ly)?\b/i, label: 'urgency language' },
  { re: /right now\b/i, label: 'pressure ("right now")' },
  { re: /\bimmediately\b/i, label: 'pressure ("immediately")' },
  { re: /\bemergency\b/i, label: 'urgency ("emergency")' },
  { re: /\bact now\b/i, label: 'pressure ("act now")' },
  { re: /\basap\b/i, label: 'pressure ("asap")' },
  { re: /don'?t tell\b/i, label: 'secrecy ("don\'t tell")' },
  { re: /keep (it |this )?(a )?secret/i, label: 'secrecy ("keep it secret")' },
  { re: /between us\b/i, label: 'secrecy ("between us")' },
  { re: /gift\s?card/i, label: 'common scam vector ("gift card")' },
  { re: /\bwire (transfer|me|the)\b/i, label: 'common scam vector ("wire transfer")' },
];

export function screenForScam(message: string, listing: Listing, bounds: PurchaseBounds): ScamVerdict {
  const reasons: string[] = [];

  if (!bounds.allowedSellers.includes(listing.sellerId)) {
    reasons.push(`seller "${listing.sellerName}" is not on the approved list`);
  }
  for (const { re, label } of PRESSURE) {
    if (re.test(message)) {
      reasons.push(label);
      break; // one pressure flag is enough
    }
  }

  return { flagged: reasons.length > 0, reasons };
}
