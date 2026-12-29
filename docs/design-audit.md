# Design audit and plan, 29 December 2026

Purse worked, but it looked like a website with tools bolted on. This is what was measured, what was decided, and what each page should become. The rules that stay are in [design.md](design.md).

## The brief

**Who.** An organizer with a list of winners and a deadline. A judge on a phone. A winner who was sent a link. Somebody who wants to check a number.

**What they do today.** A spreadsheet, one transfer at a time, and a rate nobody wrote down.

**What must change on screen.** An organizer who opens Purse sees where their prizes stand and what to press next, in one look. A person who checks sees a printed document, not an app.

**The path of a hackathon judge, two minutes.** Front page, "Be a judge for a minute", a seat on a jury, three sealed scores, one press, a receipt. Or: "Open the app", "Try the demo", a receipt.

**Not wanted.** Decoration, statistics about ourselves, a feature because there is room, a sentence the screen already shows.

## What we learned from Gloam

Studied at 1440 and 390 px: front page, app home, payroll, disclose, verify.

| It does | We take | We leave |
| --- | --- | --- |
| Front page and app are two places. The front page has five links and one button | Yes. Four links and "Open app" | |
| A 248 px sidebar grouped by job, 40 px rows, 18 px icons, settings and sign-in pinned below | The structure. 20 px icons, 44 px rows, because a 40 px row is small for a thumb | Its pill-shaped rows and grey palette |
| Home answers "where do I stand?" with one large card that holds the three main actions | Yes | A chart: we have nothing honest to draw |
| Title, one line and "How it works" on every page | Yes, as one component | |
| The working page has a column with the total, the one button and why it is off | We had this. It becomes the rule | |
| Large thin numerals for money | Yes, in the app | On documents. Ours are engraved |
| A bar with five tabs on phones | No: our working pages already keep the total and the button at the bottom, and two bars are one too many. A menu sheet instead | |

## What was measured

17 pages at 1440, 1024, 768 and 390 px, on the build of 29 December. Screenshots were kept outside the repository.

| Finding | Severity | Fix |
| --- | --- | --- |
| At 768 px every page with navigation scrolls 225 px sideways: seven links don't fit in the header | High | The sidebar, and a menu below 1024 px |
| The front page has 861 words and is 4,389 px tall (7,977 on a phone). It has seven sections and three explain the same payment | High | Four sections, under 330 words |
| Organizer tools and marketing share one header, so nobody can tell where the product begins | High | Two places |
| Nothing says where an organizer stands. "Your runs" sits below the form for a new one | High | Home |
| 18 different text sizes and line heights, among them 13, 15, 20, 26, 30 and 34 px | Medium | Seven sizes |
| 79 paddings, gaps and corners outside the scale; corners of 2, 4, 6 and 12 px | Medium | Eight distances, three corners |
| Buttons 36, 44 and 52 px high | Medium | 44 px |
| Page heads differ: some have a back link, some steps, some a drawing, some a paragraph of four lines | Medium | One head |
| "Address check" is called that in the menu, and "Can this address receive a prize?" on its page. "Check a rate" opens "Which rate did you get?" | Medium | The menu's words are the page's title |
| The proof page has 1,048 words | Medium | Each cheat in two lines, details on request |
| The demo's first screen has no main button, only small ones | Low | One main button |
| Found nothing wrong: contrast and roles (axe, 0 findings on 17 pages), focus rings, skip link, one `h1` a page, no sideways scrolling at 1440, 1024 and 390 | | Keep it |

## The system

**Space.** 4, 8, 12, 16, 24, 32, 48, 64. A card's padding is 24 (16 on a phone), sections stand 32 apart, fields 16.

**Corners.** 12 for a card, 8 for a control, 2 for paper.

**Lines.** One: 1 px `--line`. Paper has ink.

**Type.**

| Size | For |
| --- | --- |
| 14/20 | Labels, hints, table heads |
| 16/24 | Everything that is read |
| 18/26 | A card's title, a lead |
| 22/28 | A section's title |
| 28/34 | A page's title |
| 40/44, weight 300 | Money, one per card |
| 64/68 and the hero | Documents and the front page only, in Bodoni |

The app is set in Public Sans with tabular figures. Inside `.app` the token `--display` is Public Sans; a `.slip` sets it back to Bodoni, so paper stays paper wherever it lies.

**Buttons.** 44 px. One `.primary` on a screen. The label is the verb and the object: "Pay 3 winners".

**Icons.** Drawn for this app in `components/icons.tsx`: 20 px, 1.5 px line, round ends, always beside a word. No package was added.

**Page head.** `components/PageHead.tsx`: title, one line, "How it works". The explanation that used to stand on the page goes into that dialog, or goes away.

## The places

```
Front page  /                      its own short header
App         /app /new /run/:id/* /lock /lock/new /lock/:id /judge /receive /rate /address /proof /demo /reply/*
Documents   /r/:id  /c/*           no navigation; "Back to Purse"
```

No address changes, and none is redirected. `/app` is the only new one.

### App, 1024 px and wider

