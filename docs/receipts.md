# How long a receipt lasts

A receipt has two parts, and they are kept in different places.

| Part | Where it is kept | How long |
| --- | --- | --- |
| Winners, dollars, XLM, both prices, their ages and limits, refusals, who claimed and when | In the contract's storage | 180 days after the last change to the run, then archived. Runs below 1001 are on the first contract, which kept them 7 days; all 42 made by 27 December 2026 were extended by hand to 180. An archived run can still be read (checked on five testnet contracts archived for a year). A testnet reset ends it sooner |
| Which transaction did each step | Not in the contract | Looked up when the page opens, as below |

## Storage

The contract owns two kinds of entry, and every write extends what it touches to 180 days, the network's maximum (3,110,400 ledgers of 5 seconds).

| Entry | Holds | Extended by |
| --- | --- | --- |
| `Run(id)` | Everything about one run: winners, payments, refusals, claims | `create_run`, `set_destination`, `pay_run` (paid or refused), `claim`, `reclaim` |
| Contract instance | Oracle addresses, limits, next run number | The same calls, `set_limits` and the constructor |
| Contract code | The program | The deployer pays for 180 days once. After that each write adds what is missing, up to 7 days |

An entry is topped up at most once a day, so a run always has at least 179 days left after a write. The code is capped because it costs about 50 XLM for 180 days: without a cap, whoever paid a prize after a quiet spell would get that bill. The cap has a price: after months without a write, the code can have less than 180 days left. The deployer can extend it at any time, and `npm run smoke` fails when it drops below 90 days, the longest claim deadline this site sets (90 days in the demo; an organizer chooses 1 to 30). If it were archived, Stellar restores it in the next call, which pays for that; Purse has not tested this.

Two things around a prize are not Purse's to keep alive:

- The XLM balance of Purse belongs to the XLM contract, which keeps it 30 days from a transfer. Both contracts' balances were extended by hand to 180 days on 27 December 2026.
- A winner's passkey account is its own contract, kept about 7 days on testnet, and its XLM balance about 30. A winner who comes back later should find the account restored by the next call, for a fee.

Purse has not tested a payment, claim or transfer that has to restore an archived entry.

`contracts/purse/src/test.rs` checks the run and the settings after every write, at testnet's storage settings. The code top-up has no unit test; it was measured on testnet. The same tests fail on the first contract's logic (6 days left after `create_run`). `npm run smoke` reads the real lifetimes from the network.

### What it costs

Fees charged on testnet, in XLM, on 26 December 2026.

| Call | First contract (7 days) | This contract (180 days) |
| --- | --- | --- |
| Create, 4 winners | 0.019 | 0.445 to 0.456 |
| Pay, 3 winners | 0.013 | 0.273 to 0.283 |
| Fix an address | 0.0006 | 0.0006 |
| Pay, 1 winner | 0.009 | 0.198 |
| Claim, paid by the relayer | 0.031 | 0.041 |
| Create, 40 winners | 0.141 | 3.504 |
| Pay, 20 winners | 0.045 | 0.926 |
| First 180 days of code, paid once by the deployer | extended by hand, 50.2 | 48.2 |

**Rent moves.** Most of these fees is storage rent, which rises with the size of testnet's state. On the morning of 28 December the same calls cost about a third more: 0.62 to 0.64 to save four winners, 0.38 to pay three of them, 6.74 to save fifty.

**Getting in.** Purse offers at most 0.15 XLM for a place in a ledger, 0.1 when our server sends the transaction or it concerns a lock. When ledgers are full the network takes the best offers and everyone pays what the lowest of them offered; otherwise the price is the minimum. On the morning of 28 December, with testnet's ledgers 70 to 100% full, a demo save that offered the minimum and asked for 64 KB of room was never taken; the server gave up after five minutes.

**Run numbers.** Runs share one counter, so a save also names the next three numbers and asks for 20 KB more room, for passing over runs that others save while the wallet is open (`packages/client/src/runNumbers.ts`). That adds about 0.01 XLM. On testnet a save got through after one other, three ordinary ones, or one with 40 winners, and failed without changing anything after four, or three with 40 winners each. What isn't used of the maximum the wallet shows is refunded.

At 26 December's rent, a four-winner run costs about 1 XLM in fees and a 40-winner run about 5.4. The first write of a day also tops up the code, about 0.29 XLM for each day missing and 2 at most. A claim made late also renews the run itself, so on day 90 it should cost about 2.6 XLM for a four-winner run and 4.8 for 40 winners (estimates). The largest claim the relayer has been tested with cost 2.07 XLM.

**On mainnet** the bill would be about what testnet asked on 26 December. Both networks then charged 1,000 stroops per KB per 1,215 ledgers, which is the floor. The rate rises as a network's stored state grows: testnet's was about 1,520 two days later and still climbing. Mainnet also starts every new entry at 120 days instead of 7, so most of this rent is paid there whatever the contract does. At 0.116 USD per XLM that is about $0.11 for a four-winner run, $0.62 for 40 winners, and $12 a year to keep the code. Whoever runs the relayer pays for claims.

## Replacing the contract

Run numbers are never reused. A new contract starts numbering above the old one's (`first_run_id`), and `deployments/testnet.json` lists earlier contracts under `previousContracts`. The client sends every read, payment and claim to the contract that holds the run, so `/r/4` and its claim links keep meaning what they did.

## Finding the transactions

1. **Recent events.** The contract emits an event for every step. The public RPC keeps events for 120,960 ledgers, about 7 days.
2. **Full history.** If events are missing or incomplete, the page asks Horizon, which today has testnet's history since its last reset. The contract stores the ledger time of each payment, refusal and claim, and a ledger time names one ledger. So the page goes straight to that ledger, or to the organizer's transactions from the run's creation on. A payment is linked only if the network moved exactly the receipt's total to the contract; a claim only if exactly that prize went to that account.
3. **Saved copy.** Hashes are saved as each transaction is confirmed: in the browser that sent it, and for the runs in the README in `deployments/testnet.json` (`npm run record -- <run> --save`, which requires both sources above to agree). They are shown while the page is looking, when the network can't be reached, and to fill a gap if a lookup finds only some of a run's transactions.

The receipt says where its links came from. If a saved hash filled a gap, it still names the network source that found the rest. Amounts and prices always come from the contract.

## Checked

With the event window made to look expired, in a fresh browser, runs with no saved copy still showed every link, and each one was a successful transaction. With Horizon blocked as well, receipts still showed every amount, price and check; only runs with a saved copy kept their links. `apps/web/src/lib/runHistory.test.ts` replays recorded Horizon answers, including altered amounts and failed transactions.

## Limits

- A testnet reset removes everything, receipts included. None is announced as of December 2026; notice is at least two weeks.
- Horizon allows 3,600 requests an hour per address by default. An old receipt needs 3 to 9, one or two more for each claimed prize.
- A transaction can emit 16,384 bytes of events, which is about 30 winners. The app pays 20 at a time.
- An organizer with more than 1,200 operations after creating a run may lose the links of its later steps. The hosted demo makes about four per run.
- How far back Horizon goes is its operator's choice. The public mainnet one keeps a year; testnet's has not been cut.
- Replaced addresses and returned prizes have no stored time. They are found among the organizer's transactions, so they share that limit.

StellarExpert also indexes contract events, for free on testnet at 30 requests a minute. Purse links to its pages but does not depend on its API, whose free use is limited to non-commercial projects.
