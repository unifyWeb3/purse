# Wireframes — every judge-path screen (low-fi, Dec 21 2026)

One token set for all frames. Grid: 12-col, max width 1180px, 8px spacing. Type: 12/14/16/20/24/32.
Colour: bg #0f1216 · surface #161b21 · border #26303a · text #e8edf2 · muted #93a1ad · accent #e8b33a (XLM gold) · ok #4fb36b · warn #d9a13d · bad #e0645a. Radii 6px. Tabular figures for all numbers.

---

## S0. Landing / run table (judge entry, no wallet)

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ Purse   ·   testnet                         [Try the demo run]  [New run]    │  ← demo run is primary CTA
├──────────────────────────────────────────────────────────────────────────────┤
│ Pay dollar-priced prizes in XLM.                                             │
│ One public receipt shows how each dollar became XLM.                         │
│                                                                              │
│  XLM / USD right now   Reflector 0.093812  ·  RedStone 0.093780  ·  median   │  ← oracle strip, live, with ages
│                        0.093796   (updated 2m ago / 5h52m ago)      [details]   │
├──────────────────────────────────────────────────────────────────────────────┤
│ Stellar Hacks: Full Orbit — winners payout     Demo run · testnet · 3 of 3   │
│ $10,000.00 total            4 winners pending address check                  │
│                                                                              │
│ WINNER            USD        DESTINATION             CHECK          STATUS  │
│ ● Ada O.         [ 4,000.00] GAB…            wallet   not checked   —       │  ← row select → ticket
│ ● Chidi E.       [ 2,000.00] exchange-style wallet   not checked   —       │
│ ● Lagos student  [   400.00] no wallet yet → link    not checked   —       │
│ ● Tomi A.        [ 3,600.00] M…                    wallet   not checked   —       │
│                                                                              │
│ [ Run address check ]   (primary)                                            │
├──────────────────────────────────────────────────────────────────────────────┤
│ Selected: Chidi E. — $2,000.00                                               │
│ At median 0.093796 XLM/USD → 21,322.XXXXXXX XLM                              │
│ Any stale price or >2% divergence between the two sources → nothing is paid │  ← risk next to claim
└──────────────────────────────────────────────────────────────────────────────┘
```

States — **empty**: no demo run available → "No runs yet" + [Try the demo run] + [New run] (works offline-ish: shows "Live price unavailable" never a fake price). **loading**: skeleton rows ×4, oracle strip "reading…". **error**: one or both oracle strip cells "unavailable" (with retry), table still readable; primary action disabled only if the pay step needs it. **success**: rows with status chips (see S2/S3).

---

## S1. Run builder (organizer; wallet-less in demo, Wallets Kit for own run)

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ ← Runs           New payout run                          [testnet demo run]   │
├──────────────────────────────────────────────────────────────────────────────┤
│ Run name  [ Stellar Hacks Full Orbit — winners payout               ] 100/100 │
│ Pay in    (●) XLM   ( ○ USDC — not yet available )                           │
│                                                                              │
│ WINNER LABEL        USD AMOUNT      DESTINATION                    [×]      │
│ [ Ada O.         ] [$ 4000.00  ] (●) address G… / M…  (○) no wallet yet      │
│ [ Chidi E.       ] [$ 2000.00  ] (●) address [G…]                           │
│ [ Lagos student  ] [$  400.00  ] (●) address  (○) no wallet yet → claim link│
│ [ + Add winner ]                                                             │
│                                                                              │
│ 4 winners · total $10,000.00                                                 │
│ [ Save run ]  (primary, enabled when ≥1 valid winner and name not empty)     │
└──────────────────────────────────────────────────────────────────────────────┘
```

States — **empty**: zero winners, "Add your first winner". **loading**: saving spinner on button only. **error**: inline per field (amber/red): "Enter an amount greater than $0.00", "Enter a Stellar address (starts with G or M), or choose 'no wallet yet'", "Add a label". **success**: navigates to S2 with toasts "Run saved"; the demo variant is pre-seeded (3 winners) — no typing needed for the judge.

---

