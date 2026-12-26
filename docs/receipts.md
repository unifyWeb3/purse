# How long a receipt lasts

A receipt has two parts, and they are kept in different places.

| Part | Where it is kept | How long |
| --- | --- | --- |
| Winners, dollars, XLM, both prices, their ages and limits, refusals, who claimed and when | In the contract's storage | Until testnet is reset. Storage that is not extended is archived after about 7 days, but the RPC restores it for every read (checked on five testnet contracts archived for a year) |
| Which transaction did each step | Not in the contract | Looked up when the page opens, as below |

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
- An organizer with more than 1,200 operations after creating a run may lose the links of its later steps. The hosted demo makes about four per run.
- How far back Horizon goes is its operator's choice. The public mainnet one keeps a year; testnet's has not been cut.
- Replaced addresses and returned prizes have no stored time. They are found among the organizer's transactions, so they share that limit.

StellarExpert also indexes contract events, for free on testnet at 30 requests a minute. Purse links to its pages but does not depend on its API, whose free use is limited to non-commercial projects.
