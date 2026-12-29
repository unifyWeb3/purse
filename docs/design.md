# Purse design rules

How every Purse screen looks and behaves, and why. The people, screens and copy the build started from are in [design/brief.md](design/brief.md).

Two rules stand above the others:

1. **Money facts are never decorated or guessed.** A number comes from the contract or the live price, or the screen says "unavailable".
2. **People and money first, proof one click away.** Each page answers "who, how much, what now" before it shows where the rate came from.

IBM Carbon was the rulebook for tables, forms, density and status. Purse uses none of its packages or its look.

## Two places

- **The app** is where people act: Home, Pay winners, Lock prizes, Judge, Receive and the four checks. A sidebar from 1024 px, a menu sheet below that. It is plain: one typeface, white cards on a quiet page, one button that matters.
- **Documents** are what people check: the receipt, the claim page, and every slip wherever it lies. They are printed like money and have no navigation, only a way back. The front page is printed too.
- Every page of the app starts the same way: its name as the sidebar has it, one line, and "How it works" behind a button. An explanation goes there, or it goes away.
- The plan, the measurements and the wireframes are in [design-audit.md](design-audit.md).

## The look: printed like money

A proof is a printer's word: the first impression pulled from an engraved plate. Purse pays money and proves it, so it is drawn the way banknotes and cheques are, where the decoration is there to be checked.

| Element | Rule |
| --- | --- |
| **The seal** | Drawn from what was paid. The recorded winners, amounts, destinations, prices and limits of every payment are hashed, and the hash sets every petal, strand and turn of the line work (`apps/web/src/lib/seal.ts`). The same payments always give the same seal, and one stroop more gives another. It leaves out what can still change: claims, and winners who aren't paid yet. Anyone can draw a seal for a forgery, so it only helps next to the receipt's own page, and the text says so. The real checks are listed beside it |
| **The paper** | Fine lines that hide a word, as on a cheque. "Try an altered copy" shifts the lines and the paper says VOID. That happens only there, and the text next to it says that nothing on the network changed |
| **The sealed ink** | A sealed score, drawn as banks print the inside of an envelope: lines that hide what is under them (`components/SealedInk.tsx`). Every line comes from the 64 bytes the contract keeps, so the picture holds nothing that isn't on the chain. Only for scores that are sealed |
| **The purse** | Says what the money does. Open with a receipt in it: a payment is on record. Shut: the contract refuses, or a prize still waits. On the claim page it opens when the prize is claimed. Never used as filler |
| **The ribbon** | Engine-turned line work along the top of every document and every slip, in inks that run into each other. Not in the app |
| **The slip** | White paper with an ink outline, the ribbon and a double rule under the total. **Only for what the contract has recorded**: the receipt, the example on the front page, the prize on the claim page. Estimates and forms sit on plain panels |
| **Ink** | Means act. There is one green-black button per screen, and one focus ring that reads on every ground |
| **Gold** | A prize that waits for its winner, and the step you are on |
| **Light only** | A receipt is a document. It is read on phones outdoors, forwarded and printed |

The purse is our own drawing. Its shape is described in code and engraved line by line, where a line gets thicker as the surface gets darker ([design/purse.frag](design/purse.frag)). It was rendered once to WebP at the sizes the pages use, so the browser never scales the lines into a moiré.

The colour stays in the artwork. Panels, tables, forms and buttons are plain, so a number is never decorated.

### Tokens (`apps/web/src/styles.css`)

| Kind | Values | Use |
| --- | --- | --- |
| Colour | page `#eff2ec`, sheet `#ffffff`, ink `#10231d`, muted `#51605a`, gold `#e8b93c`, ok `#1a6f38`, warn `#8a4600`, bad `#a3151c` | Status colours appear only in marks and messages |
| Inks | `#0b5f4e`, `#1f7f5c`, `#7f8a2c`, `#b98a16`, in that order | The seal and the ribbon, nothing else. Never red: a red seal is an altered copy |
| Headlines on documents | Bodoni Moda, 500 and 600. 18/26 on a small slip, 22/28 on slips, 28/34, 40/44 titles, 64/68 claim amount, 86/91 front page headline | Never in the app, never in tables. On phones 86 becomes 56, and 40 becomes 28 |
| Titles in the app | Public Sans. 28/34 the page, 22/28 a section, 18/26 a card, 40/44 in weight 300 for one sum of money on a card | The token `--display` is Public Sans inside `.app`, and Bodoni again inside a slip |
| Text | Public Sans. 14/20 help, 16/24 text and tables, 18/26 section titles and key figures | Nothing below 14 |
| Space | 4, 8, 12, 16, 24, 32, 48, 64 px, and no others | 24 inside a card (16 on phones), 32 between sections, 16 between fields, 96 between parts of the front page (64 on phones) |
| Corners | 12 px a card, 8 px a control, 2 px paper | |
| Icons | Our own, 20 px, 1.5 px line (`components/icons.tsx`) | Always beside a word |
| Buttons | 44 px high, everywhere | |

