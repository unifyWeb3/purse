# Security

Purse runs on Stellar **testnet only** and has had **no outside audit**. Don't use it for real prizes yet.

## Reporting a problem

Open an issue that says only that you found one, without details. You will get a private way to send them. Please don't
test against other people's runs: `npm run demo` and `npm run lock-demo` make your own in a minute.

In scope: both contracts, the site, its server routes and the MCP server.

## Who can do what

| Who | Can | Can't |
| --- | --- | --- |
| Organizer of a run | Pay it, change the address of a winner who isn't paid yet, take back a prize nobody claimed by its deadline | Change a dollar amount, pay a prize twice, set the rate |
| Whoever opens a claim link first | Claim to the address they sign for, until the deadline | Change the amount |
| Sponsor of a lock | Take the money back after the deadline, or a week later once enough judges agreed | Take it back earlier, change the judges, choose the winners alone |
| Judge | Sign one list of winners, and change their mind until it is paid | Move money: a signature only counts together with enough others |
| Anyone | Deliver a signature, open a lock enough judges signed, send leftovers back to the sponsor, add XLM to a lock | Send any of it somewhere else |
| Admin key of the paying contract | Change the oracle limits (age and gap). Every receipt records the limits it was paid under | Move money, change the oracles, change the code |
| Admin of the lock contract | There is none | |
| Our server | Act for the demo organizer and the two demo judges, and pay fees for claims, signatures and opening a lock | Sign for a winner, a real judge, a sponsor or an organizer |

Neither contract can be upgraded.

## What it depends on

| If this is wrong or down | Then |
| --- | --- |
| One price source (Reflector or RedStone) | No payment: the two must be fresh and within 2% of each other. If one of them is wrong by less than that, the midpoint is off by up to 1% |
| Both price sources, wrong in the same way | Purse pays at the wrong rate. The receipt shows it, and the site sets the market's price next to it, but the money has moved |
| The list of exchange addresses that need a memo | A new exchange address may not be blocked. The list is dated, and only the site uses it |
| This site | A changed site could show one thing and ask a wallet to sign another. Check in the wallet; judges sign a hash their browser works out from the list on the screen |
| The fee relayer | The server sends the same call itself |
| Horizon | Payments and claims still work; old transaction links may be missing |
| A judge's device | Whoever unlocks it can sign as that judge |

The known limits are in the [README](README.md#limits).
