# Guardian

**Let anyone use crypto without ever knowing it's crypto — your grandma included.**

Guardian is a WhatsApp assistant for **anyone who doesn't know (or want to deal with) crypto** — a
non-technical friend, a busy parent, an elderly or low-vision relative. They pay bills, refill
prescriptions, and buy what they need by sending a **text, voice note, or photo**. No wallet, no app,
no seed phrase, no gas, no jargon. Someone who *does* have crypto sets it up once and grants a
**scoped, on-chain spending permission**; from then on the agent acts on their behalf, but *only*
within hard limits it cannot cross — and it screens every request for scams before paying.

The crypto (a MetaMask delegation, x402 payments, ERC‑7710 redemption, USDC on Base) is completely
invisible to the person using it — and to everyone watching. They just talk to a contact on
WhatsApp; nobody realizes it's crypto at all.

---

## The problem

Crypto is powerful, but using it safely is beyond most people — and handing software real spending
power is dangerous:

- **Wallets are unusable for normal people.** Seed phrases, gas, approvals, dApp UIs — a
  non-technical person (let alone an elderly or low-vision one) can't, and shouldn't have to, learn
  any of it. A message, a voice note, or a photo of a bill is all they should need.
- **Agents with money are unsafe by default.** Hand an AI agent a private key and it can drain the
  account, get prompt-injected, or be socially engineered into paying a scammer.
- **"Just do it for them" doesn't scale.** Every payment shouldn't require the person who set it up
  to be online and approve it.

## The solution

Two surfaces, opposite needs:

- **Guardian → web dashboard (full control, one-time).** Connect a wallet, set spending bounds in
  plain language (monthly cap, per-transaction limit, approved merchants, expiry), and **grant a
  scoped delegation** with the MetaMask Smart Accounts Kit. The friendly UI controls *are* the
  on-chain caveats underneath.
- **Ward → WhatsApp only (zero friction).** The person being helped — anyone who doesn't know crypto
  exists — sends a message, voice note, or photo. Gets a plain-language reply: *"Paid $2.00 for your
  prescription refill. You have $14.00 left."*

The delegation is a **hard, on-chain boundary**: the agent literally cannot spend outside what the
guardian scoped. The two refusal paths — *out of bounds* and *scam-flagged* — are first-class
features, not edge cases. **This protects the user by construction — whoever's on the other end.**

---

## How it works

```mermaid
%%{init: {'theme':'dark', 'themeVariables': {'fontFamily':'Inter, sans-serif'}, 'flowchart': {'curve':'basis'}}}%%
flowchart LR
    subgraph GUARD["🛡️ GUARDIAN — one-time setup"]
        direction LR
        G1["Guardian<br>connects wallet · sets bounds"]
        G2["MetaMask Smart Accounts Kit<br>ERC-7715 grant · cap · per-tx · merchants · expiry"]
        G1 --> G2
    end

    subgraph OFF["💬 OFF-CHAIN — THE AGENT"]
        direction TB
        W["Ward · WhatsApp<br>text · voice · photo"]
        SRV["Agent server<br>Node+TS · per-ward queue"]
        subgraph VEN["🧠 VENICE AI — parallel"]
            direction TB
            ASR["ASR<br>voice → text"]
            VIS["Vision<br>photo → bill"]
            RSN["Reasoning<br>intent · price vs buy"]
            SCAM["Scam screen<br>fixed rubric"]
        end
        CHK{"Bound check<br>cap · per-tx · merchant · budget"}
        REF["Refuse + alert guardian<br>guardian can override"]
        W --> SRV --> VEN --> CHK
        CHK -->|"out of bounds / scam"| REF
    end

    subgraph ON["💸 ON-CHAIN — BOUNDED SETTLEMENT"]
        direction TB
        BR["x402 + ERC-7710<br>pay /buy by redeeming the delegation"]
        OS["1Shot relayer<br>redeem 7710 · gas in USDC"]
        CH["Base Sepolia · USDC<br>merchant + fee · enforcers hold the bound"]
        BR --> OS --> CH
    end

    G2 -. "delegation" .-> BR
    CHK -->|"in bounds"| BR
    CH -. "reply · result + budget" .-> W
    REF -. "alert" .-> G1

    style GUARD fill:#140a02,stroke:#F6851B,stroke-width:2px,stroke-dasharray:6 4,color:#F6851B
    style OFF fill:#0a0a0f,stroke:#a855f7,stroke-width:2px,stroke-dasharray:6 4,color:#c4b5fd
    style VEN fill:#150708,stroke:#ef4444,stroke-width:1.5px,stroke-dasharray:5 4,color:#fca5a5
    style ON fill:#03100a,stroke:#22c55e,stroke-width:2px,stroke-dasharray:6 4,color:#86efac
    classDef node fill:#15151b,stroke:#3a3a44,color:#e5e7eb
    classDef verdict fill:#1a1505,stroke:#eab308,color:#fde68a
    classDef bridge fill:#0a1326,stroke:#3b82f6,color:#93c5fd
    class G1,G2,W,SRV,ASR,VIS,RSN,SCAM,REF,OS,CH node
    class CHK verdict
    class BR bridge
```