Bodoni is a typeface for engraving: its thin strokes need size, so the small optical cut (13) is used at every size to keep them visible. Public Sans was chosen for a measurable reason: its digits all have the same width, so columns of amounts line up. Both are self-hosted, 27 and 20 KB, under the [OFL](../apps/web/src/fonts/OFL.txt). A run name with letters Bodoni Moda lacks, such as Ọjà or Łódź, is set in Public Sans whole.

Contrast, computed from the tokens: text 5.0:1 or better everywhere, field borders 3.5:1 or better.

## Built around two jobs

**The organizer has one job in four steps:** list winners, check addresses, pay, share the receipt. Pay winners (the first page), Address check and Pay show those steps and which one is now. The receipt doesn't: most of its readers aren't the organizer. Each page answers one question before it lets the organizer go on:

| Step | The question it answers | What stops them |
| --- | --- | --- |
| 1 List winners | Is this exactly who I pay, and how much? | An imported list is previewed before it is added; mistakes sit on their row |
| 2 Check addresses | Can each of them receive it? | Exchange addresses and missing accounts are blocked, with a fix next to them |
| 3 Pay | What leaves my wallet, who is held, who is left out? | A price outside the limits, too little XLM, or a claim link nobody saved |
| 4 Share the receipt | Can anyone check it? | Nothing: the receipt is public and needs no wallet |

**The winner has one job and one button.** The claim page answers a stranger's questions in the order they come up: who is this from, how much, is it real money, until when, what happens when I press this, and why should I trust it. It has no organizer navigation. A wallet is a choice, never a condition.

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

- In the app: a sidebar of 248 px and at most 1056 px beside it. A page where something is put together has a second column of 360 px from 1200 px on, with the total, the one button and why it is off. Documents: 1120 px, the claim page 520 px.
- Below 760 px, form rows stack. Below 600 px, winner tables become cards with the name and the dollars on the first line: nobody scrolls sideways to see an amount or a status.
- Pages start with one `h1`, one line saying what the page is for, and on the organizer's three pages the four steps.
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

- One primary button per screen, for the step that moves the money or the task forward. It names the action and the amount: "Pay 3 winners, $100.00".
- Everything else is secondary. Text links go somewhere; text buttons are for small side actions such as Cancel.
- A disabled button always has a reason in words next to it.
- Everything that can be pressed is at least 44 px high, except a link inside a sentence.

## Status

A status is a mark with its own shape, plus a word. It never depends on colour. The words mean the same everywhere:

| Mark | Words | Meaning |
| --- | --- | --- |
| Round, tick | Ready · Paid · Claimed · Complete | Checked, or the money arrived |
| Half gold | Claim link · Waiting to be claimed | Held in the contract for a winner without a wallet |
| Triangle | Look again · Could not check · Part paid | Needs a look; nothing is lost |
| Square, cross | To fix · Blocked · Refused, nobody paid | Won't be paid until it is fixed |
| Empty circle | Not paid yet · Returned to organizer | Nothing has moved, or it went back |

A whole run is never just "Paid" while a prize waits: it says "Paid, 1 waiting to be claimed".

## Notices

- Info and success stay until the page changes. Nothing important disappears on a timer.
- An error says what happened to the money first, then what to do.
- **Unknown is not an error.** When a signed transaction isn't confirmed, the page says so, checks the network until it knows, and doesn't offer to repeat it. A reload or another tab goes on waiting.
- **A result waits for its proof.** "Paid $100.00 to 3 winners" opens once the run was read again and holds the payment. Until then the page says "Payment confirmed. Reading the run again." and the button stays off.
- **Held is not paid.** While a prize waits for its winner, the result says so: "Paid $70.00 to 2 winners, $30.00 waits for 1 more".
- **A used claim link belongs to nobody.** The page says "your prize" only when it made or connected the account that has it. If another account was first, it says that; if the link is opened later, it doesn't guess (`lib/claimant.ts`).
- **Short.** One idea per sentence, and no sentence the screen already shows. A long list goes behind "Show all".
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