## S2. Address check

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ ← Run builder      Address check — Stellar Hacks payout    Demo run · testnet│
├──────────────────────────────────────────────────────────────────────────────┤
│ 4 winners · $10,000.00            [Re-run check]                             │
│                                                                              │
│ WINNER       USD       WHAT WILL RECEIVE                     RESULT           │
│ Ada O.       4,000.00  GAB…                                  ● Ready          │
│   └ account exists · funded · payout asset XLM (native)                       │
│ Chidi E.     2,000.00  exchange-style G… (no memo)           ■ Blocked        │
│   └ This looks like an exchange deposit address. Prizes sent here without    │
│     a memo are lost. Use a muxed M… address or a claim link.    [Fix row]    │
│ Lagos stud.    400.00  no wallet → claim link                 ● Claim link   │
│   └ Held for Lagos student until claimed (deadline 27 Dec 2026, 12:00)        │
│ Tomi A.      3,600.00  M… (muxed, memo handled)              ● Ready          │
│   └ muxed address: memo included, no separate memo needed                     │
│                                                                              │
│ [ ] Send a $0.0000001 test payment to ready winners   (optional)        [?]  │
│                                                                              │
│ 3 ready · 1 blocked            [ Pay 3 winners — $9,600.00 ]  (primary)      │
└──────────────────────────────────────────────────────────────────────────────┘
```

States — **loading**: each row's chip is "Checking…" with skeleton on the detail line (no false Ready). **error**: row says "Could not check — Retry", the row is NOT counted ready, and the pay count excludes it; page-level RPC failure banner. **empty**: zero winners → back to builder. **success**: summary "3 ready · 1 blocked" and primary button enabled for the ready total only. **test payment**: after sending, chip "Test sent — waiting for winner" → "Confirmed ✓".

---

## S3. Pay run (result or refusal)

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ ← Address check    Pay run — Stellar Hacks payout          Demo run · testnet│
├──────────────────────────────────────────────────────────────────────────────┤
│ STEP 1  Read the rate from two sources            (in progress → done)       │
│   Reflector (SEP-40)   XLM/USD 0.093812   updated 14:02:11 UTC (2m ago)  ✓  │
│   RedStone adapter     XLM/USD 0.093780   updated 08:10:44 UTC (5h 52m ago) ✓  │
│   median 0.093796   ·  staleness limits 15m / 6h  ·  divergence limit 2%     │
│                                                                              │
│ STEP 2  Convert & pay  ──►  converting at 0.093796 XLM/USD … paying …       │
│                                                                              │
│ WINNER            USD        XLM               STATUS            TX          │
│ Ada O.            4,000.00   42,644.…XLM       ● Paid            view ↗     │
│ Lagos student       400.00   4,264.…XLM        ● Held (claim)    link copy   │
│ Tomi A.           3,600.00   38,379.…XLM       ● Paid            view ↗     │
│ Chidi E.          2,000.00   —                 — Not paid (blocked)          │
│                                                                              │
│ Total paid $7,600.00 · 84,289.… XLM      [ Open receipt ]  [ Copy receipt ] │
├──────────────────────────────────────────────────────────────────────────────┤
│ REFUSED VARIANT                                                              │
│ ■ Nothing was paid — RedStone price is stale (6h 12m old, limit 6h 0m)     │
│   Reflector 0.093812 at 14:02 UTC · RedStone 0.093780 at 08:10 UTC           │
│   No money moved. Refusal recorded on-chain. [ Check prices again ]          │
└──────────────────────────────────────────────────────────────────────────────┘
```

States — **loading**: step chips (reading → converting → paying → done); each row shows "—" until confirmed; totals not shown until final. **error** (generic RPC): "Could not reach testnet — nothing was paid. Try again." **success**: all ready rows Paid/Held with explorer links; totals; receipt CTA. **refused**: as above, no totals, pay disabled until fresh check passes.

---

