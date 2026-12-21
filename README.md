# Purse

**Pay dollar-priced prizes in XLM, with one public receipt that shows how each dollar became XLM.**
Built for Stellar Hacks: Full Orbit. Stellar **testnet only**, no real money.

For hackathon organizers and grant admins who promise "$10,000, paid in XLM" and then have to defend the rate they used. Purse's contract reads two independent oracles (Reflector and RedStone), refuses to pay when either price is stale or they disagree, converts at the median, and records the proof on-chain. Winners without a wallet claim with a passkey and pay no fees.

- **Live app:** _pending deploy (needs the owner's go-ahead); run it locally below_
- **Demo video:** _not recorded yet_
- **Contract (testnet):** [`CB7VDSWBDESKGWPKEA4ETC5RUTID7342JVXJZG5TZXWI4VCOZE7MUDIM`](https://stellar.expert/explorer/testnet/contract/CB7VDSWBDESKGWPKEA4ETC5RUTID7342JVXJZG5TZXWI4VCOZE7MUDIM) · wasm sha256 `f1984f79…2c81f` · deploy tx [`e681712a…bd61`](https://stellar.expert/explorer/testnet/tx/e681712ac6b6e6dbb78170bd28ccb8e4de692e9a166e13f5a3659ba84836bd61)

## One real result

Run [#2](deployments/testnet.json) paid $100.00 of a $120.00 prize list: Ada O. and Tomi A. (a muxed address) were paid at the oracle median, "Lagos student" got a claim link held by the contract, and "Chidi E." was left unpaid because his address is a known exchange deposit that needs a memo. A passkey claim from a fresh browser moved the held prize into a smart account with no wallet and no XLM. Run [#3](deployments/testnet.json) is a real refusal: with the RedStone age limit set to 1 s, `pay_run` returned `redstone_stale`, recorded it on-chain and moved nothing (limits then restored to 15 min / 6 h / 2%).

## Try it in 2 minutes (no keys needed)

```bash
git clone <repo> && cd purse && npm ci
npm run smoke        # 15 live checks against the testnet contract: config, receipt math, refusal run, tx status
npm run build && npm start   # then open http://localhost:3000/r/2 (paid receipt) and /r/3 (refusal)
```

The receipt page shows both oracle readings, their ages and the limits, the median, and per-winner USD → XLM. The demo-run button and the passkey claim need the server keys in `.env.example` (a Channels testnet key and a funded testnet organizer secret); they are not in the repo.

## What breaks without the sponsor tech

Without Reflector and RedStone there is no rate to prove, only a number the organizer typed. Without the Soroban contract the receipt is a screenshot. Without Smart Account Kit and the OpenZeppelin relayer, winners without a wallet cannot be paid.

## Limits

- Testnet only. No audit. The contract admin can change the oracle limits (each receipt records the limits it used).
- The exchange-address list is a dated StellarExpert Open Directory snapshot (2026-12-21), not a guarantee. Exchanges that need a memo are blocked, not worked around.
- A run is paid once. Entries left out of that payment (blocked or unchecked) stay unpaid.
- Wallet-signed run creation and payment (`/new`) have not been exercised end to end yet. The demo path uses a server-held testnet key and a per-IP limit that is in-memory per instance.
- Memo-required data: StellarExpert Open Directory, MIT, https://stellar.expert/explorer/directory?tag[]=memo-required.

## Layout

`contracts/purse` Soroban contract (43 tests) · `packages/client` typed client · `apps/web` React app and `/api/send`, `/api/demo` · `scripts` deploy, demo, refusal drill, smoke · `deployments/testnet.json` the single source of IDs.
