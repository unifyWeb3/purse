# References — what we take from each (decisions, not skins)

Read Dec 21 2026. Each note ends with the one thing to avoid.

## 1. roster.finance (user's reference)

Dark, dense, data-first. The hero states one clear trade, then the live market table sits just below the fold: columns for market, mark, change, best ask, depth, basis, tier. Selecting a row updates a ticket beside it with the real terms: expiry, premium, break-even, max loss. Numbers are bold in tables and the headline figure is the largest text on screen. Microcopy is blunt and declarative, and the main risk is stated next to the main claim ("Contracts can expire worthless. Maximum loss is the premium plus fees."). Numbered sections walk through the product plainly. Two calls to action (a primary and a secondary) appear together, and a "What this is not" section answers objections.

**Decisions for Purse**
- The run table is the hero: the first screen is the real list of winners (who, how much USD, destination kind, status), not a marketing page. The money figure ($10,000.00) is the largest number on the page.
- Selecting a winner row updates a side ticket showing how that person's USD converts at the live median rate — the "ticket" pattern from roster's term panel.
- One primary action per step ("Run address check" → "Pay 3 winners"); one secondary ("Try the demo run").
- Blunt risk copy next to the claim: "If either price is stale or the two disagree by more than 2%, nothing is paid and the refusal is written on-chain."
- Proof blocks are plain numbered sections; tables carry tabular figures.

**Avoid:** its 25-section marketing length. Purse's landing should be the working run table plus the proof; limits go in five lines at the bottom.

## 2. Alloy on Stellar (HackMeridian 2026 Scale 1st, `0xDanomite/alloy-stellar`)

Oracle discipline is the product: two oracles with staleness limits and a divergence check, plus a mainnet evidence table that links every contract and every transaction, including a failure drill (clawback), and a property test on the conversion math. The README shows a "what a judge can check" table before prose and the repo ships a testnet rehearsal of the same script it runs on mainnet.

**Decisions for Purse**
- The receipt page is an evidence table first: oracle IDs, price + timestamp from each, median, limits, then one row per payout with tx hash linked to stellar.expert — and the refusal history sits in the same table, not hidden.
- Contract tests include a property test on USD → stroops conversion (sum of payouts never exceeds the funded amount) and golden tests where a stale feed and a divergent feed both refuse.
- Limits live in contract config (staleness per oracle, divergence bps) with values chosen from each feed's measured cadence (RedStone heartbeat is 12–24 h).

**Avoid:** its single-purpose DeFi surface. We borrow the oracle discipline, not RWA fund mechanics.

## 3. 4ward (HackMeridian 2026 runner-up, `ygk94/4ward`)

Live Vercel link at the very top, a worked cost example with exact numbers (invoice in MXN → USDC at the locked price), a "what is real vs simulated" honesty section, and a demo-speed `time_factor` so a 90-day hedge settles in five real minutes while tests cover the production build. The UI shows the same locked-price number before and after.

**Decisions for Purse**
- Put the live URL, the receipt link and the demo video at the top of the README; one worked example ($400 → X XLM at the median) is on the claim page and in the receipt.
- Show the exact number before the click (rate, XLM per winner, total) and the same number after — no changing figures.
- No artificial time compression is needed: testnet pay runs confirm in seconds. Do not build a fake ticking counter.

**Avoid:** mock oracles in the demo path. Purse reads the real testnet Reflector and RedStone feeds; when they are stale, the product refuses and shows why.

## 4. BookerBob and TroqPay (HackMeridian 2026 runners-up, `hustle1hustle/…`, `troqpay/private-yield`)

Both lead with a **"For judges, 60 seconds"** / **"Judge quick start"** block: the live URL, the exact clicks, labelled testnet tx hashes (including failure), and one command (`npm run smoke`) whose expected output is printed. TroqPay prints a golden test where a tampered input returns false.

**Decisions for Purse**
- Repo `AGENTS.md` and README open with "Try it in 2 minutes": live link or `npm run demo`, then expected output with tx hashes.
- `npm run smoke` asserts the expected output, including the refusal path (stale/divergent oracle → refused, no payout) and the blocked-address path.
- Every number in the README (rate, XLM amounts, counts) is copied from a script output, never typed from memory.

**Avoid:** keeping post-event changes in the judged repo; tag `submission` and freeze.

## 5. Vigil (our own earlier build, vigiltheta.vercel.app)

Its structure was clean but the lessons file records the failure: a judge could not finish the loop in 2 minutes, there was no faucet or sponsored-gas help, and the README led with disclaimers.

**Decisions for Purse**
- The judge path never needs a wallet extension or XLM: claim fees are sponsored and the demo run is pre-seeded.
- Limits sit in five lines under the success case, not at the top.

**Avoid:** trying to do everything at once; the core loop ships first, USDC option is stretch-only.
