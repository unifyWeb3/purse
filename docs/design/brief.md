# Purse — design brief

> Written before the build, on 21 December 2026, last edited on the 26th, and kept as the plan it was. The demo, the numbers and some checks changed since, and on the 27th so did the look: the dark screens it asks for became the light ones in design.md. How the app works now is in the [README](../../README.md) and [design.md](../design.md).

## The person and the situation

Two people, one money movement:

- **The organizer** — the Stellar Hacks payout admin. The rules promise ten winners "$10,000, valued in U.S. dollars and paid in XLM", converted "at a publicly available market rate on the day the prize is sent". Today that means reading a rate on a website, converting by hand, checking each address (does it exist? does it need a memo? is it an exchange deposit address?), sending ten payments one by one, and answering "how did you get that XLM amount?" with screenshots.
- **The winner** — a student in Lagos owed "$400, paid in XLM" with no wallet yet. Today they must install a wallet, fund it with XLM for fees before they can receive anything, and understand why $400 became whatever number of XLM landed.

## The one task

**Organizer:** turn a list of dollar-priced winners into one paid run on Stellar, with a public receipt showing exactly how each dollar became XLM.
**Winner:** open one link, claim their XLM with a passkey, no wallet install, no XLM for fees.

## The 10-second promise

First screen, no scrolling: "Pay dollar-priced prizes in XLM, with a rate receipt anyone can check." Below it, the real run table: ten winners, $10,000.00, the two live XLM/USD sources and the resulting XLM per $1, and one primary action: **Check recipients & pay**.

## Success looks like

- Organizer: one screen shows every winner paid, the exact median rate and both oracle reads, every transaction linked to stellar.expert, and one copyable receipt URL.
- Winner: the claim page says "$400.00 = 1,2XX.XXXXXXX XLM at the rate on 21 Dec 2026", one tap creates a passkey, the claim is confirmed and linked, and no wallet or XLM was needed in advance.

## The 2-minute judge path (screen by screen)

| Step | Screen | What the judge does | Time |
| --- | --- | --- | --- |
| 1 | Landing / run table | Opens the live URL logged out. Sees the demo run (3 winners, $10,000, one claim-link winner, one exchange address that will be blocked) and the live oracle strip. Presses **Run address check**. | 15 s |
| 2 | Address check | Sees each winner's result: ready, blocked (exchange address without memo), claim link. One winner is a muxed `M…` address accepted as the memo-free fix. Presses **Pay 3 winners**. | 25 s |
| 3 | Pay run | Sees the two oracle reads (Reflector + RedStone, prices, timestamps, median) and the on-chain result: paid rows with XLM amounts and tx links, or a refusal with the reason. | 20 s |
| 4 | Receipt | Public receipt page, no wallet: rate proof table, every payout with explorer link, refusal history. Copies the claim link. | 20 s |
| 5 | Claim | Opens the claim link in a fresh tab, sees "$400.00 = 1,2XX.X XLM", creates a passkey, claims. Sponsored fee, confirmed, explorer link. | 30 s |

No wallet extension is needed anywhere on this path. An organizer who wants to pay their own run connects a wallet (Stellar Wallets Kit) from the run builder.

## Content inventory (real data only; nothing invented)

| Screen | Real data shown | Empty | Loading | Error | Success |
| --- | --- | --- | --- | --- | --- |
| Run table (landing) | Run name, winner count, total USD, per-winner label + USD, destination type (wallet / claim link / exchange), status; live oracle strip (price, source, age) | No runs yet: "Create a run" + "Try the demo run" | Skeleton rows; oracle strip "reading…" | Oracle unreachable: strip shows "unavailable", run can still be checked, pay disabled with reason | Rows with status chips |
| Run builder | Winner rows (label, USD amount, destination or "no wallet yet"), totals | Empty row list, "Add winner" | Validate on submit only | Field-level errors: amount must be > $0.00; address must be a G… or M… key or "claim link" | Run saved, moves to address check |
| Address check | Per winner: result (Ready / Blocked / Claim link), reason in plain words, address, check items (exists, funded, trustline), optional "Send $0.0000001 test payment" | No winners → back to builder | Per-row pending state | Address check RPC error → row shows "Could not check, try again" (never "OK") | All rows resolved; primary button enabled for ready rows |
| Pay run | Oracle proof (source, contract, price, timestamp, age), median, per-winner XLM at median, totals; progress per payment; refusal message | Nothing to pay | Reading oracles → converting → paying (per-row pending / confirmed / failed + explorer link) | Refused: stale oracle / divergent oracles / no funds / auth; plain message + what to do | Receipt link + summary |
| Receipt (public) | Run name, date, status, median rate, both oracle prices + timestamps + IDs, limits (staleness, divergence), every payout (label, USD, XLM, address, tx link), refusals with reason and tx link | Unknown run: "No run with this ID" | Loading receipt from chain | RPC error: "Could not load the receipt — retry" | Complete receipt, copy-link button |
| Claim | Winner label, USD, XLM at run rate, status (waiting / claimed / expired), passkey state | Link missing/expired: plain explanation | "Checking your claim…" → "Creating passkey…" → "Waiting for confirmation…" | Claim already used; expired; relayer unavailable (retry, nothing lost) | "400.00 USD claimed → XLM in your smart account", tx link |

## Constraints

- Testnet only (Protocol 30). No mainnet, no real money.
- Vite + React + TypeScript in `apps/web`; organization and addresses via Stellar Wallets Kit; claim via Smart Account Kit + OpenZeppelin Relayer.
- Public pages (receipt, claim) need no wallet and no login.
- Design: dark, data-first, one accent colour, modest radii (≤ 8px), no gradients, no glow, no floating card stacks; numbers in tabular figures; 4/8 px spacing grid; type scale 12/14/16/20/24/32.
- Plain words on screen. Internal names (contract function names, `i128`, stroops) never appear in the UI.
- Missing data shows "unavailable" — never a dash that looks like a number or a fake value.
- Synthetic or demo data is labelled "Demo run · testnet".

## Non-goals

No bank off-ramps, no multisig approvals, no KYC, no agent spend limits, no x402, no disputes or arbitration. Claim links only hold a named winner's share until claimed, or until the organizer reclaims it after the deadline in the run.

## Weakest point (named honestly)

The passkey claim depends on a third-party relayer (OpenZeppelin) being reachable on testnet. Cut order if short: USDC option, then the test payment — never the two-oracle receipt or the stale-price refusal.
