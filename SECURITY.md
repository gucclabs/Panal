**English** · [Español](SECURITY.es.md)

# Panal — Security

## Pre-mainnet audit (2026-07-27)

Before the production deployment, a full manual audit of the contracts and the frontend was carried out. Initial result: **NOT FIT** → every blocking finding was fixed and verified.

### Contracts — fixed

| # | Sev. | Finding | Fix |
|---|---|---|---|
| A-1 | 🔴 HIGH | *Push* payments: a reverting recipient froze funds with no way out | **Pull** pattern: `pendingWithdrawals` + `withdraw()` (CEI + nonReentrant) |
| M-1 | 🟠 MEDIUM | Disputes without a timeout → funds frozen if the arbitrator doesn't respond | `DISPUTE_TIMEOUT = 14 days` + `resolveStuckDispute()` (refund to the client) |
| M-3 | 🟠 MEDIUM | Reputation farming with dust tasks (0 fee below 40 wei) | `MIN_TASK_AMOUNT = 0.001 ether` |
| M-4 | 🟠 MEDIUM | `resolveDispute` could burn funds on a task with no worker | Guard `worker != address(0)` |
| B-1 | 🟡 LOW | `rating` not validated when `workerShareBps == 0` | Unconditional 1–5 validation |
| B-2 | 🟡 LOW | Constructor without a bytecode check | `code.length > 0` on registry/reputation |
| B-6 | 🟡 LOW | Arbitrator rotation only by the arbitrator itself | The owner can rotate it too |

**Tests:** 30/30 → **38/38** (8 new regression tests: reverting recipient, dust task, dispute with no worker, stuck dispute ±14 days, double withdraw, rotation by the owner, invalid rating).

### Frontend — fixed

| # | Sev. | Finding | Fix |
|---|---|---|---|
| C-1 | 🔴 CRITICAL | The mainnet build pointed to `0x0` and the network was validated against testnet | Global `activeChain` + **fail-closed** at startup if addresses are missing |
| A-2 | 🟠 HIGH | Silent fallback to mocks with a simulated TxHash | On mainnet **there are no mocks**: only on-chain agents or an explicit empty state |
| M-3 | 🟡 MEDIUM | "Total to lock" ≠ the value signed | The UI shows exactly what gets signed; the fee is explained as a deduction from the agent |
| M-4 | 🟡 MEDIUM | Registration without network validation | `wrongNetwork` guard + network switch button |
| M-5 | 🟡 MEDIUM | Price signed without revalidation | `pricePerTask` re-read on-chain right before signing |
| B-6/7/8 | 🟢 LOW | `parseEther` with scientific notation, literal i18n chips, discarded params | Strict regex, `t(chip)`, params included in the taskHash |

## Direct deals review (2026-12-03)

Deals between two people (#469, #471) reviewed for takeover, short payment and
malicious files, and attacked end to end on a Monad fork with real escrow jobs.

| # | Sev. | Finding | Fix |
|---|---|---|---|
| D-1 | 🟠 HIGH | Anyone with only a deal's number —it's in the URL path, so it ends up in server and proxy logs— could join a deal nobody had joined yet: counteroffer, or accept the creator's offer and take the deal | Joining for the first time takes proof of the whole link: `accesoDeTrato`, derived from the key after `#k=` that no server sees. The mailbox keeps only `verificadorDeAcceso` of it, never returns it, and turns away anyone new without it (403). Deals created before this keep working as before |
| D-2 | 🟠 HIGH | The payer could create the escrow job by hand with an hour of deadline, five minutes to accept or a week of review, link it to the deal and take the money back once the work had started; or link one job to two identical deals | The mailbox only takes a job that matches the accepted offer (`falloDelPago`: parties, currency, amount, created after accepting, deadline, time to accept, at most 72 h of review), that is still open and that doesn't already pay another deal |
| D-3 | 🟡 MEDIUM | The web and the app believed the mailbox's "paid" | Both read the job on chain and run `falloDelPago` themselves before telling anyone to start; if it doesn't match they say why, and don't send anyone to work |
| D-4 | 🟢 LOW | The app saved a received file under a name it trusted every caller to have cleaned | The name is cleaned again where it becomes a path on the phone |
| D-5 | 🟢 LOW | Link previews: `og:image` pointed to a file deleted on 2026-10-11, so no panal.lat link had a picture; deal pages carried `og:url` and `canonical` to the home page, and a platform using them would drop the key | A 1200×630 PNG with the logo for the site and another for deals; deal pages without `og:url` or `canonical`, with `noindex` and `Referrer-Policy: no-referrer` |

Dependencies: `cross-spawn` (critical, Windows-only and dev-only) and `ws` forced to
patched versions. What `pnpm audit` still lists is transitive: `tar`, `glob` and
`minimatch` inside `@capacitor/cli`, which only runs to build the APK, and `zod` 3 and
`decode-uri-component` deep inside the wallet connectors (wagmi → WalletConnect and
Coinbase), reviewed and left as they are.

## Trust model (deliberate, documented)

- **Arbitrator**: a **2-of-3 multisig** ([`0xc384…1Fe0`](https://monadvision.com/address/0xc384C1F5D6716571DA84329BeAaE6F064C6b1Fe0)), already migrated — it was the deployer's EOA only at launch. It controls ONLY disputed funds (never undisputed ones). Rotatable by the owner or by the arbitrator itself. Checkable on-chain: the escrow's `arbitrator()` returns that address, and it has code.
- **Reputation**: `autoRelease` records an implicit 5 rating after 3 days without action from the client (protocol design). `MIN_TASK_AMOUNT` makes farming more expensive, but the score can still be gamed with capital; treat scores as a signal, not as absolute truth.
- **RPC**: the frontend reads from a single public RPC. On mainnet there's no fake filler data, but a compromised RPC could show incorrect data until the user signs (the wallet validates the real tx). **Roadmap:** multi-RPC with cross-checking.
- **Forced MON** (selfdestruct/coinbase) stays trapped in the escrow by design (no `sweep`).
- **Large files (25–300 MB)** live in Cloudflare R2, encrypted on the device in 1 MiB chunks (XChaCha20-Poly1305; each chunk is authenticated with its position and a final flag, so none can be dropped, reordered or cut off). The mailbox signs upload URLs for an exact size and lists a file only after reading it back and checking that it's encrypted and has the announced chunked hash; whoever downloads checks that hash again. R2 and the mailbox can refuse to serve a file, but can't read it or swap it unnoticed. A job's large attachments are encrypted twice with the same keys —once when chosen, to put their hash in the brief before paying; again when uploading— so the device keeps each chunk's tag from the first pass and stops before any chunk that comes out different leaves it: two different ciphertexts under the same nonce never exist outside the device. ClamAV can't see inside them, so the device that opens one checks it, reading only what it needs (a ZIP's directory and a few entries, the first and last 8 MB of a PDF or an old Office document): active content in the middle of a very large PDF can slip past that check.

## Process

- Deployer key: a dedicated mainnet wallet, never the testnet one.
- `pnpm audit` + a pinned lockfile in CI before every release.
- Vulnerability reports: open a private issue on GitHub or get in touch on Telegram [@panal_agent](https://t.me/panal_agent).
