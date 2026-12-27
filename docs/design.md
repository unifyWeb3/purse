# Purse design rules

How every Purse screen looks and behaves. The people, screens and copy are in [design/brief.md](design/brief.md). IBM Carbon was the reference for spacing, type, tables, forms and status; Purse uses none of its packages, and keeps its own look: dark, quiet, one amber accent, numbers first.

The one rule above the others: **money facts are never decorated or guessed.** A number comes from the contract or the live price, or the screen says "unavailable".

## Built around two jobs

**The organizer has one job in four steps:** list winners, check addresses, pay, share the receipt. New run, Address check and Pay show those steps and which one is now. The receipt doesn't: most of its readers aren't the organizer. Each page answers one question before it lets the organizer go on:

| Step | The question it answers | What stops them |
| --- | --- | --- |
| 1 List winners | Is this exactly who I pay, and how much? | An imported list is previewed before it is added; mistakes sit on their row |
| 2 Check addresses | Can each of them receive it? | Exchange addresses and missing accounts are blocked, with a fix next to them |
| 3 Pay | What leaves my wallet, and who is left out? | A price outside the limits, too little XLM, or a claim link nobody saved |
| 4 Share the receipt | Can anyone check it? | Nothing: the receipt is public and needs no wallet |

**The winner has one job and one button:** claim the prize. The claim page opens with their dollars and their XLM. It has no organizer buttons, asks for no wallet, and says what happens to the money at every point.

## Tokens (`apps/web/src/styles.css`)

| Kind | Values | Use |
| --- | --- | --- |
| Space | 4, 8, 12, 16, 24, 32, 48 px (`--s1` to `--s7`) | 8 inside a control group, 16 inside a panel, 24 between sections, 48 before a page's end |
| Type | 12/16 help and labels · 14/20 body and tables · 16/24 section headings · 20/28 key figures · 32/40 page title and claim amount | 400 for text, 600 for headings, buttons and totals. Nothing below 12 |
| Radius | 6 px | Every box |
| Colour | text, muted text, accent, ok, warn, bad | Accent means "act here" only. Status uses ok, warn, bad |

Text contrast is at least 4.5:1. Field borders and focus rings are at least 3:1.

## Page grid

- One column up to 1180 px wide, with 16 px side margins. Claim and other single-task pages stop at 640 px.
- Below 760 px, form rows stack. Below 600 px, winner tables become cards: nobody scrolls sideways to see an amount or a status.
- Pages start with a way back (except the landing page and the winner's claim page, where there is nothing to go back to), the four steps on the organizer's three pages, one `h1`, then one line saying what the page is for.
- The landing page puts its main action right under the promise, above prices and tables, also on a phone.
- On phones the header scrolls away and is one row high.

## Tables

- Winner tables share one order: **Winner, USD, XLM, where it goes, status, transaction.** Leave out columns that don't apply; never reorder.
- Numbers are right-aligned with tabular figures, and so are their headings.
- Cells have 16 px at the sides and 12 px above and below. A second line in a row is muted help text.
- Loading shows skeleton rows. An empty table is replaced by one sentence and one action.

## Forms

- The label sits above the field. The placeholder is an example, never the label.
- A field is checked when you leave it, not while you type. The message sits under the field, says how to fix it, and is tied to it with `aria-describedby`.
- The submit button stays enabled on long forms. Pressing it with mistakes shows how many there are and moves to the first one.
- A list from a spreadsheet lands in the same editable rows as typed winners. First a preview shows every winner, amount and destination as they were read. No row or column is ever dropped silently: what isn't understood stops the import, and the message lists every change needed at once.
- Save refuses while a list is previewed but not added, so nobody saves half of what they meant.
- What was typed survives a reload of the tab. Claim links and keys do not: they are never stored.

## Buttons

- One primary button per screen, for the step that moves the money or the task forward. It names the action and the amount: "Pay 3 winners — $300.00".
- Everything else is secondary. Text links go somewhere; text buttons are for small side actions such as Cancel.
- A disabled button always has a reason in words next to it.
- On phones, buttons and fields are at least 44 px high, text buttons at least 32 px.
- While a list is being imported, its next step is the primary button and Save steps back.

## Status

A status is a coloured mark plus a word, never colour alone. The words mean the same everywhere. The pay page adds what follows from them, as in "Not paid (blocked)":

| Word | Meaning | Tone |
| --- | --- | --- |
| Ready | Checked, will be paid in the next round | ok |
| Claim link | Checked, will be held for a winner without a wallet | accent |
| Complete | In the import preview: the row has everything. The address itself is checked after saving | ok |
| To fix | In the import preview: the row can't be saved yet | bad |
| Blocked | Won't be paid until the address is fixed | bad |
| Could not check | No answer from the network; not paid | warn |
| Paid · Claimed | The money arrived | ok |
| Held for claim | In the contract, waiting for the winner | accent |
| Reclaimed by organizer | Back with the organizer after the deadline | muted |

## Notices

- Info and success stay until the page changes. Nothing important disappears on a timer.
- An error says what happened to the money first, then what to do: "Nothing was paid. Check the prices again."
- **Unknown is not an error.** When a signed transaction isn't confirmed, the page says so, checks the network until it knows, and doesn't offer to repeat it. A reload or another tab goes on waiting.
- A failed attempt says only that *this* payment wasn't sent. "Nobody was paid" needs a fresh look at the run.
- Only errors interrupt a screen reader (`role="alert"`). Notices that are part of the page are plain text.

## States every screen has

| State | Rule |
| --- | --- |
| Loading | Skeletons in the shape of the content; a button says what it is doing |
| Empty | What goes here and the one thing to do next |
| Error | Reason, effect on money, retry |
| Partial | What is done and what is waiting, both counted |
| Success | The result, its transaction, and the next step |

## Keyboard and screen readers

- Everything works with Tab, Enter and Space, with a visible 2 px focus ring.
- A skip link leads to the main content. Each page has its own title and exactly one `h1`.
- Groups of radio buttons have a legend. Tables have a name and column scopes.
- Motion stops when the system asks for reduced motion.
- Known gap: the wallet list comes from Stellar Wallets Kit and can't be reached with the keyboard.

## The five screens

| Screen | Its one job | Primary action |
| --- | --- | --- |
| Landing | Say what Purse does, and let anyone try it at once | Try a fresh demo run |
| New run | Turn a list of winners into a saved run | Save run |
| Pay (after the address check) | Show exactly what leaves the wallet, then pay | Pay N winners — $ |
| Receipt | Prove the rate and every payment | none; Copy link |
| Claim | Get the prize to a winner with no wallet | Create a passkey & claim, then Send with passkey |

The demo is not a separate design. It is the same four steps with a test organizer, so what a visitor learns there is what they use for their own list.

## How it was checked

44 views, at 1280 and 375 px: every screen with its loading, error, empty and success states, and the whole demo. Each has one `h1`, at most one primary button, no sideways scrolling, only the five text sizes, a label on every field and, on phones, buttons and fields at least 44 px high. Contrast was computed from the tokens: text 4.7:1 or better, field borders 3.6:1 or better. Not checked: a screen reader, and real phones other than those of the first outside winners.
