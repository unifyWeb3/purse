<div align="center">

<img src="docs/images/purse.png" alt="Left: Purse's front page, with a real receipt read from the contract. Right: a judge's phone after scoring, with their own numbers beside the sealed ink that is all anybody else sees." width="860" />

# Purse

[![MIT](https://img.shields.io/badge/license-MIT-black)](LICENSE)
![tests](https://img.shields.io/badge/tests-815%20passing-1a6f38)
[![CI](https://github.com/unifyWeb3/purse/actions/workflows/ci.yml/badge.svg)](https://github.com/unifyWeb3/purse/actions/workflows/ci.yml)
![network](https://img.shields.io/badge/network-Stellar%20testnet-e8b93c)
[![live](https://img.shields.io/badge/live-purse--lime.vercel.app-10231d)](https://purse-lime.vercel.app)

### Prize money with **public proof.**

Purse is for people who run hackathons, grants and bounties, and for the judges and winners in them.
It makes three things about prize money provable:

**The money was there.** The sponsor locks it in public before the judging.<br>
**The scores chose the winners.** Judges score in secret. A contract adds the sealed sheets up without opening any, and pays the highest totals.<br>
**The rate was the market's.** The payment reads two price sources itself, and refuses a bad one.

Paid some other way? **[Paste any XLM payment](https://purse-lime.vercel.app/rate)**, on the main network too, and see which rate you got.

**[ Take a seat on the jury ↗ ](https://purse-lime.vercel.app/lock)** · **[ Live app ↗ ](https://purse-lime.vercel.app)** · **[ Watch the film, under two minutes ↗ ](https://youtu.be/iMS-y4u9LW8)** · **[ Check a rate ↗ ](https://purse-lime.vercel.app/rate)** · **[ Try to cheat it ↗ ](https://purse-lime.vercel.app/proof)** · **[ An outside organizer's receipt ↗ ](https://purse-lime.vercel.app/r/1570)** · **[ Verify it yourself ↗ ](#verify-it-yourself)**

</div>

---

- [For judges](#for-judges)
- [Why it exists](#why-it-exists)
- [What already exists](#what-already-exists)
- [How it works](#how-it-works)
- [Verify it yourself](#verify-it-yourself)
- [Tested by people](#tested-by-people)
- [Recorded transactions](#recorded-transactions)
- [Limits](#limits)
- [How to run](#how-to-run)
- [Repository layout](#repository-layout)
- [License](#license)

## For judges

**Be the judge, in one minute.** No wallet, no login, no real money. Open [Lock prizes](https://purse-lime.vercel.app/lock) and press **Take your seat**.
$100.00 is locked on testnet with you as the third judge. Score three projects, seal your scores with a real passkey, and see what is left of
them on the chain. Then press **Count and pay**. In a terminal: `npm run jury-demo`. A finished one: [lock 306](https://purse-lime.vercel.app/lock/306).

**Then the payout, in two.**

1. Open [the demo](https://purse-lime.vercel.app/demo): four winners, $120.00, saved on testnet while you read.
2. **Check.** One winner gave an exchange deposit address, so they are blocked before any money moves.
3. **Pay.** One transaction reads both prices, converts at the midpoint and pays.
4. **Claim as Lagos student.** Now you are the winner: a passkey opens an account and the prize arrives.
5. Open [the proof page](https://purse-lime.vercel.app/proof) and press **Try all seven**. Each cheat runs beside its honest version, and says whether it
   is a live simulation, a recorded transaction or a check in your browser.
6. Open [Check a rate](https://purse-lime.vercel.app/rate) and press an example: a $30 prize we sent at an old rate on purpose, or a real
   transfer on the main network. Or paste a payment of your own.

| Criterion | Where to look |
| --- | --- |
| Working product | The two minutes above, or `npm run demo` for the same in a terminal. [Run 1570](https://purse-lime.vercel.app/r/1570) was paid by someone outside the project |
| Innovation | [`ballot.rs`](contracts/clasp/src/ballot.rs): sealed score sheets that a contract adds up without opening any, with no key holder and no trusted setup. The same contract pays the highest totals ([lock 306](https://purse-lime.vercel.app/lock/306)). `evaluate_rate` and `pay_run` in [`lib.rs`](contracts/purse/src/lib.rs): the rate is read, enforced and recorded inside the payment, and so is a refusal ([run 1002](https://purse-lime.vercel.app/r/1002)) |
| Market fit | Stellar's own [Public Goods Award](#why-it-exists) already votes in secret on Stellar, and names what is left to trust. [Five programmes](#why-it-exists) price prizes in dollars. [Who has tried Purse](#tested-by-people). [`/rate`](https://purse-lime.vercel.app/rate) is useful today, with real money, to anyone paid in XLM |
| Code quality | `npm run check`. [`authorization.ts`](packages/client/src/authorization.ts): what a wallet may sign. [`settle.ts`](apps/web/src/lib/settle.ts): what happens when the network doesn't answer. `test_money_adds_up_after_any_sequence_of_actions` and, for the lock, `the_rules_hold_after_any_order_of_actions`: every stroop counted after random actions |

## Why it exists

Winners ask the same questions everywhere. Is the money really there? Were these the winners the judges chose? Was the amount
right? People wait [months for prizes](https://www.kaggle.com/discussions/accomplishments/756494), and platforms say they
[never hold the money](https://help.devpost.com/article/307-how-hackathons-on-devpost-work), so they can't pay when an organizer doesn't.

**Judges have a problem too.** They often know the teams, and each other. Publish their scores and they stop being honest; keep them private and
nobody can check the result. Stellar's [Public Goods Award](https://scf-public-goods-maintenance.github.io/public-goods-award/) met this with secret votes on Stellar, through
[Tansu](https://tansu.dev/blog/public-goods-award-q2): 17 projects and more than $400,000 in the second quarter of 2026. Its report says what is left to trust: "The holder
of the voting key can read each ballot and stays trusted for the result." In Purse nobody holds such a key: reading one judge's
scores would take all the other judges who scored, together.

And when a prize is "$400, paid in XLM", someone picks a rate off a website, converts by hand, and hopes no winner pasted
an exchange address that needs a memo. The payment doesn't say which rate was used.

| Programme | Its own rules, read on 28 December 2026 |
| --- | --- |
| [Stellar Hacks: Full Orbit](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/rules) | Prizes "valued in U.S. dollars and paid in XLM", at "a publicly available market rate" |
| [Stellar Community Fund](https://stellar.gitbook.io/scf-handbook/additional-support/faq) | Awards of up to $150,000, "valued in USD, the actual pay-out currency is XLM" |
| [Stellar Instawards](https://stellar.gitbook.io/scf-handbook/scf-awards/instawards/official-rules) | Usually "$1,000 – $5,000 USD, paid in XLM" |
| [Stellar's bug bounty](https://stellar.org/grants-and-funding/bug-bounty) | "the number of XLM equal to the USD value of any award", at that day's price |
| [NEAR Hackathon](https://nearhackathon.com/HACKATHON.md) | $250,000, "fixed in USD and paid in NEAR": the same job on another chain |

None of them uses Purse. The three Stellar programmes below the first name one price index, so they would have to
accept these two oracles first. This event's rules leave the choice of rate open.

## What already exists

Prize escrow, multisig, paying many people, claim links, receipts and price guards are not new. This is what we found, from each project's own
pages, read on 28 and 29 December 2026:

| Tool | What it does | What Purse does instead |
| --- | --- | --- |
| [Tansu](https://github.com/Consulting-Manao/tansu) | Governance on Stellar with secret votes, used by the Public Goods Award. It takes any number of weighted voters, and absent ones don't matter | Tansu's key holder [can decrypt every vote](https://github.com/Consulting-Manao/tansu/blob/main/website/docs/developers/governance.mdx). Here there is no key holder: it would take all the other judges who scored, together. Each sheet proves that it is well formed, and the contract that counts also pays. The price: it suits a jury of 3 to 9, not a community |
| [clr.fund](https://github.com/clrfund/monorepo), with [MACI](https://maci.pse.dev/docs/introduction) | Public funding on Ethereum, paid from a secret vote | "No one except a trusted coordinator should be able to decrypt a vote." There is no coordinator here |
| [Boundless](https://github.com/boundlessfi/boundless-pool) | Runs whole hackathons, bounties and grants on Stellar. The prize pool is locked in USDC when an event is published, judges score, and [the organizer selects the winners](https://docs.boundlessfi.xyz/organizers/host-a-hackathon.md) | The closest to our lock, and it does far more around an event. Its contract [leaves judging to the platform and reads no prices](https://github.com/boundlessfi/boundless-pool/blob/testnet/docs/SPEC.md). Ours doesn't open for the organizer: it pays what the judges' sealed scores add up to, or a list they signed, at a rate it reads itself |
| [Guard Orbit](https://github.com/willdinata/guard-orbit) | An agent wallet in this same event. Its vault blocks a USDC payment when Reflector and RedStone are old or 2% apart, and logs every attempt in a file | The same kind of guard, used to work out the amounts: dollars become XLM at the midpoint, for up to 20 winners at once. The refusal and the rate are stored on-chain |
| [Trustless Work](https://github.com/Trustless-Work/trustlesswork-smart-contract-stellar) | Escrow on Stellar: money is held until a client approves a milestone | Judges need no wallet, only a fingerprint. They sign the exact winners and amounts, any stranger can trigger the payment, and the dollars become XLM at a rate the contract reads |
| [PayLine](https://github.com/Ritapossible/PayLine) | Also in this event. Turns USDC into naira for a bank account (its bank side is a sandbox), with a rate guard and an on-chain receipt that shows its rate next to the Central Bank of Nigeria's | Prizes in XLM, for a list of winners. The rate is read from two sources Purse doesn't run, and `/rate` checks payments made without Purse |
| [Stellar Disbursement Platform](https://github.com/stellar/stellar-disbursement-platform-backend) | Bulk payments for organizations that run its server and database, also to [passkey wallets through a link](https://developers.stellar.org/docs/platforms/stellar-disbursement-platform/admin-guide/embedded-wallets) | Nothing to host: the organizer's own wallet pays. Prizes are set in dollars, and the rate is part of the payment |

<details>
<summary>Five more</summary>

| Tool | What it does | What Purse does instead |
| --- | --- | --- |
| [Kleym](https://github.com/artisam-kleym/kleym) | USDC prizes through claim links, claimed with a wallet | Pays XLM at a proven dollar rate, and a winner needs no wallet |
| [ClaimDrop](https://github.com/Goutbtc/claimdrop) | Also in this event. A CSV becomes claim links into new accounts | The amount is set in dollars and enforced on-chain, with one public receipt for the run |
| [Pennyfirst](https://github.com/Ryugi62/pennyfirst) | Sends a small test first and the rest once it arrived | Checks addresses before paying. It doesn't send tests; Pennyfirst is better for that |
| [Podium](https://github.com/Investorquab/Podium) | Two of three signers approve, winners are paid to a bank, and the receipt shows a market rate beside the provider's | Judges sign with a fingerprint, and the contract that pays checks their signatures, reads the rate and refuses. Purse has no bank payouts |
| [Juicebox](https://github.com/Bananapus/nana-core-v6) | Project payouts on EVM chains, priced through a feed that refuses a stale price | Two feeds instead of one, on Stellar, for a list of winners, with a receipt per payment |

</details>

The [Stellar ecosystem list](https://github.com/lumenloop/stellar-ecosystem-db) also names GrantFox and Stallion, which pay bounties from escrow once work is approved.

**The sealing isn't our invention.** The method is from [2010](https://doi.org/10.1049/iet-ifs.2008.0127), and an [Ethereum contract](https://eprint.iacr.org/2017/110) used it in 2017 for yes-or-no votes. Stellar's contracts can do
this arithmetic since January 2026.

**What is new is what it decides.** We found nobody, on Stellar or elsewhere, who pays a competition from sealed scores, without opening them. The money is locked before the judging, the
sealed scores choose the winners, and the payment sets its own rate from two sources and says no when they are old or disagree. If you know of one, please tell us. And which rate was used can
be asked about any XLM payment on Stellar: explorers show what was sent; we found none that says at which rate a promise was paid.

## How it works

**The judging, with [`contracts/clasp`](contracts/clasp/src/lib.rs).** It is optional: a list can also be paid straight from a wallet.

```
  sponsor                 Clasp contract                                  judges
  ───────                 ──────────────                                  ──────
  lock $ in XLM     ──►   refuse if it is worth less than the promise
  name the entries,       fix all of it, and keep the money
  prizes and judges                                              ◄──      score 0 to 10, seal it on their own device,
                          is every score one of 0 to 10?                  sign the sealed sheet with a passkey
                            can't be seen, but is proven         
  anyone            ──►   add the sealed sheets: the masks cancel,
                          each entry's total is left
                            pay the highest totals, as a Purse run  ──►   winners, and the receipt below
                            the rest goes back to the sponsor
  the judging fails       the money goes back to the sponsor
```

- **How a sum can be public when the numbers aren't.** Each judge's device hides every score under a mask it shares with the other judges. One sheet
  alone means nothing. Added up, the masks cancel. It would take all the others who scored, together, to work out what one of them gave. The sponsor names the
  judges, and one who made up all those others would be exactly that. So before sealing, a judge can check another judge's mark. One real judge who scores too is enough.
- **A sealed score can't be 11.** It comes with a proof that it is one of 0 to 10, which the contract checks without learning which. Try the best forgery we know on
  [the proof page](https://purse-lime.vercel.app/proof).
- **A judge who stays away doesn't stop it, if enough others scored.** After the deadline their devices take the missing judge out of the sum, and the count goes on.
  Each of them has to open the page once for that. One who won't can hold the payment up until the money goes back after a week. We had a rule that left such a
  judge out, and removed it: it could have [opened their scores](SECURITY.md#what-we-removed).
- **Nobody decides whether to pay.** Anyone can start the count, and there is nothing to choose. It waits only while a price can't be trusted, or
  while XLM has fallen so far that the lock holds too little, and then anyone can add some. The sponsor waits a week longer before taking
  unpaid money back, so they can't win a race. The contract has no admin and can't be changed.
- **Or the judges sign a list.** When they decide elsewhere, enough of them sign the exact winners and amounts. An agreement stands until as many agree on another list.

How the sealing works, and what nobody has checked yet, is in [SECURITY.md](SECURITY.md#the-sealed-scores).

**The payment, with [`contracts/purse`](contracts/purse/src/lib.rs).**

```
  organizer               Purse contract (Soroban)                        winner
  ─────────               ────────────────────────                        ──────
  list, in dollars  ──►   save the run: names, dollars, destinations
  sign once         ──►   pay, in one transaction:
                            read Reflector and RedStone
                            too old, or over 2% apart?  ──►  refuse, record why, move nothing
                            XLM = dollars ÷ midpoint
                            G… or M… address            ─────────────►    paid at once
                            claim link                  ──►  held   ──►   passkey or own wallet
                          store prices, ages, limits, amounts       ──►   public receipt
```

- **Nobody types in the rate.** The organizer chooses when to pay; the contract reads the price at that moment. Reflector
  may be 15 minutes old, RedStone 6 hours, and they may differ by 2%. Outside that nobody is paid, and the refusal is recorded.
- **The receipt can be recomputed.** Prices, ages, limits, midpoint and every amount are stored in the contract. "Check
  this receipt" redoes the arithmetic in your browser, and shows an altered copy failing.
- **Nothing is signed that you didn't see.** The client checks each transaction just before the wallet opens: one call
  to Purse, at most one transfer, nothing over 1% above the amount on screen.
- **A claim on its way can't be redirected.** The link's one-time key signs the run, the prize and the wallet together. The link
  itself works like cash, so keep it private.
- **Money goes both ways.** On [Receive](https://purse-lime.vercel.app/receive) a winner can open a claim link, watch prizes arrive, or
  send the organizer a request link that fills in the list. A sponsor can fund a run from a QR code.
- **An outside price on every receipt.** The page also shows what XLM traded for in the same minutes on Stellar's main network, a
  price the contract never reads. Every payment recorded here is within 0.53% of it (`npm run market-check`).
- **An agent can press Pay, and decide nothing.** `https://purse-lime.vercel.app/api/mcp` offers seven MCP tools. Six only read. The seventh,
  `pay_lock`, starts a count or pays a signed list. It needs no spending limit, because the judges have already decided who gets what. ([details](https://purse-lime.vercel.app/llms.txt))

**Built on Stellar:** two Soroban contracts, the BN254 curve of Protocol 25 for the sealed scores, passkey signatures checked on-chain, Reflector and RedStone, the XLM asset contract with muxed addresses,
passkey accounts through Smart Account Kit, fees sponsored by OpenZeppelin's relayer (when it is down or slow, our own server sends the same call), and SEP-7 pay links. Without the
oracles there is no provable rate; without the passkey accounts, a winner without a wallet can't be paid.

## Verify it yourself

No clone and no wallet:

```bash
# Recompute the receipt of an outside organizer's run from what the contract stored
curl -s https://purse-lime.vercel.app/api/mcp -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"verify_receipt","arguments":{"run":1570}}}' \
  | jq -r '.result.content[0].text' | head -1

# The code on the network is the code in this repository (needs Stellar CLI)
stellar contract fetch --network testnet --id CD2ZDSQBMWYHIEFWEOZEMHX4MNHLJE3QTMRCBXQE5Q3PWKPGK72OZ73W --out-file purse.wasm && sha256sum purse.wasm
# 3252a2bffae3f355af9f80eb6b2ea75c8998048fdb18d18144e91f7e2989177c
```

With a clone, `npm run smoke` checks the code hash, the limits, the receipt arithmetic, the refusal and every transaction
below, and `stellar contract build --manifest-path contracts/purse/Cargo.toml` builds the same hash.

## Tested by people

All with test money. These are invited testers, not customers.

- **An outside organizer, 28 December 2026.** Someone outside the project, who wants to stay anonymous, paid
  [run 1570](https://purse-lime.vercel.app/r/1570): $600.00 to three winners ([saved](https://stellar.expert/explorer/testnet/tx/8453fd36accd9babb1f65815670ac46061ef3c2e8ef4462f03f36621a0e4ea17), [paid](https://stellar.expert/explorer/testnet/tx/31c12b169258276328ad1eecfcf35dc10eb1d02e6ee890ae2483cd62c459c8ff)). We explained how it works
  beforehand; they listed, saved and paid from their own Varial wallet in about five minutes.
- **Three outside winners, twice.** In run 1570 three people opened their own links on their own devices and claimed into
  their own Varial wallets within three minutes ([1](https://stellar.expert/explorer/testnet/tx/183366b7f57f3ed5b47fa3cd0a94c5a0471de8cc19513193951c0dbf137b77fa), [2](https://stellar.expert/explorer/testnet/tx/ed9736ddb8b75b2207549b8fac3e3338a994389614915d972d063c5d7be6e08a), [3](https://stellar.expert/explorer/testnet/tx/d55969b27094f93989865ce8acad95714ba051dd3fa6deb7c12b6a757a39b953)). Those wallets had already received the prizes of
  [run 41](https://purse-lime.vercel.app/r/41) on 26 December, which three invited people claimed with passkeys on their phones ([1](https://stellar.expert/explorer/testnet/tx/f4b0d3d1e32802c7b84bf56d295c497d7f0d3cdc7796ac26a0ccaea03d33f516), [2](https://stellar.expert/explorer/testnet/tx/919fc315089e56369898a5be4685b6c4ad490c9779a90395ade24751ed2db1b7), [3](https://stellar.expert/explorer/testnet/tx/79fa04c81bf71b2f1c2e8efcbddf13a1a034ccc757a5fee816c0122ca75f40d7))
  and sent on ([1](https://stellar.expert/explorer/testnet/tx/6d8ff7045f92a5fc876fb4ac92e593b71b7c37733f020bf9acfbea219557f234), [2](https://stellar.expert/explorer/testnet/tx/95b01104e6e57414aab6bcf6b08c60eb0069cbef447f16d1aea5be60f819c91c), [3](https://stellar.expert/explorer/testnet/tx/57b93c5303622c4168be926b7587fda90b56346e464ee3b3c73b362a27c1d25a)).
- **The author** paid runs [40](https://purse-lime.vercel.app/r/40), 41 and [1212](https://purse-lime.vercel.app/r/1212) ([saved](https://stellar.expert/explorer/testnet/tx/e64f23a33cae201171f93ec07f084fe0076131364c232fce1ed36bfa25c477d8), [paid](https://stellar.expert/explorer/testnet/tx/4f93ba2a01260e1b489c7b65cd82a5fb48f457d0499104350aa58802d235adf3)) from their own Varial wallet.

The chain shows the wallets, the amounts and the times. Who was behind them is our word.

## Recorded transactions

The paying contract is [`CD2ZDSQBMWYHIEFWEOZEMHX4MNHLJE3QTMRCBXQE5Q3PWKPGK72OZ73W`](https://stellar.expert/explorer/testnet/contract/CD2ZDSQBMWYHIEFWEOZEMHX4MNHLJE3QTMRCBXQE5Q3PWKPGK72OZ73W), and the lock is [`CBYRW24XOEFBSE2522OWEJZ25K6SGK5AB5G6LEXM6DIDEJRLWA7V35GU`](https://stellar.expert/explorer/testnet/contract/CBYRW24XOEFBSE2522OWEJZ25K6SGK5AB5G6LEXM6DIDEJRLWA7V35GU), both on Stellar testnet. All of them are also on [the proof page](https://purse-lime.vercel.app/proof) and in
[`deployments/testnet.json`](deployments/testnet.json).

| What | Transaction | What it shows |
| --- | --- | --- |
| Deploy | [`26cfe9ca…`](https://stellar.expert/explorer/testnet/tx/26cfe9ca57196c3bd38acc0e2860b7e937fd1f8ca47d904faf8527a31196ec3c) | Limits of 15 minutes, 6 hours and 2% |
| [Lock 306](https://purse-lime.vercel.app/lock/306), judged in secret | [`de4fa439…`](https://stellar.expert/explorer/testnet/tx/de4fa439c89096244ce8b847efbb4e7f09ca855a5e171b8c1224af06ee000da6) [`ed5cb9e0…`](https://stellar.expert/explorer/testnet/tx/ed5cb9e0aacdae56db3a5caea1ccec000bad350af9ee6523ce470aa94f8d5006) [`19094571…`](https://stellar.expert/explorer/testnet/tx/19094571e3cf4ccf1471373f4af4e3cd283559174b3cd7ff90abaf70850bda54) [`1e67f0ee…`](https://stellar.expert/explorer/testnet/tx/1e67f0eed7202a5a4a14829f36d7355c71985512c2f5b8e98a3ce6a7a6792484) | Prize money locked, then three sealed sheets. What a judge gave is in none of them |
| | [`40ce3d98…`](https://stellar.expert/explorer/testnet/tx/40ce3d98c1962672caff903fa18886debe07fdd953f4f8e23fc8563d39e24a37) [`1b5a0969…`](https://stellar.expert/explorer/testnet/tx/1b5a0969119497608f539a2e88a27632e2f21432ad750f2919d2e43c03ecb60d) | The contract adds them up and pays the highest totals as [run 1812](https://purse-lime.vercel.app/r/1812); the rest goes back to the sponsor |
| [Lock 301](https://purse-lime.vercel.app/lock/301), a judge stays away | [`4dccf109…`](https://stellar.expert/explorer/testnet/tx/4dccf1097392e05dc691b08c1e2da3f3505776b1947ea7387b43bbebf264471e) [`35bfc9f5…`](https://stellar.expert/explorer/testnet/tx/35bfc9f59e933a663b7760b4a67c0b85c8efbeaadf49c4dfb376e057d83cd050) [`e33e6ea9…`](https://stellar.expert/explorer/testnet/tx/e33e6ea9fa27dc14f5349be7b0c8af3eb55baefca2e6902948b321f095ddf053) | The two others take the third out of their sheets, and the count goes on |
| [Lock 305](https://purse-lime.vercel.app/lock/305), a signed list | [`a45690be…`](https://stellar.expert/explorer/testnet/tx/a45690bec3c711984deb5c9c0a76036485aac0399be6311de1b42d92f5acc723) [`1cf46066…`](https://stellar.expert/explorer/testnet/tx/1cf4606669d86eaf26b24dcd2bd6d38338b9f3f1e5f95c08654f052bf22f7c9b) [`ce96d22d…`](https://stellar.expert/explorer/testnet/tx/ce96d22dd5fa69ef0fa0378bf8aa3bd95dbe146fa8a480b941546f8c7d31916d) | Two of three judges sign the same winners, and it pays them as [run 1811](https://purse-lime.vercel.app/r/1811) |
| Run 1001 | [`43c706bb…`](https://stellar.expert/explorer/testnet/tx/43c706bbac4535f4e56bd69dbb58219bd3297f37217f42e98040d22eb304972d) [`eced572a…`](https://stellar.expert/explorer/testnet/tx/eced572a081553b6103aca314d5f3cc6a83bb5e362cf4da2868bf2aa3b6d8a4a) | Saved, then $70.00 paid to two winners and $30.00 held for a third; the muxed payment carries its ID |
| | [`9ecabb98…`](https://stellar.expert/explorer/testnet/tx/9ecabb985200a35566edc920438b07c665b5415f44c0ccedd5c0b5340cdc1363) [`49ca889e…`](https://stellar.expert/explorer/testnet/tx/49ca889ea7cca587e51e0eed29c14f799b789757d870af11dea14199a00a4e89) | The blocked address is fixed, then paid in a second payment that reads both prices again |
| Run 1002, refused | [`eb217553…`](https://stellar.expert/explorer/testnet/tx/eb217553e63a244264491ad5887e7b9919d1e6569ac1fb6594cf59d58062c246) [`844cbc7a…`](https://stellar.expert/explorer/testnet/tx/844cbc7af541b9416eee0b304a4ee16d5c9eb2a7d55300726b9e228ee0a2d37c) [`b7909bbc…`](https://stellar.expert/explorer/testnet/tx/b7909bbc0d691c4985728ca1aac82e43981573d7057c362dcbe047e959577410) | A drill: RedStone's limit was cut to one second, the contract refused, the limit was put back |
| Run 1006, passkey | [`64b3b91a…`](https://stellar.expert/explorer/testnet/tx/64b3b91a9b7b035d8af82755f4a3d17386dc8aa8e84329503ba29dfea072da13) [`a614c4c4…`](https://stellar.expert/explorer/testnet/tx/a614c4c45e8978a7fe6e2db23f2ee59ecb1fad766f6ce2530587c3ce1eba72b8) | An account for a winner with no wallet, then their claim |
| Run 1007, sent on | [`1221240a…`](https://stellar.expert/explorer/testnet/tx/1221240aa6b35bdebe13ecdcdbb922fee4bf259c3dae5c54e6d39409ec940955) | The prize leaves the passkey account, with no fee |
| Run 1476, own wallet | [`cda9e73a…`](https://stellar.expert/explorer/testnet/tx/cda9e73aeaf998c91deb7484d8867c2faf0b75dc807bd11e99b677d6e6dc3388) | A claim into a wallet the winner already had |
| Run 1477, reply | [`b9006a6e…`](https://stellar.expert/explorer/testnet/tx/b9006a6e14d3835d332cf6e6f8fa058bb59ab761f2286d9be6c295b63a956dcc) [`54535b2b…`](https://stellar.expert/explorer/testnet/tx/54535b2b2be996377629d87c9037ab22006f89f8d358266d13011bfee7fd7d44) | A winner signed an address with their claim link; the organizer approved and paid it |
| Run 1449, exhibit | [`4ecf88d3…`](https://stellar.expert/explorer/testnet/tx/4ecf88d3553b7854c7ddd795d606d84c4764cbfafe41391baefa2585a2f0174b) [`6c0a11a6…`](https://stellar.expert/explorer/testnet/tx/6c0a11a67e96259ee0328a2dec63a30b3f03025cc22b0621e26e7396c8089409) | Two of the five cheats run against it. We threw its keys away |
| Run 1005, 40 winners | [`12026fc1…`](https://stellar.expert/explorer/testnet/tx/12026fc13a02eaf9dfdfc42a3d8727fc07e61824672ff26940f0ee94758f0e61) [`a2f51fa3…`](https://stellar.expert/explorer/testnet/tx/a2f51fa3ee2f9d8d0c8abc2edb4b0074426a782a719cb9d36f0f62a02e7fd8a5) | Two payments of 20. All 40 at once is too big for the network (tried with run 18, on the first contract: [`4d7aaab4…`](https://stellar.expert/explorer/testnet/tx/4d7aaab4a5241d84fa922ce1be32059251b885998e81519d2d702088b642576a)) |

Apart from the tests by people, these are our own runs. Runs below 1001 are on the [first contract](https://stellar.expert/explorer/testnet/contract/CAP3W4US6GHLZHCJBU3FP4GJMTKDCGARX7DJWLVEDXCIGMFJEMPNCI43), replaced on
26 December because it kept runs for only 7 days; their links and claims still work.

## Limits

Who can do what, and what happens when a price source or this site fails, is in [SECURITY.md](SECURITY.md).

- **The sealing has had no outside audit.** We wrote it from published methods, and tried to break it ourselves and with other models.
- **It can't prove that the judging was wise,** that the judges didn't talk to each other, or that they are real people. The sponsor names the judges and the
  entries, and all entries must be known when the money is locked.
- **Totals say something.** Whoever scores last can work out what the others gave together. If only two sheets count, those two judges know each
  other's scores. A total of 0 or full marks shows everyone's.
- **In the demo two of the three judges are ours,** so there we could work out the visitor's scores.
- **A judge scores from the browser their code was made in.** Lose it before scoring, and the others can go on without them, if enough scored and each of them
  finishes. It is needed until the winners are paid.
- **A lock pays G and M addresses, not claim links,** and the whole promise or nothing. It starts with 20% more XLM than it needs (10% in the demo). If XLM falls
  further than that and nobody adds any, the sponsor gets the money back a week after the deadline.
- **Testnet only, with no outside audit,** so it can't pay a real prize yet. Our admin key can change the oracle limits,
  which every receipt records. It can't move funds or change the code, but limits set badly would hold payments up.
- **Only this site blocks exchange addresses,** and only the 107 on a list dated 2026-12-21. This event accepts an exchange address
  with its memo; Purse can't attach one, so that winner needs another address or a claim link.
- **A dishonest organizer can trap a claim prize.** By calling the contract without this site they can fill a run until a claim no
  longer fits in it, and take the prize back after its deadline. The claim page measures the run and warns. The fix, a size limit,
  needs a new contract.
- **No price, no payment.** RedStone only promises an update every 12 to 24 hours in quiet markets, and Purse refuses after 6. In the
  week to 28 December its XLM price was never older than 5.3 hours (`npm run oracle-age`).
- **`/rate` compares, it doesn't judge.** It takes the average of XLM trades for USDC on Stellar's own exchange around that minute. A programme
  may name another day or another index. Main network payments older than about a year can't be looked up.
- **A claim link works like cash:** whoever opens it first can claim, and the organizer has seen it.
- **Each passkey claim opens a new account,** and it opens only at this web address. Purse doesn't pay to contract (C…) addresses.
- **A prize can't be paid twice; a person can.** The contract stops a second payment of the same prize, not a second prize for
  the same address. The app warns about those.
- **Tested with two real wallets.** People used Varial. We tested Albedo ourselves ([run 1657](https://purse-lime.vercel.app/r/1657)). Hana and Rabet are offered but untested. Request and reply links have
  only been used by us.

<details>
<summary>Smaller ones</summary>

- A passkey claim is two transactions and usually takes 20 to 40 seconds. The slowest we saw took 76.
- No claim has been made more than a day after its payment on testnet. Contract tests cover 90 days.
- If four other people save a run while your wallet is open, yours fails and has to be repeated, for a small fee.
- Anyone can pay, fix or claim the shared demo runs.
- Fixed since commit `52a1ef4`: a claim link replaced in a second tab could be paid while the first tab held the old one.
- On 29 December 2026 `npm audit` listed 26 warnings, all from wallet types Purse doesn't use. None of those packages is in the site or the server
  (`apps/web/licenses.mjs` lists what is).
- Not built: accounts, balances, cashing out to a bank, repeat payouts.

</details>

## How to run

Needs Node 22.12 or later. No keys, no `.env`, no wallet.

```bash
git clone https://github.com/unifyWeb3/purse.git && cd purse
npm ci
npm run jury-demo   # one command: locks prize money, seals three judges' scores, counts and pays, on testnet
npm run demo        # pays a list of winners in dollars, also a real testnet run
```

| Command | What it does |
| --- | --- |
| `npm run build && npm start` | The whole app at http://localhost:3000, with its own test organizer |
| `npm run relayer-key` | Once, optional: a free key, so your copy uses the relayer first, as the live site does |
| `npm run jury-demo` | Locks prize money, seals three judges' scores, counts and pays, on testnet. `-- --away` leaves a judge out. No key needed |
| `npm run lock-demo` | The same with judges who sign a list, and a swapped winner that is refused |
| `npm run smoke` | Read-only checks of the live contract and every transaction above |
| `npm run oracle-age` | How old RedStone's price got in the last week, against the contract's limit |
| `npm run market-check` | Every recorded payment's rate, next to what XLM traded for in the same minutes |
| `npm run mcp` | The seven tools for an MCP client on your computer |
| `npm run check` | Lint, types, all tests, build, contract tests, clippy. Needs Rust stable |

To pay your own list, open [Pay winners](https://purse-lime.vercel.app/new). A spreadsheet needs three columns with a heading line,
`label,usd,address`; leave the address empty for a claim link. Every row is previewed, and none is skipped silently.

## Repository layout

| Path | What is in it |
| --- | --- |
| `contracts/purse` | The contract that pays, and its tests |
| `contracts/clasp` | The contract that keeps the money locked until the judges have decided, adds up their sealed scores, and its tests |
| `packages/client` | The typed client, and the check on what a wallet may sign |
| `apps/web` | The React app and its four server routes |
| `scripts` | Demo, smoke checks, deploy, recording, MCP over stdio |
| `deployments/testnet.json` | Every ID and transaction, in one place |
| `docs` | [How the screens work](docs/design.md), [how receipts last](docs/receipts.md) |
| [`AGENTS.md`](AGENTS.md) | The rules of the code, for people and coding agents |

## License

MIT, see [`LICENSE`](LICENSE). The exchange list is [StellarExpert's Open Directory](https://stellar.expert/explorer/directory?tag[]=memo-required), MIT, © 2022 StellarExpert.
Licences of included packages: [server](apps/web/THIRD_PARTY_LICENSES.txt), [site](https://purse-lime.vercel.app/licenses.txt).
