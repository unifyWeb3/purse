# Purse

**Pay dollar-priced prizes in XLM, and publish a receipt that proves the rate.**

A hackathon promises "$400, paid in XLM". Someone then picks a rate off a website, converts by hand, and hopes no winner pasted an exchange address that needs a memo. This event's own rules (section 6) describe that job: prizes are "valued in U.S. dollars and paid in XLM" at "a publicly available market rate … on the day the prize is sent". Nothing records which rate was used.

**Who it is for:** people who run hackathons, grants and bounties, and the winners they pay, including winners with no wallet. It starts with events that already pay in XLM, like this one. Slow, unclear payouts are a known problem: in February 2024 the person running Safe's hackathon prizes [wrote](https://forum.safe.global/t/revisiting-the-prize-distribution-process-of-hackathon-a-call-for-simplification-and-transparency/4721) that only half the winners of an October 2023 event had been paid.

**Live app:** https://purse-lime.vercel.app (Stellar testnet, no login, no wallet needed)

## Try it in 2 minutes

1. Open the [live app](https://purse-lime.vercel.app) and press **Try a fresh demo run**. Four winners, $120.00.
2. **Address check.** One winner gave an exchange deposit address, so they are blocked. The other three are ready.
3. **Pay.** The contract reads two price oracles, converts at the midpoint and pays. Open the receipt.
4. **Claim as Lagos student.** This winner has no wallet. A passkey creates one and claims the prize; fees are sponsored.
5. Go back to **Address check**, fix the blocked address (any funded testnet `G…` account, for example `GD2HBHR36HRKPUOQG3WNB36XF52RX2W2J3PSDKGQNOEUG2NOQBCKLCHQ`), and pay that winner in round 2.

No clicking: read [a run paid in two rounds](https://purse-lime.vercel.app/r/1) and [a payment the contract refused](https://purse-lime.vercel.app/r/2).

## How to run

Needs Node 22.12 or later. No keys, no `.env`, no wallet.

```bash
git clone https://github.com/unifyWeb3/purse.git && cd purse
npm ci
npm run demo     # one command: makes a throwaway testnet organizer, creates a run, checks addresses, pays, prints the receipt and a claim link
```

| Command | What it does |
| --- | --- |
| `npm run smoke` | 23 read-only checks of the live contract: code hash, limits, receipt maths, conservation, the refusal, every transaction below |
| `npm run build && npm start` | The whole app at http://localhost:3000, with its own throwaway demo organizer |
| `npm run relayer-key` | Optional, once: gets a free testnet relayer key so passkey claims work on your copy too |
| `npm run check` | Lint, types, all tests, build, contract tests, clippy. Needs Rust stable |
| `stellar contract build --manifest-path contracts/purse/Cargo.toml` | Rebuilds the contract. Needs Stellar CLI 30 and the `wasm32v1-none` target |

## What it does

- **Two-oracle rate, enforced on-chain.** `pay_run` reads Reflector and RedStone in the same transaction as the payment. It refuses if Reflector is older than 15 minutes, RedStone is older than 6 hours, or they differ by more than 2%. A refusal pays nobody and is recorded.
- **A receipt anyone can check.** Both prices, their ages, the limits, the midpoint and each winner's XLM are stored in the contract, with a line showing that funded = paid + held + returned.
- **Check it yourself.** Every paid receipt links its transactions and has a "Check this receipt" panel, which recomputes the numbers in your browser and shows an altered copy failing.
- **Fix and pay later.** A blocked winner stays unpaid until the organizer fixes the address, then is paid in a new round at a fresh rate.
- **Muxed addresses keep their ID.** Paying an `M…` address sends its ID in the transfer, so a service can tell whose money it is.
- **Claims without a wallet.** The contract holds the prize for a one-time key. A passkey opens an account, claims the prize and can send it on, with fees sponsored. A signed claim names its destination, so it can't be redirected.

**What breaks without the Stellar pieces:** no Reflector or RedStone, no provable rate. No contract, and the receipt is a screenshot. No Smart Account Kit or OpenZeppelin relayer, and a winner without a wallet can't be paid.

## Verified artifacts

Contract [`CAP3W4US6GHLZHCJBU3FP4GJMTKDCGARX7DJWLVEDXCIGMFJEMPNCI43`](https://stellar.expert/explorer/testnet/contract/CAP3W4US6GHLZHCJBU3FP4GJMTKDCGARX7DJWLVEDXCIGMFJEMPNCI43) · wasm sha256 `b0ef3300cfcba2d2e5a629695973bf84e4f6778e337f2661c576be0dd1cfae78`, the same hash a clean clone builds with Stellar CLI 30.0.1

| Step | Transaction | What it shows |
| --- | --- | --- |
| Deploy | [`8982484c…f7bc`](https://stellar.expert/explorer/testnet/tx/8982484c46110e92054bd97ddb9ee85491bce64ad34c07a7c4f860cc0f00f7bc) | Limits set to 15 min / 6 h / 2% |
| Run 1: create | [`61e7b243…d3e2`](https://stellar.expert/explorer/testnet/tx/61e7b2433c1ca81eff3e74fc94b2f0c79b25a258ea53a87c0a2b4e33e2c2d3e2) | Four prizes, $120.00 |
| Run 1: pay round 1 | [`d1776389…2894`](https://stellar.expert/explorer/testnet/tx/d17763891380a2bc31afd2e3ff679d99caa4291b65c02c1233cb5381757a2894) | $100.00 to three winners; the muxed payment carries ID 1 |
| Run 1: fix address | [`3f72a903…d3bb`](https://stellar.expert/explorer/testnet/tx/3f72a903d1d0d130ad2f310be7765b206ecaec349b8880643dbb8fbcb9aed3bb) | The blocked exchange address is replaced |
| Run 1: pay round 2 | [`a11bf840…f2a7`](https://stellar.expert/explorer/testnet/tx/a11bf8409582e5d310360e78b0ab95ffc02f0f27dc23d6310936180fbe97f2a7) | The last $20.00, at its own rate check |
| Run 2: refused payment | [`7f318199…1189`](https://stellar.expert/explorer/testnet/tx/7f3181995e965c1b2219ab5555d4bc66c9d8cb6c3e1bf26b06fee8e169ba1189) | RedStone limit was set to 1 second ([`eb28b420…9f3c`](https://stellar.expert/explorer/testnet/tx/eb28b4203c7b06c731c9356630b7cbb5b60191e8284198e5f72101aad1829f3c)), so the contract refused; nothing moved; limits restored ([`2fe0c167…3d30`](https://stellar.expert/explorer/testnet/tx/2fe0c167d9d827cf232d561d2442ddcb826396c6592aa9c728f10e321da43d30)) |
| Run 4: passkey account | [`0a1ad7dd…ee7a`](https://stellar.expert/explorer/testnet/tx/0a1ad7dd990594ecac7ff7065f043585c345ae3ceeb6c108598de9b4aed8ee7a) | Smart account created for a winner with no wallet |
| Run 4: claim | [`252ef970…e645`](https://stellar.expert/explorer/testnet/tx/252ef970d71586e3638a5f90e0629a6f87580b7e4cc3edfa61f510915feae645) | The winner's prize moves to that account |
| Run 10: winner sends it on | [`7abb7f0a…9dd7`](https://stellar.expert/explorer/testnet/tx/7abb7f0af9c5573f1a6ea24b0d85369a452f8dd183607cd5ef2b998842949dd7) | A claimed prize leaves the passkey account for an ordinary wallet, fees sponsored |
| Run 18: 40 winners | [`11b87166…ee7c`](https://stellar.expert/explorer/testnet/tx/11b87166c73775b519cc066374d043ed9222feef739fa9b8290cf0dc42f2ee7c), [`ca65b3b4…dedf`](https://stellar.expert/explorer/testnet/tx/ca65b3b431f89e3af6d3ff2e909f30ebc074ec159c57d4899ab0a51cfa85dedf) | Two rounds of 20 pay all 40. One round of 40 is too big for the network and fails without moving anything ([`4d7aaab4…576a`](https://stellar.expert/explorer/testnet/tx/4d7aaab4a5241d84fa922ce1be32059251b885998e81519d2d702088b642576a)), so the app pays 20 at a time |

## Limits

- Testnet only, no outside audit, and testnet is reset a few times a year. The contract admin can change the oracle limits, which every receipt records; it can't move funds, swap oracles or change the code.
- The exchange block runs in the app and its server, not in the contract. It uses a dated StellarExpert list (2026-12-21), so it can miss addresses.
- Paying your own run with a wallet (`/new`) is built but has not been tested with a real wallet extension yet.
- Passkey claims were tested in a browser with a virtual authenticator, not yet on a phone.
- A claim link works like cash: whoever opens it first can claim, and the organizer has seen it. The shared demo runs are open to any visitor.

## Layout

`contracts/purse` Soroban contract · `packages/client` typed client · `apps/web` React app and its two server routes · `scripts` deploy, demo, refusal, smoke · `deployments/testnet.json` every ID and hash in one place · [`AGENTS.md`](AGENTS.md) for coding agents

MIT licensed. Exchange list: [StellarExpert Open Directory](https://stellar.expert/explorer/directory?tag[]=memo-required), MIT, © 2022 StellarExpert. The committed server bundles include other packages; their licences are in [`apps/web/THIRD_PARTY_LICENSES.txt`](apps/web/THIRD_PARTY_LICENSES.txt).
