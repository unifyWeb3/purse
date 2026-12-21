# Purse

**Pay dollar-priced prizes in XLM, with one public receipt that shows how each dollar became XLM.**
Built for Stellar Hacks: Full Orbit. Stellar **testnet only**, no real money.

For hackathon organizers and grant admins who promise "$10,000, paid in XLM" and then have to defend the rate they used. Purse's contract reads two independent oracles (Reflector and RedStone), refuses to pay when either price is stale or they disagree, converts at the median, and records the proof on-chain. Winners without a wallet claim with a passkey and pay no fees.

- **Live app:** https://purse-lime.vercel.app (testnet; "Try the demo run" runs the whole loop, no wallet needed)
- **Demo video:** _not recorded yet_
- **Contract (testnet):** [`CAFUQ3LAMPWRTBTBEUS47QTWEX2LS75DF2EH6IKGOVRHCNAWA7YQKGVO`](https://stellar.expert/explorer/testnet/contract/CAFUQ3LAMPWRTBTBEUS47QTWEX2LS75DF2EH6IKGOVRHCNAWA7YQKGVO) · wasm sha256 `675b44be…aa2476` · deploy tx [`2d142e37…c0ae`](https://stellar.expert/explorer/testnet/tx/2d142e377ee333af9e175224ef6f82ffef5908ab0f74a299fa5a5abcbaf5c0ae)

## One real result

Run [#1](deployments/testnet.json) was a $120.00 prize list. Round 1 paid the three ready winners, $100.00 in all, at the Reflector/RedStone median: Ada O., Tomi A. (a muxed address), and "Lagos student", whose prize is held by the contract for a claim link. "Chidi E." was left unpaid because his address is a known exchange deposit that needs a memo. The organizer then fixed his address to a personal wallet (`set_destination`) and paid him in round 2, $20.00 at a fresh rate check. The run ends fully paid with two receipts, and the stroops in the receipts equal the stroops in the entries (nothing created or lost). Run [#2](deployments/testnet.json) is a real refusal: with the RedStone age limit set to 1 s, `pay_run` returned `redstone_stale`, recorded it on-chain and moved nothing (limits then restored to 15 min / 6 h / 2%). Every transaction is linked under [Verified artifacts](#verified-artifacts).

## Verified artifacts

Every row is a testnet transaction or object you can open. `npm run smoke` re-checks them live (23 checks, no keys needed).

| Artifact | Link | What it proves |
| --- | --- | --- |
| Contract ID | [`CAFUQ3LAMPWRTBTBEUS47QTWEX2LS75DF2EH6IKGOVRHCNAWA7YQKGVO`](https://stellar.expert/explorer/testnet/contract/CAFUQ3LAMPWRTBTBEUS47QTWEX2LS75DF2EH6IKGOVRHCNAWA7YQKGVO) | The deployed Purse contract (admin `purse-admin`, Reflector + RedStone + native XLM SAC wired at deploy). |
| Wasm sha256 | [`675b44be…aa2476`](https://stellar.expert/explorer/testnet/contract/CAFUQ3LAMPWRTBTBEUS47QTWEX2LS75DF2EH6IKGOVRHCNAWA7YQKGVO) | `675b44be2c1aaa912cb61e5aa17b48a7f32c8650acc534f309bf55a695aa2476`. `npm run smoke` downloads the on-chain wasm and checks this hash; the 26,021-byte build matches `contracts/purse`. |
| Wasm upload tx | [`f32caee0…253c`](https://stellar.expert/explorer/testnet/tx/f32caee05e856dd4f07eea09770fde44abcd89411b309b8f242448e9ae38253c) | Uploads the contract code. |
| Deploy tx | [`2d142e37…c0ae`](https://stellar.expert/explorer/testnet/tx/2d142e377ee333af9e175224ef6f82ffef5908ab0f74a299fa5a5abcbaf5c0ae) | Creates the contract instance and runs its constructor (limits 900 s / 21,600 s / 200 bps). |
| Demo run #1: create | [`72909ad4…8052`](https://stellar.expert/explorer/testnet/tx/72909ad43c08f54b0c38dd62489d5cc8727bd5a8942c05d5624d10fbb5288052) | Four prizes totalling $120.00, written on-chain (wallet, exchange address, claim link, muxed). |
| Demo run #1: pay round 1 | [`2f0f3223…b870`](https://stellar.expert/explorer/testnet/tx/2f0f3223d25ed9cc944abc78f5825c3748ec13bc1f58f9b478d790a1ed27b870) | `pay_run` for the three ready entries: $100.00 converted at the dual-oracle median; receipt 1 recorded; the claim prize is held by the contract. |
| Demo run #1: set_destination | [`4369b434…1966`](https://stellar.expert/explorer/testnet/tx/4369b43483d1d535bd4373c35a1291b7465ce9f53316beaa77a62f02ba991966) | Organizer replaces the exchange-deposit address of Chidi E. with a personal wallet (a different address, same prize). |
| Demo run #1: pay round 2 | [`813dc8b3…02d4`](https://stellar.expert/explorer/testnet/tx/813dc8b3d9095d54ad4fb0e068750b478530b53cf965d99537f91678b4d002d4) | `pay_run` for the fixed entry at a new rate check: $20.00 paid; receipt 2 recorded; run is fully paid at $120.00 and the two receipts' stroops equal the entries' stroops. |
| Refusal run #2: arm limits | [`132e9c22…0edb`](https://stellar.expert/explorer/testnet/tx/132e9c223dfc5339c02f94885f560f10cc9f31d3687b696190018774b8a00edb) | Admin `set_limits(900, 1, 200)`: RedStone may be at most 1 s old, so the guard must trip. |
| Refusal run #2: create | [`13969891…1429`](https://stellar.expert/explorer/testnet/tx/13969891870c57c107ecd58a4d40b14aed12af80c63da97aa363f9f764931429) | One $1.00 entry. |
| Refusal run #2: refused pay | [`27fcc740…3069`](https://stellar.expert/explorer/testnet/tx/27fcc740191c42173ac8cf41e8192b33377eb02ba4d398e7537fd20c0ade3069) | `pay_run` returns `Refused(redstone_stale)`, persists the refusal and moves no funds. |
| Refusal run #2: restore limits | [`381eca4e…00e3`](https://stellar.expert/explorer/testnet/tx/381eca4e38764b0f050b2f93e4232aba511afd585f736d709d22b8a6251b00e3) | Admin restores `set_limits(900, 21600, 200)`. |

Run IDs are in [`deployments/testnet.json`](deployments/testnet.json) (`demoRunId` 1, `refusalRunId` 2).

## Try it in 2 minutes (no keys needed)

```bash
git clone <repo> && cd purse && npm ci
npm run smoke        # 23 live checks against the testnet contract: config, wasm hash, receipt math, conservation, refusal run, tx status
npm run build && npm start   # then open http://localhost:3000/r/1 (paid receipt, two rounds) and /r/2 (refusal)
```

The receipt page shows both oracle readings, their ages and the limits, the median, and per-winner USD → XLM. The demo-run button and the passkey claim need the server keys in `.env.example` (a Channels testnet key and a funded testnet organizer secret); they are not in the repo.

## What breaks without the sponsor tech

Without Reflector and RedStone there is no rate to prove, only a number the organizer typed. Without the Soroban contract the receipt is a screenshot. Without Smart Account Kit and the OpenZeppelin relayer, winners without a wallet cannot be paid.

## Limits

- Testnet only. No audit. The contract admin can change the oracle limits (each receipt records the limits it used).
- The exchange-address list is a dated StellarExpert Open Directory snapshot (2026-12-21), not a guarantee. Exchanges that need a memo are blocked, not worked around.
- A run can be paid in rounds. Entries left out of a round (blocked or unchecked) stay pending; the organizer can fix their destination and pay them in a later round.
- Wallet-signed run creation and payment (`/new`) have not been exercised end to end yet. The demo path uses a server-held testnet key and a per-IP limit that is in-memory per instance.
- Memo-required data: StellarExpert Open Directory, MIT, https://stellar.expert/explorer/directory?tag[]=memo-required.

## Layout

`contracts/purse` Soroban contract (50 tests) · `packages/client` typed client · `apps/web` React app and `/api/send`, `/api/demo` · `scripts` deploy, demo, refusal drill, smoke · `deployments/testnet.json` the single source of IDs.
