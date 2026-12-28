# Purse

**Prize money with public proof.** Pay dollar-priced prizes in XLM, and publish a receipt that proves the rate.

![Left: the front page, with a real receipt read from the contract. Right: what a winner sees on a phone when they open their claim link.](docs/images/purse.png)

A hackathon promises "$400, paid in XLM". Someone then picks a rate off a website, converts by hand, and hopes no winner pasted an exchange address that needs a memo. This event's own rules (section 6) describe that job: prizes are "valued in U.S. dollars and paid in XLM" at "a publicly available market rate … on the day the prize is sent". Nothing records which rate was used.

**Who it is for:** people who run hackathons, grants and bounties, and the winners they pay, including winners with no wallet. It starts with events that already pay in XLM, like this one.

**Live app:** https://purse-lime.vercel.app (Stellar testnet, no login, no wallet needed)

## Try it in 2 minutes

1. Open the [live app](https://purse-lime.vercel.app) and press **Try the demo**. Four winners, $120.00. It opens at once and saves itself on testnet while you read, usually in 5 to 10 seconds.
2. **Address check.** One winner gave an exchange deposit address, so they are blocked. Two others are ready, and one has no wallet and gets a claim link.
3. **Pay.** The contract reads two price oracles, converts at the midpoint and pays, all in one transaction.
4. **Claim as Lagos student.** Now you are the winner. Create an account with a passkey, with fees sponsored, or use a wallet you already have. It takes about half a minute.
5. **Try to cheat it.** On [the proof page](https://purse-lime.vercel.app/proof), press **Try all five**: an old price, an edited receipt, paying twice, redirecting a claim, an exchange address. Each runs beside its honest version, and the page says whether the contract or only this site stops it.

No clicking: read [a run paid in two rounds](https://purse-lime.vercel.app/r/1001) and [a payment the contract refused](https://purse-lime.vercel.app/r/1002).

## Where to check each criterion

| Criterion | Look at |
| --- | --- |
| Working product | The two minutes above, on testnet. `npm run demo` does the same without a browser. Every transaction we rely on is listed on [/proof](https://purse-lime.vercel.app/proof) and in [Verified artifacts](#verified-artifacts) |
| Innovation | The rate is read, enforced and recorded inside the payment, and a refusal is recorded too: `evaluate_rate` and `pay_run` in [`contracts/purse/src/lib.rs`](contracts/purse/src/lib.rs). Then press **Try an altered copy** on [a receipt](https://purse-lime.vercel.app/r/1001) |
| Market fit | [Who does this job today](#who-does-this-job-today): five programmes' own rules. [Tested by people](#tested-by-people) says exactly who has used it, and who hasn't |
| Code quality | `npm run check`: lint, types, app, client and contract tests, clippy. One contract test takes random actions and counts every stroop after each: `test_money_adds_up_after_any_sequence_of_actions`. What a wallet may sign: [`authorization.ts`](packages/client/src/authorization.ts). When a payment is unconfirmed: [`settle.ts`](apps/web/src/lib/settle.ts) |

## Who does this job today

| Programme | What its own rules say (read on 28 December 2026) |
| --- | --- |
| [Stellar Hacks: Full Orbit](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/rules) | Prizes "valued in U.S. dollars and paid in XLM", at "a publicly available market rate" |
| [Stellar Community Fund](https://stellar.gitbook.io/scf-handbook/additional-support/faq) | Build awards of up to $150,000 in four payments: "valued in USD, the actual pay-out currency is XLM" |
| [Stellar Instawards](https://stellar.gitbook.io/scf-handbook/scf-awards/instawards/official-rules) | Usually "$1,000 – $5,000 USD, paid in XLM" |
| [Stellar's bug bounty](https://stellar.org/grants-and-funding/bug-bounty) | Section 1.6: "the number of XLM equal to the USD value of any award", at that day's price |
| [NEAR Hackathon](https://nearhackathon.com/HACKATHON.md) | $250,000: "Amounts are fixed in USD and paid in NEAR". The same job on another chain; Purse pays only XLM |

None of them uses Purse. The three Stellar Development Foundation programmes name one price index (CF Benchmarks), so they would first have to accept a rate from Reflector and RedStone. An organizer who can choose the rate, as this event's rules allow, can use Purse as it is.

## Money goes both ways

**If you were promised a prize,** open [Receive](https://purse-lime.vercel.app/receive).

- **You have a claim link:** paste it. Claim with a passkey, or into your own wallet, which pays a small network fee that is shown first.
- **You have a wallet:** send the organizer a request link. It fills in their list with your name, the dollars and your address. The page shows the prize when it lands.
- **You changed your mind before being paid:** open your claim link and name an address. You get a reply link, signed with the claim link's key, that the organizer opens and approves. It can't be altered or used for another prize, and it never contains the claim link.

## Pay your own list

1. Open [Pay winners](https://purse-lime.vercel.app/new) and paste your winners from a spreadsheet, or choose a CSV file, with exactly three columns and a heading line: `label,usd,address`. Rename a Prize or Amount column to `usd`, with the amounts in US dollars. A missing heading, a title or any other column stops the import and says what to change. Leave the address empty for a winner without a wallet.
2. Check the preview: every winner, amount and destination as Purse read them. Then add them and fix the rows it marks. A typo in an address, `12,50` instead of `12.50`, a repeated address: each shows on its own row, and no row is skipped silently.
3. Connect a wallet set to Testnet and save. Free test XLM is one press away. If a sponsor is paying, **Add funds** shows what is still needed, with a QR code and a pay link for the organizer's own wallet.
4. Copy the claim links, check the summary (what leaves the wallet, who is left out and why) and pay. Lists over 20 are paid in several payments, and nobody can be paid twice in a run.

If the network is slow to confirm, Purse keeps asking until it knows whether a run was saved or paid, also after a reload, instead of inviting you to do it again.

## How to run

Needs Node 22.12 or later. No keys, no `.env`, no wallet.

```bash
git clone https://github.com/unifyWeb3/purse.git && cd purse
npm ci
npm run demo     # one command: makes a throwaway testnet organizer, creates a run, checks addresses, pays, prints the receipt and a claim link
```

| Command | What it does |
| --- | --- |
| `npm run smoke` | Read-only checks of the live contract: code hash, limits, receipt maths, conservation, the refusal, and every transaction linked on this page |
| `npm run build && npm start` | The whole app at http://localhost:3000, with its own throwaway demo organizer |
| `npm run relayer-key` | Optional, once: gets a free testnet relayer key so passkey claims work on your copy too |
| `npm run mcp` | Five read-only tools for an MCP client: check an address, read the rate, read and verify a receipt, prepare a winner list |
| `npm run check` | Lint, types, all tests, build, contract tests, clippy. Needs Rust stable |
| `stellar contract build --manifest-path contracts/purse/Cargo.toml` | Rebuilds the contract. Needs Stellar CLI 30 and the `wasm32v1-none` target |

## What it does

- **Two-oracle rate, enforced on-chain.** The rate isn't quoted first and used later: `pay_run` reads Reflector and RedStone in the same transaction as the payment. It refuses if Reflector is older than 15 minutes, RedStone is older than 6 hours, or they differ by more than 2%. A refusal pays nobody and is recorded.
- **A receipt anyone can check.** Both prices, their ages, the limits, the midpoint and each winner's XLM are stored in the contract, with a line showing that funded = paid + held + returned.
- **Nothing signed that you didn't see.** Just before your wallet opens, the client checks what the signature would approve: one call to Purse, at most one transfer, of XLM, from you to Purse, and a network fee that isn't far above normal. An extra request, say from a price contract gone bad, stops it. So does an amount more than 1% above the one on screen.
- **Check it yourself.** Every write keeps a run in storage for another 180 days. Its receipt links its transactions, and still finds them after the network's seven days of recent events are gone ([how, and what it costs](docs/receipts.md)). Its "Check this receipt" panel recomputes the numbers in your browser and shows an altered copy failing. It downloads as a spreadsheet, in exact units and without claim links, and it prints.
- **Fix and pay later.** A blocked winner stays unpaid until the organizer fixes the address, then is paid in a new round at a fresh rate.
- **Muxed addresses keep their ID.** Paying an `M…` address sends its ID in the transfer, so a service can tell whose money it is.
- **Claims with or without a wallet.** The contract holds the prize for a one-time key. A passkey opens an account, claims the prize and can send it on, with fees sponsored; a wallet the winner already has can claim too. A signed claim names its destination, so it can't be redirected.

**What breaks without the Stellar pieces:** no Reflector or RedStone, no provable rate. No contract, and the receipt is a screenshot. No Smart Account Kit or OpenZeppelin relayer, and a winner without a wallet can't be paid.

## Tools for software

`https://purse-lime.vercel.app/api/mcp` answers the Model Context Protocol, both the 2026-07-28 revision and older clients. Five read-only tools: `check_address`, `get_live_rate`, `get_receipt`, `verify_receipt`, `prepare_run`. None of them signs, sends or needs a key, and a request with a secret key or a claim link in it is refused. `prepare_run` returns a link that opens the list on **Pay winners**; a person reviews it and signs.

On 28 December 2026 OpenCode 2.3.0, connected to the live endpoint and told to use only these tools, verified receipt 1001 (every check passed), was told that an exchange address can't take a prize, and prepared a two-winner list for $65.50 whose link opened with both winners in the preview. To connect it, add `"mcp": { "purse": { "type": "remote", "url": "https://purse-lime.vercel.app/api/mcp" } }` to `opencode.json`.

## Verified artifacts

Contract [`CD2ZDSQBMWYHIEFWEOZEMHX4MNHLJE3QTMRCBXQE5Q3PWKPGK72OZ73W`](https://stellar.expert/explorer/testnet/contract/CD2ZDSQBMWYHIEFWEOZEMHX4MNHLJE3QTMRCBXQE5Q3PWKPGK72OZ73W) · wasm sha256 `3252a2bffae3f355af9f80eb6b2ea75c8998048fdb18d18144e91f7e2989177c`, the same hash a clean clone builds with Stellar CLI 30.0.1

| Step | Transaction | What it shows |
| --- | --- | --- |
| Deploy | [`26cfe9ca…ec3c`](https://stellar.expert/explorer/testnet/tx/26cfe9ca57196c3bd38acc0e2860b7e937fd1f8ca47d904faf8527a31196ec3c) | Limits set to 15 min / 6 h / 2% |
| Run 1001: create | [`43c706bb…972d`](https://stellar.expert/explorer/testnet/tx/43c706bbac4535f4e56bd69dbb58219bd3297f37217f42e98040d22eb304972d) | Four prizes, $120.00 |
| Run 1001: pay round 1 | [`eced572a…8a4a`](https://stellar.expert/explorer/testnet/tx/eced572a081553b6103aca314d5f3cc6a83bb5e362cf4da2868bf2aa3b6d8a4a) | $100.00 to three winners; the muxed payment carries ID 1 |
| Run 1001: fix address | [`9ecabb98…1363`](https://stellar.expert/explorer/testnet/tx/9ecabb985200a35566edc920438b07c665b5415f44c0ccedd5c0b5340cdc1363) | The blocked exchange address is replaced |
| Run 1001: pay round 2 | [`49ca889e…4e89`](https://stellar.expert/explorer/testnet/tx/49ca889ea7cca587e51e0eed29c14f799b789757d870af11dea14199a00a4e89) | The last $20.00, at its own rate check |
| Run 1002: refused payment | [`844cbc7a…d37c`](https://stellar.expert/explorer/testnet/tx/844cbc7af541b9416eee0b304a4ee16d5c9eb2a7d55300726b9e228ee0a2d37c) | RedStone limit was set to 1 second ([`eb217553…c246`](https://stellar.expert/explorer/testnet/tx/eb217553e63a244264491ad5887e7b9919d1e6569ac1fb6594cf59d58062c246)), so the contract refused; nothing moved; limits restored ([`b7909bbc…7410`](https://stellar.expert/explorer/testnet/tx/b7909bbc0d691c4985728ca1aac82e43981573d7057c362dcbe047e959577410)) |
| Run 1006: passkey account | [`64b3b91a…da13`](https://stellar.expert/explorer/testnet/tx/64b3b91a9b7b035d8af82755f4a3d17386dc8aa8e84329503ba29dfea072da13) | Smart account created for a winner with no wallet |
| Run 1006: claim | [`a614c4c4…72b8`](https://stellar.expert/explorer/testnet/tx/a614c4c45e8978a7fe6e2db23f2ee59ecb1fad766f6ce2530587c3ce1eba72b8) | The winner's prize moves to that account |
| Run 1007: winner sends it on | [`1221240a…0955`](https://stellar.expert/explorer/testnet/tx/1221240aa6b35bdebe13ecdcdbb922fee4bf259c3dae5c54e6d39409ec940955) | A claimed prize leaves the passkey account for an ordinary wallet, fees sponsored |
| Run 1476: claim into a wallet | [`cda9e73a…3388`](https://stellar.expert/explorer/testnet/tx/cda9e73aeaf998c91deb7484d8867c2faf0b75dc807bd11e99b677d6e6dc3388) | The winner's own wallet signs and pays the fee. The other prize in this run came from a request link |
| Run 1477: address from a reply | [`b9006a6e…6dcc`](https://stellar.expert/explorer/testnet/tx/b9006a6e14d3835d332cf6e6f8fa058bb59ab761f2286d9be6c295b63a956dcc), [`54535b2b…7d44`](https://stellar.expert/explorer/testnet/tx/54535b2b2be996377629d87c9037ab22006f89f8d358266d13011bfee7fd7d44) | The winner signed an address with their claim link, the organizer approved it, and the prize was paid straight to it |
| Run 1449: the proof page's exhibit | [`4ecf88d3…174b`](https://stellar.expert/explorer/testnet/tx/4ecf88d3553b7854c7ddd795d606d84c4764cbfafe41391baefa2585a2f0174b), [`6c0a11a6…9409`](https://stellar.expert/explorer/testnet/tx/6c0a11a67e96259ee0328a2dec63a30b3f03025cc22b0621e26e7396c8089409) | One prize paid, one held, one not paid. We threw its keys away. Two of the five cheats run against it |
| Run 1005: 40 winners | [`12026fc1…0e61`](https://stellar.expert/explorer/testnet/tx/12026fc13a02eaf9dfdfc42a3d8727fc07e61824672ff26940f0ee94758f0e61), [`a2f51fa3…d8a5`](https://stellar.expert/explorer/testnet/tx/a2f51fa3ee2f9d8d0c8abc2edb4b0074426a782a719cb9d36f0f62a02e7fd8a5) | Two rounds of 20 pay all 40. One round of 40 is too big for the network: tried on the first contract, it failed without moving anything ([`4d7aaab4…576a`](https://stellar.expert/explorer/testnet/tx/4d7aaab4a5241d84fa922ce1be32059251b885998e81519d2d702088b642576a)). The app pays 20 at a time |

These are our own test runs. Runs below 1001 are on the [first contract](https://stellar.expert/explorer/testnet/contract/CAP3W4US6GHLZHCJBU3FP4GJMTKDCGARX7DJWLVEDXCIGMFJEMPNCI43), replaced on 26 December because it kept new runs in storage for only 7 days. Their links still work, and prizes held there can still be claimed; a claim from a run already in the archive is untested ([example](https://purse-lime.vercel.app/r/4)).

## Tested by people

All on Stellar Testnet, with test money. The winners' test was on 26 December 2026, on the [first contract](https://stellar.expert/explorer/testnet/contract/CAP3W4US6GHLZHCJBU3FP4GJMTKDCGARX7DJWLVEDXCIGMFJEMPNCI43).

- **Winners, outside the project:** in [run 41](https://purse-lime.vercel.app/r/41), three invited people each opened their own link, made a passkey account and claimed $1.00 ([1](https://stellar.expert/explorer/testnet/tx/919fc315089e56369898a5be4685b6c4ad490c9779a90395ade24751ed2db1b7), [2](https://stellar.expert/explorer/testnet/tx/f4b0d3d1e32802c7b84bf56d295c497d7f0d3cdc7796ac26a0ccaea03d33f516), [3](https://stellar.expert/explorer/testnet/tx/79fa04c81bf71b2f1c2e8efcbddf13a1a034ccc757a5fee816c0122ca75f40d7)), within ten minutes of the payment. Each then sent the prize on to a new account ([1](https://stellar.expert/explorer/testnet/tx/6d8ff7045f92a5fc876fb4ac92e593b71b7c37733f020bf9acfbea219557f234), [2](https://stellar.expert/explorer/testnet/tx/95b01104e6e57414aab6bcf6b08c60eb0069cbef447f16d1aea5be60f819c91c), [3](https://stellar.expert/explorer/testnet/tx/57b93c5303622c4168be926b7587fda90b56346e464ee3b3c73b362a27c1d25a)). The chain shows the separate accounts. That they are outsiders who used their own phones is our word. The fourth claim in that run is ours.
- **Organizer: us.** The project's author made and paid [run 40](https://purse-lime.vercel.app/r/40) and run 41 from their own Varial wallet, and on 27 December [run 1212](https://purse-lime.vercel.app/r/1212) on the current contract ([create](https://stellar.expert/explorer/testnet/tx/e64f23a33cae201171f93ec07f084fe0076131364c232fce1ed36bfa25c477d8), [pay](https://stellar.expert/explorer/testnet/tx/4f93ba2a01260e1b489c7b65cd82a5fb48f457d0499104350aa58802d235adf3)). The screens and the check before signing have changed since then.

These testers were invited. They are not customers, and no outside organizer has used Purse yet.

## Limits

- **Testnet only, no outside audit.** Testnet is reset a few times a year. The contract admin can change the oracle limits, which every receipt records; it can't move funds, swap oracles or change the code.
- **What was tested with what.** Paying: one real wallet, Varial; Albedo, Hana and Rabet are offered but not tested with a real extension. Claiming: three outsiders' phones. Claiming into an existing wallet, requests and replies: only our own tests, with a simulated wallet. Our own repeated tests use a simulated wallet and a virtual passkey device. No claim has been made more than a day after payment on testnet; contract tests cover 90 days.
- **The exchange block** runs in the app and its server, not in the contract. It uses a dated StellarExpert list (2026-12-21), so it can miss addresses.
- **A claim link works like cash:** whoever opens it first can claim, and the organizer has seen it. An organizer who goes around the app can also fill a run until a claim no longer fits in it, and take the prize back after the deadline. The claim page and "Check this receipt" measure the stored run and say so; the real fix needs a new contract.
- **Passkeys belong to the site's address.** A winner's account opens only at `purse-lime.vercel.app`, so real money needs a permanent address first. No phone has claimed since the claim page and the relayer rules changed on 27 December.
- **Shared things on testnet.** Anyone can pay, fix or claim the shared demo runs. If four other people save a run while your wallet is open, or fewer with long lists, yours fails and has to be repeated, for a small fee.
- **Fixed in this version, present up to commit `52a1ef4`:** replacing a claim link in a second tab, then reloading the first and ticking "I've saved it", paid the prize to a link nobody had kept. The pay page now needs the current link in the same tab (`apps/web/src/lib/claimLinks.test.ts`).
- **Not built:** a balance page or account of its own (your wallet has that), cashing out to a bank, repeat payouts, notes on the chain. A note in a request link stays in the link.

## Layout

`contracts/purse` Soroban contract · `packages/client` typed client · `apps/web` React app and its three server routes · `scripts` deploy, demo, refusal, proof exhibit, smoke, MCP · `deployments/testnet.json` every ID and hash in one place · [`docs/design.md`](docs/design.md) how the screens should look and behave · [`AGENTS.md`](AGENTS.md) for coding agents

MIT licensed. Exchange list: [StellarExpert Open Directory](https://stellar.expert/explorer/directory?tag[]=memo-required), MIT, © 2022 StellarExpert. The committed server bundles include other packages; their licences are in [`apps/web/THIRD_PARTY_LICENSES.txt`](apps/web/THIRD_PARTY_LICENSES.txt), and the site lists its own at [/licenses.txt](https://purse-lime.vercel.app/licenses.txt).