- The front page moves each thing once: the headline's lines rise out of a mask (900 ms, 90 ms apart) and the sections below the fold come up 22 px as they are reached (800 ms, 80 ms apart). The hidden start state exists only under `html.js-motion`, which the page adds before its first paint after checking that the visitor hasn't asked for less motion and that the browser has `IntersectionObserver`. Without script, with reduced motion, or if anything fails, everything is simply visible. The headline starts with the top of its letters showing, so it is on screen in the first frame, and its line boxes carry padding so descenders are never cut. Largest paint was measured on the production build, five runs each way: it is the purse picture either way, and the times overlap.
- Tokens: `--ease`, `--fast` (160 ms), `--slow` (280 ms). Buttons and links change colour or press 1 px; nothing lifts, glows or loops. An estimate that changes (the total, the XLM figure) settles: the new figure rises 3 px and fades in over 240 ms. A recorded number never does.
- Motion says "still working" (a turning mark, a pulsing skeleton), or shows a receipt arriving: the paper rises and its seal is drawn once. All of it stops when the system asks for reduced motion.
- Everything works with Tab, Enter and Space, with a visible 3 px focus ring. A skip link leads to the main content. Each page has its own title and exactly one `h1`.
- Groups of radio buttons have a legend. Tables have a name and column scopes.
- A receipt prints as a document, without navigation or buttons, and with its web address, so paper can be compared with the original.

## The screens

| Screen | Its one job | Primary action |
| --- | --- | --- |
| Front page | Say what Purse does in four parts and under 330 words: the purse with a real receipt; three proofs as coupons on one sheet, each with a real piece of the product and one link; one prize seen from both sides (organizer and winner, the same figures, chosen with a tab list); what to know before using it | Open the app |
| Home | Say where this browser's prizes stand: paid, waiting to be claimed, not paid yet, and the runs and locks behind the sums. What can't be read is named, never left out silently. On a first visit there are two tiles and nothing else | Pay winners; on a first visit Be a judge |
| Pay winners | Turn a list of winners into a saved run. The list is on the left; a summary with the total stays in view on the right, and on phones as a bar at the bottom | Connect wallet, then Save run |
| Lock prizes | Two ways in: a seat on our practice jury, or a lock of your own. Then what nobody can do, and what it can't prove | Take your seat |
| A judging in secret | One slider for each entry, then one button. What was given disappears under the sealed ink, beside the judge's own numbers, which only their device has. Before sealing, a judge can check that another judge is real, because one who is keeps the scores secret. The purse stays shut until the count; then totals, places and the receipt | Seal my scores, then Count and pay |
| A lock | Say how much waits, for whom, and what is missing. The purse stays shut until the contract has paid; then the receipt comes out of it. The list to sign is a plain table: it is recorded only when it is paid | Sign these winners, then Pay the winners |
| Judge | Make a passkey and a code for the organizer | Make my judge code |
| Lock prizes for your event | Name the judges, the sum and the days, and show what leaves the wallet | Lock $X |
| Check a rate | Give the rate behind any XLM payment, next to the market at that minute, and never call a difference a mistake. No seal and no slip: nothing here is recorded by the contract | Check the rate |
| Address check | Say whether one pasted address can receive a prize, without a wallet | Check address |
| Pay (after the address check) | Winners on the left; on the right a summary that stays in view (dollars paid, XLM leaving the wallet, held for claim links, fee, rate) and the one button. Each row follows the real payment: checking, ready, paying (before the wallet signs), confirming (after), paid or held. One payment is one transaction, so its rows move together. The result says what was paid and what is still to pay, then what to do next | Pay N winners, $ |
| Receipt | Prove who got what, and the rate behind it. The total paid comes first, in the large figure, with the XLM under it | none; Copy link, CSV, Print |
| Claim | Get the prize to a winner, with a passkey or into a wallet they have. Before it is paid, let them name an address instead | Claim my prize, then Send with passkey |
| Receive | The winner's own front door: open a claim link, watch an address for prizes, or ask an organizer with a link | Open my prize |
| Add funds | What the organizer's wallet still needs for one run, for the organizer or a sponsor. It watches the balance and says when it is enough | Open in a wallet app, then Go on to pay |
| Proof | Let anyone try to cheat. Every cheat runs beside its honest version, so a refusal means something, and each says whether the contract or only this site stops it | Try all seven |

The demo is not a separate design. It is the same four steps with a test organizer, so what a visitor learns there is what they use for their own list.