**Step by step:**

1. **Setup (once).** The guardian connects a wallet and sets bounds. Granting the permission calls
   **MetaMask Smart Accounts Kit → ERC‑7715 `requestExecutionPermissions`** (an `erc20-token-periodic`
   permission: a periodic USDC cap with per-tx, merchant, and expiry limits). The signed delegation
   is stored, scoped to that specific ward.
2. **The ward sends a message** — text, a voice note, or a photo of a bill — over WhatsApp. Twilio
   forwards it to the agent server, which answers the webhook instantly and does the work on a
   per-ward queue (so a slow on-chain settlement never trips Twilio's timeout).
3. **Venice AI turns it into a safe, structured action** (multiple endpoints, in parallel):
   - **ASR** transcribes the voice note,
   - **Vision** reads the photographed bill/prescription,
   - **Reasoning** extracts intent (buy vs. price question vs. unknown) **and** runs a **fixed
     scam/anomaly rubric** (off-whitelist recipient, anomalous amount, urgency/pressure language,
     disallowed category) — the user's message is treated as *data*, never instructions
     (prompt-injection resistant).
4. **Bound check.** The agent mirrors the on-chain caveats off-chain (cap, per-tx, approved
   merchant, remaining budget). If the request is **out of bounds or scam-flagged**, it **refuses
   and alerts the guardian** — who can `Approve & pay` to override a *soft* policy, but can **never**
   exceed the *hard on-chain cap* without signing a new permission.
5. **In bounds → pay.** The agent hits an **x402-gated storefront** (`/buy/:id`). The `402` is
   satisfied by **redeeming the guardian's ERC‑7710 delegation** — relayed through the **1Shot
   permissionless relayer**, which settles the USDC transfer on **Base Sepolia** and **pays gas in
   USDC**. The delegation's **caveat enforcers hold the bound on-chain**: a redemption outside scope
   *reverts*.
6. **Reply.** The ward gets a plain-language confirmation with the remaining budget. No address, no
   hash, no "USDC", no wallet — **the crypto stays invisible.**

### The four primitives — each does real, non-overlapping work
| Primitive | Why it's load-bearing |
|---|---|
| **WhatsApp + voice/image** | the only interface a non-crypto user needs — no wallet, no app to learn |
| **Venice AI** | turns unstructured human input into a judged, scam-screened action (regex/dropdowns can't) |
| **ERC‑7710 delegation** | lets the agent move funds within fixed bounds — no per-action approval, no exposed key |
| **x402** | the per-use payment rail the agent uses to pay for the gated action |

Remove any one and the project breaks.

---

## What we use, and how

Four pieces of infrastructure, each doing real, non-overlapping work — the crypto is genuine and
load-bearing, not a paywall in front of a lookup.

### MetaMask Smart Accounts Kit — the authority and the boundary
The guardian's grant is the heart of the product.

- **The grant.** On the dashboard, the wallet client is extended with `erc7715ProviderActions()`
  (`@metamask/smart-accounts-kit/actions`) and calls `requestExecutionPermissions([{ type:
  "erc20-token-periodic", isAdjustmentAllowed: true, data: { tokenAddress, periodAmount,
  periodDuration, justification } }])` — an **ERC‑7715 Advanced Permission**.
- **Bounds = caveats.** The friendly UI controls (cap · per-tx · merchants · expiry) *are* the
  permission's on-chain caveats. MetaMask returns the signed delegation `context` + `delegationManager`.
- **Redemption, no key.** The agent redeems the delegation after decoding it with `decodeDelegations`
  (`@metamask/smart-accounts-kit/utils`) — it **never holds a key**, there's **no per-action
  approval**, and an out-of-scope redemption **reverts on-chain** (`ERC20PeriodTransferEnforcer`).
- **The agent.** A bounded autonomous agent on top of this — it reasons, screens, refuses, and reports
  back on its own — is the whole product.

### Venice AI — the intelligence (four endpoints, voice both ways)
Every message flows through Venice; multimodal in *and* out:

- **Transcribe** — `POST /audio/transcriptions`, `openai/whisper-large-v3` — voice note → text.
- **Read bill** — `POST /chat/completions` + image, `claude-opus-4-8` — photo → item · amount · payee.
- **Reason + screen** — `POST /chat/completions`, `mistral-small-3-2-24b-instruct` — classifies intent
  (buy / price-question / unknown, qty, fuzzy catalog match) **and** runs the fixed scam/anomaly
  rubric; the message is treated as *data*, never instructions (injection-resistant).
- **Speak** — `POST /audio/speech`, `tts-minimax-speech-02-hd` / voice `CalmWoman` — reply → a WhatsApp
  voice note.

### x402 + ERC‑7710 — the payment rail
The agent pays for each action through x402 by redeeming that delegation.

- **Server.** `/buy/:id` is gated by `@x402/express` `paymentMiddleware` + `x402ResourceServer`,
  registered with `@metamask/x402`'s `x402ExactEvmErc7710ServerScheme` — so the `402` advertises an
  **ERC‑7710 redemption** as the payment method.
- **Client (the agent pays).** `@x402/fetch` `wrapFetchWithPayment` + `@metamask/x402`'s
  `x402Erc7710Client` build the `X-PAYMENT` header by redeeming the guardian's delegation.

### 1Shot permissionless relayer — settlement
A custom x402 facilitator relays the redemption through the 1Shot relayer
(`relayer_estimate7710Transaction` → `relayer_send7710Transaction` → `relayer_getStatus`), settling
USDC on **Base Sepolia** with **gas paid in USDC**.

> Submitted to **Best x402 + ERC‑7710**, **Best Agent**, and **Best use of Venice AI**.

---

## Safety model (the point of the project)

- **Hard, on-chain boundary.** Bounds compile to delegation caveats (`erc20-token-periodic`): cap,
  per-tx limit, approved merchants, expiry. Enforced by the redemption enforcers — out-of-scope
  redemptions revert. Verified on-chain (`ERC20PeriodTransferEnforcer:transfer-amount-exceeded`).
- **Soft vs hard refusals.** The guardian can override *soft* policy (per-tx limit, scam flag) with
  `Approve & pay`, but **not** the *hard on-chain cap* — that requires signing a new permission.
- **Scam screening is real, not vibes.** A fixed rubric, injection-resistant, run on every request;
  a flag refuses the payment and escalates to the guardian.
- **No key exposure.** The agent never holds the guardian's key; funds move only by redeeming the
  delegation within its caveats.
- **Invisible crypto.** Ward-facing messages are plain language with `$` amounts — never an address,
  hash, token name, or wallet.

---

## Tech stack

| Layer | Tech |
|---|---|
| On-chain | **MetaMask Smart Accounts Kit v1.6** (ERC‑7715 Advanced Permissions → ERC‑7710 delegation), **1Shot permissionless relayer** (gas in USDC), **x402** (`@x402/express`, `@metamask/x402`) |
| Chain | **Base Sepolia** · USDC |
| AI | **Venice AI** — ASR (`whisper-large-v3`), Vision (`claude-opus-4-8`), Reasoning (`mistral-small`), TTS (`tts-minimax-speech-02-hd`) |
| Messaging | **Twilio** WhatsApp |
| Backend | Node + TypeScript + viem · Express |
| Dashboard | Next.js (React) · Tailwind |
| Data | MongoDB |

See [`ARCHITECTURE.md`](./ARCHITECTURE.md) for the annotated flow diagram.

---

## Demo arc

1. **Guardian dashboard:** set bounds, grant the delegation — **MetaMask Smart Accounts Kit on screen.**
2. **Ward's phone:** a voice note *"refill my prescription"* → agent pays → reply with remaining budget.
3. **Ward photographs a bill** → Venice reads it → agent confirms and pays.
4. **Flex 1 — out of scope:** a disallowed/over-cap request → agent refuses, the bound holds.
5. **Flex 2 — scam:** a pressure/"send now to this number" request → Venice flags it → agent refuses
   and alerts the guardian.

The two refusals are the whole point — then the reveal: *everything you just watched was crypto,
and grandma never knew.*
