# Purse design rules

How every Purse screen looks and behaves, and why. The people, screens and copy the build started from are in [design/brief.md](design/brief.md).

Two rules stand above the others:

1. **Money facts are never decorated or guessed.** A number comes from the contract or the live price, or the screen says "unavailable".
2. **People and money first, proof one click away.** Each page answers "who, how much, what now" before it shows where the rate came from.

IBM Carbon was the rulebook for tables, forms, density and status. Purse uses none of its packages or its look.

## The look: marigold and paper

| Element | Rule |
| --- | --- |
| **Marigold** | Means the prize. The band at the top of every page, and the mark on a prize that waits for its winner. Never a button, never decoration elsewhere |
| **Ink** | Means act. There is one near-black button per screen, and one focus ring that reads on marigold, on paper and on the page |
| **The slip** | White paper with a torn edge and a double rule under the total. **Only for what the contract has recorded**: the receipt, the example on the front page, the prize on the claim page. Estimates and forms sit on plain panels |
| **Light only** | A receipt is a document. It is read on phones outdoors, forwarded and printed |

The double rule is what bookkeeping has always used for a final total. The paper needs no shadow, gradient or animation.

### Tokens (`apps/web/src/styles.css`)

| Kind | Values | Use |
| --- | --- | --- |
| Colour | page `#f2f4f1`, sheet `#ffffff`, ink `#1b1d18`, muted `#5a6058`, prize `#f6b72c`, ok `#1e7a3e`, warn `#8f4a00`, bad `#b3261e` | Status colours appear only in marks and messages |
| Type | Public Sans. 14/20 help · 16/24 text and tables · 18/26 section titles and key figures · 24/30 · 32/38 page title · 48/52 front page and claim amount | Nothing below 14. On phones 48 becomes 32 on the front page, and 32 becomes 24 |
| Space | 4, 8, 12, 16, 24, 32, 48, 64 px | 16 inside a panel, 32 between sections, 64 between parts of the front page |
| Radius | 8 px; 6 on fields and slips | |

Public Sans was chosen for a measurable reason: its digits all have the same width, so columns of amounts line up. It is self-hosted, 27 KB, licensed under the [OFL](../apps/web/src/fonts/OFL.txt). Its lesson came from testing: the web build of the first candidate had lost that feature.

Contrast, computed from the tokens: text 5.0:1 or better everywhere, field borders 3.5:1 or better.

## Built around two jobs

**The organizer has one job in four steps:** list winners, check addresses, pay, share the receipt. New run, Address check and Pay show those steps and which one is now. The receipt doesn't: most of its readers aren't the organizer. Each page answers one question before it lets the organizer go on:

| Step | The question it answers | What stops them |
| --- | --- | --- |
| 1 List winners | Is this exactly who I pay, and how much? | An imported list is previewed before it is added; mistakes sit on their row |
| 2 Check addresses | Can each of them receive it? | Exchange addresses and missing accounts are blocked, with a fix next to them |
| 3 Pay | What leaves my wallet, who is held, who is left out? | A price outside the limits, too little XLM, or a claim link nobody saved |
| 4 Share the receipt | Can anyone check it? | Nothing: the receipt is public and needs no wallet |

**The winner has one job and one button.** The claim page answers a stranger's questions in the order they come up: who is this from, how much, is it real money, until when, what happens when I press this, and why should I trust it. It has no organizer navigation and asks for no wallet.

## Which kind of number is it?

| Kind | How it reads |
| --- | --- |
| Recorded on-chain | On a slip, or in a receipt table, with all seven decimals and a transaction |
| Estimate | "about 863.78 XLM", two decimals, on a plain panel |
| Live | Says when it was read, with a way to read it again |
| Typed by the organizer | Dollars only. A value that can't be read is quoted back, never repaired |
| Unknown | "unavailable", "reading…" or "looking up…", never 0 |

If a payment would take more than 1% above the amount on screen, it isn't sent to the wallet.

## Page grid

- One column up to 1120 px. The claim page stops at 520 px.
- Below 760 px, form rows stack. Below 600 px, winner tables become cards with the name and the dollars on the first line: nobody scrolls sideways to see an amount or a status.
- Pages start with a way back (except the front page, the receipt and the claim page), the four steps on the organizer's three pages, one `h1`, then one line saying what the page is for.
- What to do next sits at the top of the page, not under a long table.