## S4. Receipt (public, no wallet)

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ Purse receipt · /r/<run_id>              [Copy link]  [Back to runs]          │
├──────────────────────────────────────────────────────────────────────────────┤
│ Stellar Hacks: Full Orbit — winners payout                                   │
│ Paid 21 Dec 2026 · Demo run · testnet         status: Paid · 3 of 4 winners  │
│ $7,600.00 paid · 84,289.… XLM · median 0.093796 XLM/USD                      │
├──────────────────────────────────────────────────────────────────────────────┤
│ RATE PROOF  (recorded on-chain in event)                                      │
│ SOURCE           CONTRACT        PRICE      UPDATED (UTC)     AGE AT PAY    │
│ Reflector SEP-40 CCYOZ…RN63      0.093812   14:02:11          2m     ✓      │
│ RedStone         CBIHT…BK3       0.093780   08:10:44          6h     ✓      │
│ median 0.093796  · limits: staleness 15m / 6h · divergence 2% · observed 0.03%│
│ on-chain: rate-receipt event → tx hash link ↗                                 │
├──────────────────────────────────────────────────────────────────────────────┤
│ PAYOUTS                                                                      │
│ WINNER         USD        XLM AT MEDIAN      RECEIVED AT             TX      │
│ Ada O.         4,000.00   42,644.…XLM        GAB…                    view ↗  │
│ Lagos student    400.00   4,264.…XLM         claim <id> (unclaimed)  claim → │
│ Tomi A.        3,600.00   38,379.…XLM        M…                      view ↗  │
│ Chidi E.       2,000.00   not paid           — exchange address, no memo  —  │
├──────────────────────────────────────────────────────────────────────────────┤
│ REFUSAL HISTORY                                                              │
│ 21 Dec 14:03 UTC — refused: RedStone stale (6h 02m, limit 6h)   tx ↗      │
│ (none yet → "No refused runs for this receipt.")                             │
└──────────────────────────────────────────────────────────────────────────────┘
```

States — **empty/unknown**: "No run with this ID. Check the link." **loading**: header skeleton + row skeletons. **error**: "Could not load this receipt from testnet — Retry". **success**: full proof; copy-link confirms "Copied".

---

## S5. Claim (winner, public link, passkey)

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ Purse · claim                                        testnet · no wallet needed│
├──────────────────────────────────────────────────────────────────────────────┤
│ Lagos student — your prize                                                   │
│                                                                              │
│   $400.00  =  4,264.…XLM                                                     │  ← biggest number on screen
│   at 0.093796 XLM per USD, rate on 21 Dec 2026 (Reflector + RedStone median) │
│                                                                              │
│  ● Waiting to be claimed            deadline: 27 Dec 2026, 12:00             │
│                                                                              │
│  [ Create a passkey & claim ]   (primary)                                    │
│   No wallet or XLM needed. Fees are sponsored.                               │
│                                                                              │
│  How you get it: a passkey is made on this device (Face ID / fingerprint /   │
│  PIN). Your prize goes to the smart account that passkey controls.           │
├──────────────────────────────────────────────────────────────────────────────┤
│ [ after click ]  ● Creating passkey…   →   ● Submitting claim…   →           │
│ [ success ]      ● Claimed — 4,264.…XLM is in your smart account   tx ↗      │
│                  Smart account: C…   ·   Keep this link; it can't be reused. │
└──────────────────────────────────────────────────────────────────────────────┘
```

States — **loading**: "Checking your claim…" skeleton. **error**: bad/missing link → "This claim link isn't valid"; claimed → "Already claimed on 21 Dec 14:20 UTC" + tx link; expired → "This claim expired on <date>. The organizer can reclaim it." + no button; relayer failure → "Could not submit right now — nothing was spent." [Try again]. **test payment** (optional): a small chip "Test payment received ✓". **success**: claimed card with smart account address and explorer link. Passkey unsupported browser → plain message "This browser can't create a passkey. Open this link in Chrome, Safari, or Edge on a device with Face ID, fingerprint, or screen lock."

---

## Brief check on these frames

- 2-minute judge path uses only S0 → S2 → S3 → S4 → S5; no typing, no wallet extension, no XLM. Yes.
- Every screen has empty, loading, error, success. Yes.
- Weakest screen: S3 refusal ("nothing paid, why") and S5 relayer-down — both say what did NOT happen in plain words.
- No fake numbers anywhere: every figure comes from testnet RPC state or event logs; absent data reads "unavailable".
