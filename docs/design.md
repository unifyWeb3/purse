# Purse design rules

How every Purse screen looks and behaves. The people, screens and copy are in [design/brief.md](design/brief.md). IBM Carbon was the reference for spacing, type, tables, forms and status; Purse uses none of its packages, and keeps its own look: dark, quiet, one amber accent, numbers first.

The one rule above the others: **money facts are never decorated or guessed.** A number comes from the contract or the live price, or the screen says "unavailable".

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
- Every page starts with a way back, the title, then one line saying what the page is for.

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
- What was typed survives a reload of the tab. Claim links and keys do not: they are never stored.

## Buttons

- One primary button per screen, for the step that moves the money or the task forward. It names the action and the amount: "Pay 3 winners — $300.00".
- Everything else is secondary. Text links are for going somewhere, not for doing something.
- A disabled button always has a reason in words next to it.
- Touch targets are at least 44 px on phones.

## Status

A status is a coloured mark plus a word, never colour alone. The words are the same everywhere:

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
- A skip link leads to the main content, and each page has its own title.
- Groups of radio buttons have a legend. Tables have a name and column scopes.
- Motion stops when the system asks for reduced motion.
- Known gap: the wallet list comes from Stellar Wallets Kit and can't be reached with the keyboard.

## The five screens

| Screen | Its one job | Primary action |
| --- | --- | --- |
| Landing | Show a real paid run and let anyone try one | Try a fresh demo run |
| New run | Turn a list of winners into a saved run | Save run |
| Pay (after the address check) | Show exactly what leaves the wallet, then pay | Pay N winners — $ |
| Receipt | Prove the rate and every payment | none; Copy link |
| Claim | Get the prize to a winner with no wallet | Create a passkey & claim |
