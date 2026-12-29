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
| Sponsor of a lock | Name the judges, the entries and the prizes. Take the money back after the deadline if the judging failed, or a week later if it could be paid and nobody did | Take it back earlier, change any of that after locking, read a real judge's scores while another real judge who scored doesn't help |
| Judge who scores in secret | Seal one sheet with a score from 0 to 10 for every entry. Whoever scores last can work out what the others gave **together** | Change it, score twice, give more than 10, read another judge's sheet, or block the count by never scoring while enough others finish. One who **did** score can block it when another never did: see "A judge who won't finish" below |
| All the other judges who scored, together | Work out how one judge scored, by pooling their secrets or their own scores. With two sheets counted, each judge knows the other's | |
| A sponsor who made up judges | Be those judges: score as them, and if **all** the others who score are made up, read the one real judge's scores | Do that while a real judge scores beside them. A judge can check that before sealing, and again before going on without somebody (see below) |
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
secrets of **all** the other judges whose sheets are counted, together, and with nothing less.

**So a judge has to know that one other judge who scores is real.** The sponsor names the judges and passes their public keys on. A sponsor who invents
all the others holds all the other secrets, and no contract can tell an invented judge from a real one: whoever can make keys can make
passkeys too. The page therefore asks a judge, before sealing, for the mark of another judge they know, received in a call or a chat. A mark is
80 bits of a hash over that judge's passkey and ballot keys, so a look-alike can't be made. One match is enough, if that judge scores too. When judges are missing after the deadline and none of the
others has been checked, the page asks again before the device goes on. It doesn't force either check, and in our own demo the other two judges are ours, which it says.

The parts:

- **The sum:** the self-tallying vote of Hao, Ryan and Zieliński, "Anonymous voting by two-round public discussion" (2010), once for every entry,
  on the curve BN254, which Stellar's contracts can compute with since Protocol 25.
- **The range:** a proof that a sealed score is one of 0 to 10 without saying which, by Cramer, Damgård and Schoenmakers (1994), made
  non-interactive with a hash over the network, the contract, the lock, the judge, the entry and every judge's keys. All equations are
  checked in one sum with weights of 128 bits.
- **The keys:** each judge proves that they know the secret behind every one (Schnorr, batched as by Gennaro and others, 2004). Otherwise a
  judge could pick keys that undo somebody else's mask.
- **A judge who stays away:** after the deadline the others publish the masks they shared with everyone missing, in one sum for each entry, with a proof that it is the
  right one. The contract takes this once from each judge, for one set of missing judges, and only when enough have scored. A device waits two minutes
  after the deadline, reads the lock again, and writes down whom it took out before it sends anything. It never does it for other judges.
- **A judge who won't finish:** if somebody never scored and one who did refuses that step, nothing can be counted, and the money goes back a week after the
  deadline. The lock's page names who is still needed. The contract can't go on without them, because their sheet is public already.
- **One lock per secret:** a judge's keys can be named by one lock, ever. Two sheets under the same secret would give the difference away, and with judges spread over
  two locks, what they publish in one would open a sheet in the other. When an answer got lost, the page sends the same sheet again.

### What we removed

Until 29 December this contract, never public, let anyone leave out a judge who had scored but didn't finish, so that two judges together couldn't send the money back. A
reviewer showed what that costs. The remaining judges would publish their masks twice, first for the missing judge and then for both. The difference
is the mask they shared with the one left out, and the missing judge knows the last piece. No repair exists: a total with that judge and a total
without them give their scores away. We kept the secrecy and accepted the delay.

### What we checked

The contract refuses every forgery in `contracts/clasp/src/ballot_test.rs`, among them the best one we know, in which every equation
holds and only the hash is wrong. The contract's tests seal sheets with their own code, apart from the browser's, and the
contract on testnet takes the browser's (`npm run jury-demo`). What nobody has
checked: an outside cryptographer has not looked at it.

The known limits are in the [README](README.md#limits).