```
┌──────────────┬───────────────────────────────────────────────────────────────┐
│ ◗ Purse      │  Pay winners                                 (?) How it works │
│              │  Type or paste the winners. Saving pays nobody.               │
│ ⌂ Home       │                                                               │
│              │  ┌─────────────────────────────────┐  ┌────────────────────┐  │
│ Prizes       │  │ What are the prizes for?        │  │ Prizes in total    │  │
│ ▭ Pay winners│  │ [___________________________]   │  │ $120.00            │  │
│ ▣ Lock prizes│  │                                 │  │ Winners          4 │  │
│ ≡ Judge      │  │ Winners           + from a list │  │ At today's price … │  │
│              │  │ …                               │  │ [ Save 4 winners ] │  │
│ Winners      │  │                                 │  │ why it is off      │  │
│ ↓ Receive    │  └─────────────────────────────────┘  └────────────────────┘  │
│              │                                                               │
│ Check        │                                                               │
│ ↗ Check a rate                                                               │
│ ⌖ Address check                                                              │
│ ◇ Proof      │                                                               │
│ ▤ Example receipt                                                            │
│              │                                                               │
│ ─────────    │                                                               │
│ ▭ Connect wallet  (or GAUT…UVKG, 9,812 XLM)                                  │
│ ◍ Testnet    │                                                               │
│ ▥ Docs       │  Test money only. Contract CD2Z…Z73W. Licences                │
└──────────────┴───────────────────────────────────────────────────────────────┘
   248 px        at most 1056 px, 32 px around it
```

### App on a phone or tablet

```
┌───────────────────────────┐     the sheet: the same list as the sidebar,
│ ◗ Purse   Testnet  ≡ Menu │     over the page, closed by a link, Escape,
├───────────────────────────┤     the cross or a tap beside it
│ Pay winners               │
│ Type or paste the …       │
│ (?) How it works          │
│ …                         │
├───────────────────────────┤
│ $120.00   [Save 4 winners]│     only on pages with a summary, as today
└───────────────────────────┘
```

### Home

```
Home                                                          (?) How it works
The prizes you made in this browser, and what they wait for.

┌ Your prizes ──────────────────────────────────┐  ┌ XLM right now ─────────┐
│ Paid            Waiting to be claimed  Not paid│  │ $0.1163                │
│ $420.00         $30.00                 $75.00 │  │ the midpoint           │
│                                               │  │ Reflector  $0.1164  2 m│
│ [Pay winners]  Lock prizes   Receive          │  │ RedStone   $0.1162  4 h│
└───────────────────────────────────────────────┘  └────────────────────────┘
┌ Your runs ────────────────────────────────────┐
│ Spring Hackathon   $120.00  ◐ 1 waiting  26 Dec│   a row opens the receipt, or the payment that is still open
└───────────────────────────────────────────────┘
┌ Your locks ───────────────────────────────────┐   only when this browser made one or judged one
│ Lagos demo day     $100.00  ● Paid       29 Dec│
└───────────────────────────────────────────────┘

Nothing made here yet: two tiles and nothing else.
┌ Be a judge ──────────────┐ ┌ Try the demo ─────────────┐
│ Score three projects …   │ │ Pay $100.00 to four …     │
└──────────────────────────┘ └───────────────────────────┘
```

### Front page

```
◗ Purse        Be a judge   Receive a prize   Check a rate   Proof   [Open app]

Prize money            [the purse with a real receipt]
with public proof
one sentence
[Open the app]  Be a judge for a minute →

1  Three proofs: the money was there, the scores chose the winners, the rate was the market's
2  One prize from both sides (organizer / winner), the same real payment
3  Before you use it: cost, who holds the money, what is public, testnet
```

### Documents

```
~~~~ ribbon ~~~~
◗ Purse                                                         Back to Purse
the slip
```

## What each page says and loses

| Page | Title | One line | Goes |
| --- | --- | --- | --- |
| /new | Pay winners | Type or paste the winners and their prizes in dollars. Saving pays nobody. | Back link; "Your runs" (now on Home) |
| /run/:id/check, pay | Check addresses; Pay winners | | Words that repeat the steps |
| /lock | Lock prizes | Lock the money, let judges score in secret, pay the highest totals. | The four-line lead, the second explanation; "how" goes into the dialog |
| /lock/new | Lock prizes for your event | | |
| /judge | Judge | Make the code an organizer needs from you. | |
| /receive | Receive | Open a prize link, or watch your address. | "How a winner gets paid" goes into the dialog; the drawing |
| /rate | Check a rate | See the rate behind any XLM payment, next to the market at that minute. | |
| /address | Address check | See if an address can receive a prize before you pay it. | |
| /proof | Proof | Seven ways to cheat Purse. Try them. | Two thirds of the words |
| / | | | Four steps, live prices, "Priced in dollars", the altered copy (on every receipt already) |

## What came out

Measured the same way on the evening of 29 December, 21 pages at 1440, 1024, 768, 390 and 320 px.

| | Before | After |
| --- | --- | --- |
| Words on the front page | 861 | 325 |
| Words on the proof page | 1,048 | about 460 at rest |
| Sideways scrolling at 768 px | every page with navigation, 225 px | none, also at 320 px |
| Text sizes and line heights | 18 | 7, and they follow the size a person chose in their browser |
| Values off the scale in the stylesheets | 79 | only the positions of drawings and the front page's headline |
| Button heights | 36, 44 and 52 px | 44 px |
| Findings of the automated accessibility check | 0 | 0 |

**Deleted from the front page:** the four steps, the live prices, "Priced in dollars", the altered copy (it is on every receipt), five links in the hero. **From the app:** the back links, "Your runs" under the form for a new run, the drawings on Receive and Proof, "How a winner gets paid" and the lock's long explanation (both behind "How it works" now), the notes about which wallet to use (same place), the boxes that said "not tried yet", the second mark on the judge's code, other judges' marks on a lock.

**An audit by a fresh pair of eyes** then followed four journeys, with the network cut off, the keyboard only, doubled text and a printer. It found one major and sixteen smaller things, among them that the example receipt told every visitor a reload had forgotten their claim link. All but one are fixed: "Be a judge" still leads to a page called "Lock prizes", where a card of that name is the first thing.

**Not tested:** a screen reader, and browsers other than Chromium on this build.
