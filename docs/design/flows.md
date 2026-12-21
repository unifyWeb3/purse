# Flows — Purse core loop

Three flows are on the judge path: the organizer happy path, the refusal path, and the first-time claim. All three are clickable from the landing screen with no wallet extension and no XLM.

## 1. Happy path — organizer pays a run of 10

```
Landing (run table, live oracle strip)
  └─ select run / "New run" ──► Run builder
        add winners: label, USD amount, destination (G… / M…) or "no wallet yet → claim link"
        totals update: N winners · $X,XXX.XX
        └─► Address check (one row per winner, each checked against testnet)
              Ready      = account exists & funded, trustline ok (n/a for XLM), not exchange-without-memo
              Muxed      = M… accepted (memo-free fix), Ready
              Blocked    = known exchange deposit address, no memo → plain message, excluded from pay
              Claim link = no wallet → held for this named winner, Ready
              (optional) "Send $0.0000001 test payment" → winner confirms on their link
        └─► Pay run (one contract call)
              reads Reflector XLM/USD and RedStone XLM/USD
              refuses if either is stale past its limit, or they diverge past the limit
              takes the median of the two → XLM per winner = USD × 10^7 / median
              pays every Ready winner in XLM via the XLM SAC; claim-link shares held by contract
              emits receipt event: oracle IDs, prices, ts, median, limits, per-entry XLM
        └─► Receipt (public URL /r/<run_id>)
              rate proof table · payout table with tx links · refusal history · copy link
```

Timings on testnet: address check per row < 1 s (parallel), pay run confirm 3–8 s, receipt load < 1 s.

## 2. Refusal path — stale or divergent oracle

```
Pay run pressed
  ├─ read Reflector (id, price, ts)  ── error/absent ──┐
  ├─ read RedStone  (id, price, ts)  ── error/absent ──┤
  ├─ staleness: now − ts > limit_reflector or limit_redstone ──► REFUSE
  └─ divergence: |p1 − p2| / median > divergence_bps ───────────► REFUSE
                                                           │
              nothing paid · refusal event emitted on chain (reason, both prices, ts, limits)
              receipt shows a red "Refused" result: which rule tripped, both readings,
              the limits in force, and "No money moved". Pay button stays disabled
              until the feed is inside limits and a fresh read passes.
```

Recovery: re-read the oracles (button "Check prices again"); when both are fresh and within the divergence limit the run can be paid normally. Refusals stay in the receipt's refusal history forever.

Gas/faucet: the organizer pays the run with their own testnet wallet in real use. The demo run is paid by the app's demo organizer key (testnet-only, server-side). No spend is needed from the winner.

## 3. First-time claim — $400 winner with no wallet

```
Winner opens claim link  /c/<claim_id>#<one-time-key>
  (fragment not sent to the server; the link is a bearer secret)
  1. Claim page loads: "400.00 USD = 1,2XX.X XLM" (from the receipt's rate), status: waiting
  2. "Get your prize" → browser creates a passkey (WebAuthn, Face ID / Touch ID / PIN)
     Smart Account Kit turns the passkey into a smart account address (C…)
  3. Browser signs the claim payload with the one-time ed25519 key from the fragment:
       signature over (entry_id, destination smart-account address)
  4. App builds claim(entry_id, destination, signature); OpenZeppelin Relayer
     sponsors the fee and submits it (passkey + relayer sign, no XLM needed by the user)
  5. Contract verifies the ed25519 signature against the entry's one-time pubkey,
     marks claimed, transfers the held XLM to the destination smart account
  6. Claim page: "Claimed — XLM is in your smart account" + explorer link
```

Why it can't be front-run: the transaction is useless to anyone watching the mempool — paying to another destination needs a signature from the one-time key that only the link holder has. Once claimed, the same link can't be used again (`claimed` flag).

Edge states:
- Link already claimed → "Claimed on <date>" + tx link; no second claim.
- Deadline passed → "This claim expired on <date>; the organizer can reclaim it." Claim disabled.
- Relayer down → "Could not submit right now — nothing was spent. Try again." (retry, same signature).
- Organizer reclaim: after deadline, **Reclaim unclaimed** on the receipt page (organizer wallet) returns held XLM to the run's organizer. No disputes, no arbitration.

## 4. Address check branches

| Destination | Condition | Result | Message (plain words) |
| --- | --- | --- | --- |
| G… account | exists, funded, trustline ok | Ready | "Ready" |
| G… account | not found | Blocked | "This account doesn't exist yet. Ask them to fund it, or use a claim link." |
| G… account | below reserve / no XLM | Blocked | "This account can't receive funds yet — it needs a little XLM first, or use a claim link." |
| G… account | no trustline for payout asset (non-XLM) | Blocked | "This account hasn't added USDC yet." |
| G… exchange deposit address | known exchange address and no memo | Blocked | "This looks like an exchange deposit address. Prizes sent here without a memo are lost. Use a muxed M… address or a claim link." |
| G… + memo | known exchange address with memo | Ready (memo recorded) | "Ready — memo set" |
| M… muxed address | valid | Ready | "Ready — memo handled by the muxed address" |
| "no wallet yet" | — | Claim link | "Create claim link" |
| optional test payment | 1 stroop (0.0000001 XLM) to Ready destination | Sent | Winner sees "Test payment received ✓" on claim page / organizer sees "Confirmed" |

The exchange list comes from a cited public source (verified in `evidence/gate1/assets.md`); entries not in the list are not blocked, and the page says the list is a blocklist, not a guarantee.

## 5. Verified technical constraints on the claim (from the Gate 1 passkey spike)

- `smart-account-kit@0.11.1` deploys the smart account via `CreateContractV2`; the kit posts `{func, auth}` / `{xdr}` to its configured `relayerUrl` with no auth header. The app therefore exposes a **same-origin `/api/send` proxy** that wraps the body as `{"params": …}` and adds `Authorization: Bearer <CHANNELS_API_KEY>` server-side. Locally a small Node server serves the built app + `/api/send`; on Vercel it is a serverless function reading `CHANNELS_API_KEY` (never `VITE_*`).
- Relayer endpoint `https://channels.openzeppelin.com/testnet`; a free testnet key comes from an unauthenticated `GET https://channels.openzeppelin.com/testnet/gen` (201, `{apiKey}`). No signup or email.
- Testnet constants: smart-account WASM hash `c514d35e…4b9e1`, WebAuthn verifier `CC7EKIHQ…IOM3F`, native XLM SAC `CDLZFC3S…GCYSC`.
- WebAuthn RP ID is the page hostname (no port): `localhost` in dev, the stable production domain on Vercel. Passkeys cannot work from an `http://127.0.0.1` origin.
- Claiming a brand-new G-address with less than 1 XLM fails in the XLM SAC (new account reserve); the claim destination is the smart-account contract address, created first in the same sponsored flow, so no XLM is needed up front.
- Swapping the passkey for a real browser/OS ceremony is tested in the browser during Phase B; the spike used a software P-256 authenticator in Node with the exact WebAuthn payload shape.
