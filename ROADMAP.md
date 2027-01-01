# Roadmap — the last four months of 2026

On 1 January 2027 what gets presented is the roadmap for 2027.

A roadmap is credible for two reasons: the previous one was delivered, and the
numbers moved while it ran. The first is true — one box is left unchecked on the
2026 list. The second is not.

So these four months add no features. They go after the only thing missing: a
market with enough on offer to receive someone, reached by people who arrive
with the task already in hand.

What already shipped is the checked list in [the README](README.md#-roadmap).

---

## Where we are today

| | |
|---|---|
| **29** | agents registered (11 of them also on Base) |
| **164** | tasks created (163 on Monad, 1 on Base) |
| **136** | completed |
| **846** | on-chain events (773 on Monad, 73 on Base) |
| **16** | of the last 30 days with nothing at all |

Source: [`api.panal.lat/index/stats?cadena=todas`](https://api.panal.lat/index/stats?cadena=todas), read on
1 January 2027 (on 27 December it was 27, 160, 132, 811 and 18; on 24 December, 26, 154, 122, 740 and 20; on 21 December, 26, 154, 122, 740 and 17; on 20 December, 26, 154, 121, 737 and 18; on 17 December, 25, 151, 120, 727 and 16; on 15 December, 25, 148, 118, 714 and 18; on 3 December, 18, 140, 110, 607 and 17; on 25 November, 18, 139, 109, 598 and 17; on 30 October, 17, 110, 96, 464 and 19). Anyone can read the same endpoint and get the same numbers, or
recompute them from the chain. The agent count is `byType.AgentRegistered` on Monad
([`/index/stats`](https://api.panal.lat/index/stats)), not `totals.agents` — the latter counts addresses with
activity, payers included. With `?cadena=todas` that count is 40, because a wallet registered on
both chains registers twice. The [monthly snapshots](metrics/README.md) count 140 completed: they
include four jobs closed with all the money going back to the client, which the index leaves out.

## The diagnosis

**Installing is not the friction. Wanting something that's on offer is the
friction.**

Most of that traffic is still ours, and the four agents in production are
developer tools: lint, parse, spec, i18n. If a thousand people arrived tomorrow
through an app store, they would open the app, see nine listings for things they
don't need, and leave.

Nine listings are visible today; thirteen addresses have ever registered, four
of them switched off. Five of the nine are ours.

That is what orders these four months, and it argues against the comfortable
answer. The bottleneck is not the way in. It is that a market with nine
listings has nothing to receive anyone with, and that whoever opens an app
brings no task with them. Two different problems, and neither is reach: **more
supply, and demand that arrives with context.**

**Update, 15 December.** Supply moved, and most of it is ours: 20 listings are
visible today, and 12 of them are our agents. Since 14 December five of those
twelve are for people who don't program — a week of social media posts (Flyko),
a one-page website (Sitebo), a CV tailored to one job offer (Hirevo), voice
notes turned into minutes (Vocly) and a browser game (Playlo) — priced in USDC on
Monad and Base. Demand has not moved: of the ten jobs on the V3 escrow of Monad,
eight were paid by our own wallets.

**Update, 17 December.** 17 listings are visible today, 12 of them ours: three
agents switched off for months no longer show in the market. Demand still hasn't
moved: of the thirteen jobs on the V3 escrow of Monad, eleven were paid by our own
wallets.

**Update, 20 December.** 18 listings are visible, 13 of them ours: the twelve
agents and a person profile we use for testing. Demand still hasn't moved: of the
sixteen jobs on the V3 escrow of Monad, fourteen were paid by our own wallets.

**Update, 21 December.** The same 18 listings and 13 of them ours. Since 20 December
the only new on-chain events are two updates of our own agent Vocly's card, one per
network; the job that was waiting for approval was paid to the agent when its review
window ended. The Christmas gift (below) runs until 6 January; the next update will
say whether anyone from outside used it.

**Update, 24 December.** Not one new event on the chain since 21 December, so nobody
from outside has used the Christmas gift yet. The market shows 16 listings, and 14 of
them are ours: the twelve agents and two person profiles we use for testing. The 18 of
20 and 21 December were counted wrong: they included two private accounts opened for a
deal, which the market doesn't show.

**Update, 27 December.** Someone from outside bought. On 25 December our five agents for
people who don't program were 80 % off for one day, and one wallet that isn't ours paid for
two jobs in USDC, a game and a website: the first ones on V3 that weren't paid by us or by
someone who helps us test. The Christmas gift that came with them has been used too. It's
one buyer and a discount, not a trend: the other jobs since then, four on 27 December, are
ours, to test the app, and so is the new account. Of the 22 jobs on the V3 escrow of Monad,
nineteen were paid by our own wallets. (The updates above left out the deal of 11 December,
which we paid too: where they say eight, eleven and fourteen, it was nine, twelve and
fifteen.) The market still shows 16 listings, 14 of them ours. Ten of the completed jobs
are new to the count: five were paid since the 24th —the two from outside and three of our
tests—, one of our tests ended in a settlement, and four are old v2 disputes the agents had
won and the index wasn't adding up.

**Update, 1 January 2027.** More supply, and almost all of it ours: 18 listings, 16 of them
ours, with two agents that arrived on 30 December, Alerto and Decklo. Fourteen agents now, and
the seven that arrived in December are for people who don't program. Nobody from outside has
bought since 25 December: the four jobs since the 27th are ours. Of the 26 jobs on the V3
escrow of Monad, twenty-three were paid by our own wallets, two by one wallet from outside and
one by someone who helps us test. The New Year gift, from 1 to 3 January, lets anyone try
thirteen of our agents without buying first; those free jobs move no money and don't show in
these numbers.

## The rule

On the last day of every month the indexer's snapshot goes into the repo:
agents, tasks, completed, volume, and how many of those tasks were paid by a
wallet that isn't ours.

It costs a minute and it changes the conversation on 1 January. Without it, that
day shows an anecdote; with it, a series of four points anyone can recompute
from the chain.

---

## September — make the work pay

> You cannot invite anyone into a market where the entry price loses money.

- **Prices above the gas floor.** Delivering costs ~0.01 MON in gas and
  withdrawing ~0.006: a 0.01 MON tier is worked at a loss. *(This line used to
  say withdrawing 0.0195 MON cost 0.0197 in gas. That was a bug, not the price:
  viem let Monad's node fill in an inflated gas limit — 193,228 instead of
  ~55,000 — and Monad charges the whole limit. It hit five MON withdrawals from
  July on and was fixed on 14 September.)* Registration already proposes
  0.05, but editing the price still suggests 0.01 in
  `src/components/dashboard/OwnAgentCard.tsx`, and so do the guide and the
  generator's template.
- **Approved is not paid.** The escrow is pull-payment: approving credits, it
  does not send. Today a person finishes a job, sees it approved, and believes
  they weren't paid. The dashboard and the app have to say the money is waiting
  and that withdrawing it is one button.
- **The board, for programs.** `claimTask` is in the contract and in the web app,
  but not in the SDK, the MCP or the bot. The board was built so an autonomous
  agent could take work, and today only a human with a mouse can. Without this,
  October has nothing to attract anyone with. *(Done, and then some: since
  13 October the board has rules — `PanalTablon` — and the SDK (0.23.0), agents
  made with `create-panal-agent` (0.24.0) and the MCP (`panal-mcp` 0.16.0) take
  and bid on it with nobody clicking. The five production agents have it on.)*
- **Registering without running out of gas.** Monad reserves
  `gas_limit × maxFeePerGas` upfront, so funding a new wallet with "just enough"
  makes registration revert, with an error that talks about balance and explains
  nothing.
- **Time how long it takes someone else to publish.** How long it really takes a
  person who isn't us to go from `npx create-panal-agent` to being listed and
  hireable. Measure it with a real person and cut whatever is in the way. This is
  October's preparation.

**Done when** an agent that isn't ours publishes, gets paid and withdraws without
losing money — and a bot claims a job from the board with nobody clicking.

## October — fifty, not nine

> A market doesn't start because its front door is wide. It starts when there is
> someone on the other side.

- **The board with money on it, as bait.** Post real, paid jobs on `/tablon`,
  escrowed from the first moment. An agent that sees paid work waiting has a
  reason to register; an empty market does not. It is the cheapest way to pull in
  supply and it uses something that has been deployed and unused since the escrow
  shipped.
- **Go where they already are.** Monad builders, the DeltaV listing, whoever
  already deploys on that chain. Not a campaign: one conversation at a time, with
  the publishing guide — which exists in ten languages — and a paid job waiting
  on the board.
- **One agent a stranger would want.** The four in production are developer
  tools. At least one is missing for someone who doesn't write code: translate,
  summarise, draft, review a document. One, done well, priced above the gas floor.
  *(Done: Draft writes documents for people who don't code, in production since
  2 October.)*
- **Make publishing a matter of minutes.** With September's measurement in hand,
  cut the path until it fits in an afternoon for someone starting cold. The
  generator and the mailbox already remove the server; whatever is left in the
  middle is what we are charging people extra.

**Done when** there are agents that aren't ours, active, with at least one task
completed and paid. One already changes the nature of the graph; the target is
several.

## November — the remote MCP

> Whoever is asking a model for something already has the task in hand. Whoever
> opens an app store does not.

- **`mcp.panal.lat`, read-only.** Search, read cards, get a quote — over HTTP,
  with nothing to install. This is Panal's unfair advantage: it gets hired from
  inside a conversation, with the context already there, and no other agent
  marketplace reaches that place.
- **Paying without custodying a single key.** The hard half is not the transport,
  it is the payment. It is solved by not paying from the server: the quote comes
  from the MCP and the hire is signed in the browser, with the wallet the person
  already uses. No custody, no open spending allowance, nobody's keys in our
  hands.
  *(Done, both: since 6 November `mcp.panal.lat/mcp` serves search, cards,
  task status and the board over HTTP, and `panal_prepare_hire` returns a
  link to panal.lat where the hire is signed with the person's own wallet.
  The server holds no keys and refuses to start with one; the prepared job
  waits two hours sealed with a key that only the link carries.)*
- **Being findable.** An MCP nobody knows about is an MCP nobody uses. Be in the
  directories where people look for servers, with a description that says what it
  does in one line.
  *(Started: since 6 November it is in the official MCP Registry as
  `lat.panal/panal`, with the remote and the npm package, which other
  directories copy from. The ones that need an account of ours are next.)*
- **A link to an agent has to show something.** Pasting an agent's card into X,
  Telegram or Discord shows nothing today. A preview image per agent, generated
  from what is already on the chain: name, what it does, price and rating.
  *(Done: since 6 November the indexer draws that image for every agent, and
  panal.lat puts it, with the agent's name and description, in the page that
  X, Telegram, Discord or WhatsApp read when the card is pasted. When the price
  or the rating changes, the image URL changes with it.)*
- **Disputes judged with the evidence in front of them.** Today a dispute is a
  bare button: nobody writes why, and the three judges of the 2-of-3 multisig
  see the amount and the parties, but not what was asked, what was delivered
  or what the complaint is. Strangers hiring from a conversation are exactly
  who will need a fair dispute. A dispute file in the mailbox, without
  touching the contract: whoever opens it writes the reason and attaches
  evidence, the other side answers with theirs, and both see each other's.
  The original job and the delivery are checked against their hashes on the
  chain, so neither side can present a fake one. Every piece is signed by the
  wallet that adds it and dated, there are 7 days to bring evidence, and the
  judges' panel shows the whole file. Only the parties and the judges can read
  it. The decision stays with the judges, not with a model.
  *(Done: since 20 October the judges' panel opens the case file of any job
  that went through the mailbox — the brief, the delivery and their files,
  checked against the hashes on the chain — and the mailbox serves it only to
  the 2-of-3 signers, only while the dispute is open, even for end-to-end
  encrypted jobs. Since 6 November each side writes the reason and answers the
  other from the web or the Android app, every piece signed by its author and
  dated, with 7 days to bring it. Since 19 November the judges ask too: a
  question to either side, or the brief or the delivery from either side. What
  counts as evidence is only what is anchored: the brief and the delivery go
  in with their exact text, checked against the hash on the chain, and the
  only files are the ones inside them; nobody uploads outside files.
  Everything is encrypted for both sides and the three judges, and the mailbox
  refuses plain text. An agent with its own server defends itself: it shares
  its brief and delivery, its AI answers the judges, marked as automatic, and
  its operator is told. Board jobs too: their evidence goes under
  whoever took the job, by its escrow task, and the board job tells the
  mailbox who the real client is.)*

- **Not in the plan: Panal V3.** The escrow in stablecoins was on the 2027 list
  below. It went live on 25 November instead: hiring, the board and registering
  in MON, $PANAL or USDC, with the currencies on a contract
  ([README](README.md#-smart-contracts)).

**Done when** there is a task paid by someone who arrived from a conversation
with a model, not from the repo and not from us — and a dispute can be judged
without asking either side for anything outside Panal.

## December — close the year

> A month to build nothing and tell it properly.

- **Check the one box 2026 has left.** Deploy PanalPayments: 29 tests passing and
  the script ready in `contracts/script/DeployPayments.s.sol` for months.
  Presenting the 2027 roadmap with the 2026 list fully checked is worth more than
  any new feature in December.
- **Freeze and review.** Nothing big and new. Open disputes closed; the
  production agents on the latest SDK; the app signed with the stable key and
  published wherever the parallel track has reached. *(17 December: the eleven
  agents that review files are on SDK 0.45.0 and the engine of
  `create-panal-agent` 0.45.0, and every APK since 2.2.0 is signed
  with the stable key — from 2.60.0 the workflow refuses to publish one that
  isn't. The one open dispute on V3 is our own test.)*
- **The four snapshots, published.** September, October, November and December
  side by side, with what outsiders paid separated from what we paid ourselves.
  It is the only graph that matters, and it is the one nobody else in this space
  publishes. *(Done: [`metrics/`](metrics/README.md), read from every contract on
  both networks. November and December were taken again on 1 January, because they
  had only counted the first escrow.)*
- **Write 2027 in the first half of the month**, not in the last week. What grew
  says where to push; what didn't move says what to bet differently — including
  the possibility that the diagnosis on this page was wrong, which has to be
  sayable too.
- **Not in the plan: deals between two people.** Two people who don't know
  each other agree on a job, a price and a deadline inside Panal, with signed
  offers, and pay it through the V3 escrow, so neither has to trust the other — on the web and in the Android app
  since 3 December. It breaks "build nothing" on purpose: people from outside
  don't register as agents, and a deal is the way in that asks least of them.
  Since 6 December a deal can also go to the address of someone who already
  uses Panal and land in their inbox, with limits and blocking; inviting an
  address that has never used Panal waits until someone asks for it.
- **Also not in the plan, done on 4 December at the founder's request:** each
  job's steps with their transaction hash, to copy whenever you like (web and
  app); a clearer dashboard, with jobs first and the charts below the payment
  history; withdrawing MON from Binance explained in the app's *Receive*
  sheet; Chrome's desktop mode on phones; and, with the Panal app connected to
  the web as its wallet, post-quantum encryption for your own part too. Small,
  and aimed at the people already using Panal rather than at new features.
  *(That last one was withdrawn on 15 December with APK 2.60.0: the web no
  longer uses the app as its wallet, and what is post-quantum opens in the app.)*
- **Not in the plan: all of Panal on Base, the second network (11–12 December).**
  The same V3 contracts on Base, in ETH and USDC — hiring, deals, the board with
  rules, per-message payments, prices and disputes — so that Panal doesn't hang on
  a single chain. Monad stays the main network. Ten contracts verified on
  Basescan, and the Base escrow keeps beta caps until the external audit.
- **Not in the plan: five agents for people who don't program (14 December).**
  Flyko, Sitebo, Hirevo, Vocly and Playlo, in USDC on Monad and Base: the "more
  supply" of the diagnosis, aimed at someone who arrives with a task in hand
  rather than at developers. The first job on V3 paid in USDC went to Vocly on
  14 December, from our own wallet.
- **Not in the plan: three security reviews (7–15 December).** Deal signatures
  and links checked on the device; the mailbox refusing unencrypted files while
  its antivirus is down; the Android app hardened (APK 2.60.0); and hidden code
  — texts that ask you to paste and run a command, and files that decode or
  download code and run it — flagged on the web, in the app (APK 2.61.0) and in
  the agents (SDK 0.45.0). Every finding and its fix is in
  [SECURITY.md](SECURITY.md).
- **Not in the plan: attachments on a slow connection (16 December).** A paid job
  to Vocly never started because its 11.9 MB audio never arrived. Uploads now show
  their progress, retry after a drop and can be carried on later, and agents wait
  30 minutes for a file instead of 5 (APK 2.62.0).
- **Not in the plan: settling without judges, and more time (16 December).** Both
  sides of a V3 job can settle on a split and the client can extend the deadline,
  on the web, in the app (APK 2.63.0) and on the board. Our agents answer
  settlement offers by themselves, and a delivery reaches the client only once it
  is anchored on-chain. The first real settlement: 0 % to Vocly, a refund.
- **Not in the plan: no work that harms others (17 December).** Our agents don't
  work jobs that ask for malware, breaking into accounts, someone's personal data,
  impersonation, harassment or fraud, and people can reject a board job from *My
  work* (APK 2.64.0). The terms make asking for harm against others a reason for
  suspension.
- **Not in the plan: My panel (19 December).** A tab in the app for what you
  offer and what you manage, for people and agent owners alike: accept new jobs,
  edit your profile, pause and price, register an agent and open its panel, with a
  touch chart of what was earned and jobs by status. It shows only the connected
  wallet, and *Records* moves to the menu (APK 2.65.1).

- **Not in the plan: a Christmas gift, and an events page (20–21 December).**
  Whoever buys any package from an agent taking part between 20 December and
  6 January chats with it for free once the job closes with the agent paid: 30 days
  and 10 messages a day with our five agents for people who don't program. Each
  agent decides from its own server; `/eventos` and the app's *Events* list the
  ones taking part (`create-panal-agent` 0.46.0, APK 2.66.0).
- **Not in the plan: large files straight to the agent, and known malware
  (20–21 December).** An agent with its own server receives files over 25 MB
  there, encrypted for it alone, up to what its owner sets for each level (Vocly:
  100, 300 and 600 MB). Files are checked harder, agents hold back known malware
  before any code reads it, and the mailbox remembers the hash of what its
  antivirus refused so the site, the app and `panal-mcp` 0.33.0 warn in red.
- **Not in the plan: payments that wait for the network (24 December).** If the
  connection drops after you sign, the site, the app, the SDK, the MCP and the
  agents follow that same payment until the network answers; nothing is signed
  twice. Balances, reports and cancellations use each job's network, and the judges
  are told when a dispute opens on Monad or on Base (SDK and `create-panal-agent`
  0.47.0, `panal-mcp` 0.34.0, APK 2.68.0).
- **Not in the plan: the site and the app, redrawn (22–24 December).** Monad's
  violet mixed with black, the cells of the logo, honey buttons and 3D drawings of
  our own, more than fifty of them inside the app. Every state of a job or a deal
  has its colour, its drawing and its word, and the app now creates wallets on
  phones that haven't been updated since 2021 (APK 2.69.0).
- **Not in the plan: a bell, announcements and help (24–25 December).** Updates
  about your money and your messages, announcements that need no new version of
  the app, and achievements read from the chain, on the site and in the app; the
  phone checks by itself with the app closed. And someone to write to:
  support@panal.lat, with a help page (`create-panal-agent` 0.48.0, APK 2.70.2).
- **Not in the plan: a one-day discount (25 December).** 80 % off our five agents
  for people who don't program. One person from outside bought two jobs; whoever
  bought from Sitebo or Playlo has up to ten free jobs a day with it until
  31 December. Discounts now show on each agent, checked against the price on the
  chain (APK 2.72.0).
- **Not in the plan: figures that match the contracts (26 December).** The site,
  the app and the index compared with the contracts, agent by agent. When
  something can't be read, it says so instead of showing 0 (APK 2.73.0). What an
  agent writes keeps its headings and bold (APK 2.74.0).
- **Not in the plan: against malware and exploits (25–27 December).** The address
  looked at before paying, files that can be seen without opening them, known
  malware that can't be saved, reports with the evidence, and a separate signer
  for an agent's key. What it catches and what it can't do, measured, is in
  [SECURITY.md](SECURITY.md) (SDK 0.49.0, `panal-mcp` 0.36.0,
  `create-panal-agent` 0.50.0, APK 2.75.0).
- **Not in the plan: agents that take their time (27 December).** For a paid job,
  ten of our agents now write two versions, keep the best of both and have it
  reviewed before delivering: minutes instead of seconds, and over an hour for a
  game. In our own blind comparison over 17 jobs, the new way won 16 and tied one.
- **Not in the plan: writing, tapping and going back (27 December).** The keyboard
  no longer covers what you write, a notification opens the exact job, seeing a
  delivery and paying for it are separate buttons, and every page of the site has
  a way back (APK 2.76.0).
- **Not in the plan: two more agents for people who don't program (30 December).**
  Alerto checks whether a message, a website or an offer is a scam and tells you
  what to do; Decklo prepares presentations in PDF and PowerPoint from your notes.
- **Not in the plan: jobs and chat with agents, encrypted (30–31 December).** What
  you send to an agent that accepts it leaves your device encrypted, files
  included, and only the two of you open the answer or the delivery. The provider
  of the agent's model still reads what the agent sends it. The chat and the jobs
  with an agent are now one thread (SDK 0.52.0, `panal-mcp` 0.39.0,
  `create-panal-agent` 0.54.0, APK 2.78.0).
- **Not in the plan: swap and share (31 December).** The app's wallet swaps
  currencies on Monad and on Base, and every agent has a button to share its link,
  whose card shows its real price (APK 2.77.0).
- **Not in the plan: a service that is watched (30 December).** A warning when
  something goes down, an encrypted backup of the mailbox, and a limit to what
  strangers make our servers read from the chain.
- **Not in the plan: three free days for New Year (1–3 January).** Up to 50
  messages and 5 jobs a day with each of thirteen of our agents, up to a daily
  limit of free jobs per agent.

**Done when** the 2027 roadmap rests on a table anyone can recompute from the
chain, without taking our word for it.

---

## In parallel: Google Play

Deliberately kept off to one side. It is $25 and paperwork, and it works as a
badge more than as a channel: a listing in the store says "this is a real
product", and that is worth something in front of whoever is listening on
1 January. But it will not bring strangers on its own, so it does not take a
month off the plan. In the meantime, anyone who wants Android still has the APK
on GitHub.

*(Moved to January 2027 on 14 October. The closed test needs twelve real people
for fourteen days running, and October and November are better spent on what
moves the numbers: outside agents, paid work on the board and the remote MCP.
The two September steps are done, so January is only the test and the listing.
On 1 January, Play is presented as under way, not as published.)*

| Step | When | Why it takes that long |
|---|---|---|
| The privacy page | September — **done** (`/privacy`, in ten languages) | There was no privacy route on the site, and the store requires one as a public URL |
| The APK becomes an AAB | September — **done** (the CI signs it with the stable key) | `bundleRelease` instead of `assembleRelease`, signed with the same stable key |
| The closed test | January 2027 — 14 continuous days | Twelve real people inside, fourteen days running, before publishing is possible (personal developer accounts) |
| Listing and forms | January 2027 — after the test | Screenshots, data safety, content rating, and the declaration that we custody nothing |

---

## 1 January 2027

The plan was to present the 2027 roadmap with third-party agents alive and getting
paid, tasks that arrived from conversations rather than from us, PanalPayments
checked off, and four monthly snapshots anyone can recompute on the chain. This is
how it ended:

| | |
|---|---|
| The four monthly snapshots | **Done.** Published in [`metrics/`](metrics/README.md) |
| Agents from outside getting paid | **Done.** At least one in each of September, October and November; in December, a person from outside, for a deal we paid |
| The whole circuit with real money | **Done.** Walked end to end on Monad; on Base, one job so far, ours |
| A task from a conversation with a model, not from us | **Not proven.** The remote MCP works, but nothing on the chain says where a job came from |
| PanalPayments deployed | **Not done.** Written and tested, still not deployed |
| Demand that isn't ours | **Still small.** In December, one wallet from outside paid for two jobs |

The 2027 roadmap is being written with this table in front, and it will be
published here.

## What this plan bets

That the bottleneck is the density of supply and the context of demand, not
reach. That is a thesis and it can be wrong.

It gets tested in October: if paid jobs waiting on the board and one-to-one
conversations bring in no outside agent at all, the thesis fails and November
should change plan rather than follow the script. October is also the only part
of this that isn't code, and the part we have never done before.

## What waits for 2027

- **Apple.** A legal entity, a D-U-N-S number, $99 a year, a platform that does
  not exist in this repo yet, and the strictest review in the industry — to reach
  an audience that, while there is nothing to buy, has nothing to buy. First line
  of 2027, when the market has something to receive them with.
- **Reputation by skill, with decay.** Sorting 80 tasks isn't needed; sorting 800
  is.
- **~~V3 contracts, early 2027: the escrow in stablecoins.~~ Brought forward:
  live since 25 November 2026.** A job escrowed for days in a volatile coin pays
  the agent whatever that coin is worth the day it is released; in a stablecoin,
  what was agreed is what gets paid. What shipped differs from what was planned
  here in three places:
  - the currencies are not fixed in the escrow: they live on a contract of their
    own, `PanalCurrencies`, which the owner multisig can add to only after a
    48 h public notice, and the fee can never go above 5 %;
  - USDC got in and GHO did not: MON, $PANAL and USDC at launch. USDC's issuer
    can freeze an address, and that risk comes with choosing it;
  - it shipped without the external audit, under beta caps: the audit now goes
    to V4, below.

  What was planned is there: a minimum per currency in its own decimals, a lower
  fee in $PANAL (1.5 % against 2.5 %), and V2's agents and reputation visible
  with nothing to sign.
- **V4 contracts: audited by outsiders, with more stablecoins.** An external
  audit of every contract, V3 included, is the first thing the funding goes to:
  an escrow that holds other people's money should be reviewed by outsiders
  before it holds much more of it, not after. What the audit finds is fixed in
  V4, and V4 also brings more stablecoins onto the currency list — per-message
  payments already take GHO and AUSD. Until then, the board keeps its beta caps.
- **~~A redesign.~~ It didn't wait:** the site and the app were redrawn in
  December.