## Tables

- Winner tables share one order: **Winner, USD, XLM, where it goes, status, transaction.** Leave out columns that don't apply; never reorder.
- Numbers are right-aligned with equal-width digits, and so are their headings.
- A second line in a row is muted help text.
- Loading shows skeleton rows. An empty table is replaced by one sentence and one action.
- A figure that only repeats the total is left out. So is a part that is zero.

## Forms

- The label sits above the field. The placeholder is an example, never the label. In a long list the headings show once, and every field keeps its own label for screen readers.
- A field is checked when you leave it, not while you type. The message sits under the field, says how to fix it, and is tied to it with `aria-describedby`.
- The submit button stays enabled on long forms. Pressing it with mistakes shows how many there are and moves to the first one.
- A list from a spreadsheet lands in the same editable rows as typed winners. First a preview shows every winner, amount and destination as they were read. No row or column is ever dropped silently: what isn't understood stops the import, and the message lists every change needed at once.
- Save refuses while a list is previewed but not added, so nobody saves half of what they meant.
- What was typed survives a reload of the tab. Claim links and keys do not: they are never stored.

## Buttons

- One primary button per screen, for the step that moves the money or the task forward. It names the action and the amount: "Pay 3 winners — $100.00".
- Everything else is secondary. Text links go somewhere; text buttons are for small side actions such as Cancel.
- A disabled button always has a reason in words next to it.
- On phones, everything that can be pressed is at least 44 px high, except a link inside a sentence.

## Status

A status is a mark with its own shape, plus a word. It never depends on colour. The words mean the same everywhere:

| Mark | Words | Meaning |
| --- | --- | --- |
| Round, tick | Ready · Paid · Claimed · Complete | Checked, or the money arrived |
| Half marigold | Claim link · Waiting to be claimed | Held in the contract for a winner without a wallet |
| Triangle | Look again · Could not check · Part paid | Needs a look; nothing is lost |
| Square, cross | To fix · Blocked · Refused, nobody paid | Won't be paid until it is fixed |
| Empty circle | Not paid yet · Returned to organizer | Nothing has moved, or it went back |

A whole run is never just "Paid" while a prize waits: it says "Paid, 1 waiting to be claimed".

## Notices

- Info and success stay until the page changes. Nothing important disappears on a timer.
- An error says what happened to the money first, then what to do.
- **Unknown is not an error.** When a signed transaction isn't confirmed, the page says so, checks the network until it knows, and doesn't offer to repeat it. A reload or another tab goes on waiting.
- A failed attempt says only that *this* payment wasn't sent. "Nobody was paid" needs a fresh look at the run.
- A claim whose answer got lost is "not confirmed", and the page keeps looking.
- Only errors interrupt a screen reader (`role="alert"`). Notices that are part of the page are plain text.

## States every screen has

| State | Rule |
| --- | --- |
| Loading | Skeletons in the shape of the content; a button says what it is doing |
| Empty | What goes here and the one thing to do next |
| Error | Reason, effect on money, retry |
| Partial | What is done and what is waiting, both counted |
| Success | The result, its transaction, and the next step |

## Motion, keyboard and print

- Motion only says "still working": a turning mark and a pulsing skeleton. Both stop when the system asks for reduced motion.
- Everything works with Tab, Enter and Space, with a visible 3 px focus ring. A skip link leads to the main content. Each page has its own title and exactly one `h1`.
- Groups of radio buttons have a legend. Tables have a name and column scopes.
- A receipt prints as a document, without navigation or buttons.

## The five screens

| Screen | Its one job | Primary action |
| --- | --- | --- |
| Front page | Show what Purse does with a real receipt, and let anyone try it at once | Try a fresh demo run |
| New run | Turn a list of winners into a saved run | Save run |
| Pay (after the address check) | Show exactly what leaves the wallet, then pay | Pay N winners — $ |
| Receipt | Prove who got what, and the rate behind it | none; Copy link, CSV, Print |
| Claim | Get the prize to a winner with no wallet | Claim my prize, then Send with passkey |

The demo is not a separate design. It is the same four steps with a test organizer, so what a visitor learns there is what they use for their own list.
