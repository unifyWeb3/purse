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
| Sponsor of a lock | Name the judges, the entries and the prizes. Take the money back after the deadline if the judging failed, or a week later if it could be paid and nobody did | Take it back earlier, change any of that after locking, read a real judge's scores while another real judge doesn't help |
| Judge who scores in secret | Seal one sheet with a score from 0 to 10 for every entry. Whoever scores last can work out what the others gave **together** | Change it, score twice, give more than 10, read another judge's sheet, or block the count alone by staying away while enough others finish |
| All the other judges together | Work out how one judge scored, by pooling their secrets or their own scores. With two sheets counted, each judge knows the other's | |
| A sponsor who made up judges | Be those judges: score as them, and if **all** the others are made up, read the one real judge's scores | Do that unnoticed if the real judge checks another judge's mark first (see below) |
| Judge who signs a list | Sign one list of winners, and another one until it is paid | Undo an agreement alone: it stands until as many judges agree on another list |
| Anyone | Deliver a signature or a sealed sheet, start the count, open a lock enough judges signed, send leftovers back to the sponsor, add XLM to a lock | Send any of it somewhere else |
| Admin key of the paying contract | Change the oracle limits (age and gap). With limits no price can meet, payments would be refused for as long as they last, and a lock could run out. Every receipt records the limits it was paid under | Move money, change the oracles, change the code |
| Admin of the lock contract | There is none | |
| Our server | Act for the demo organizer and the two demo judges, and pay fees for claims, sheets, signatures and payments | Sign for a winner, a real judge, a sponsor or an organizer, or open a sealed sheet. In our own demo two of three judges are ours, so there we could work out the visitor's scores |

Neither contract can be upgraded.

## What it depends on

| If this is wrong or down | Then |
| --- | --- |
| One price source (Reflector or RedStone) | No payment: the two must be fresh and within 2% of each other. If one of them is wrong by less than that, the midpoint is off by up to 1% |
| Both price sources, wrong in the same way | Purse pays at the wrong rate. The receipt shows it, and the site sets the market's price next to it, but the money has moved |
| The list of exchange addresses that need a memo | A new exchange address may not be blocked. The list is dated, and only the site uses it |
| This site | A changed site could show one thing and ask a wallet to sign another, or keep a judge's scores before they are sealed. Check in the wallet; the code is open and can be run at home |
| The fee relayer | The server sends the same call itself |
| Horizon | Payments and claims still work; old transaction links may be missing |
| A judge's device | Whoever unlocks it can score as that judge and read the scores kept there. If it is lost before the judge scored, the others can finish without them |
| The sealing itself | It is written by us from published methods and not audited (see below) |

## The sealed scores

Nobody is given a key that opens sheets, and there is no setup anyone has to be trusted with. One judge's sheet can be opened with the
secrets of **all** the other judges together, and with nothing less.

**So a judge has to know that one other judge is real.** The sponsor names the judges and passes their public keys on. A sponsor who invents
all the others holds all the other secrets, and no contract can tell an invented judge from a real one: whoever can make keys can make
passkeys too. The page therefore asks a judge, before sealing, for the mark of another judge they know, received in a call or a chat. A mark is
80 bits of a hash over that judge's passkey and ballot keys, so a look-alike can't be made. One match is enough. The page doesn't force it,
and in our own demo the other two judges are ours, which it says.

The parts:

- **The sum:** the self-tallying vote of Hao, Ryan and Zieliński, "Anonymous voting by two-round public discussion" (2010), once for every entry,
  on the curve BN254, which Stellar's contracts can compute with since Protocol 25.
- **The range:** a proof that a sealed score is one of 0 to 10 without saying which, by Cramer, Damgård and Schoenmakers (1994), made
  non-interactive with a hash over the network, the contract, the lock, the judge, the entry and every judge's keys. All equations are
  checked in one sum with weights of 128 bits.
- **The keys:** each judge proves that they know the secret behind every one (Schnorr, batched as by Gennaro and others, 2004). Otherwise a
  judge could pick keys that undo somebody else's mask.
- **A judge who stays away:** the others publish the masks they shared with them, each with a proof that it is the right one.
- **One sheet per secret:** two sheets under the same secret would give the difference away, so the contract takes one, and the page sends the same sheet again
  when an answer got lost.

What we checked: the contract refuses every forgery in `contracts/clasp/src/ballot_test.rs`, among them the best one we know, in which every equation
holds and only the hash is wrong. The contract's tests seal sheets with their own code, apart from the browser's, and the
contract on testnet takes the browser's (`npm run jury-demo`). What nobody has
checked: an outside cryptographer has not looked at it.

The known limits are in the [README](README.md#limits).
