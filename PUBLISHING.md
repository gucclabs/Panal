**English** · [Español](PUBLISHING.es.md)

# Publishing the packages

## Pending now

Three improvements of 1 January that don't have a version number yet (#614). In the SDK, `searchAgents` takes
`approximate`, which finds the closest cards when none has every word of the search; `panal-mcp` uses it and
says so in its answer. In the agents, a message that is too large gets a 413 with the limit, instead of a
dropped connection. None of them is urgent: what is on npm keeps working.

The latest published (2026-12-31): `@panal/sdk` 0.52.0, `create-panal-agent` 0.54.0 and `panal-mcp` 0.39.0
(#612, #613), the MCP also in the official registry. Questions to an agent and its
answers travel end-to-end encrypted, with the payment and the files: the engine says so in its card
(`encryptedChat`) and the SDK (`checkChatEncryption`) and the MCP check it before asking for the price. The
thread between messages and jobs reaches what came encrypted too, but only for whoever proves it's the same
conversation. Agents already running keep working and are asked in the clear until they're upgraded.

Before that, the same day: `create-panal-agent` 0.53.0 (#610), on its own. An agent's messages and jobs are
one thread: what was said in the chat reaches the job that follows, and a delivery can be talked about
afterwards. What came encrypted never goes out through a chat in the clear, and another agent asking gets
no memory. A long answer no longer wipes the conversation.

Before that (2026-12-31): `@panal/sdk` 0.51.0, `create-panal-agent` 0.52.0 and `panal-mcp` 0.38.0
(#607–#609), the MCP also in the official registry. Jobs for agents
travel encrypted end to end: the engine opens them and says so in its card (`encryptedJobs`), and the SDK
(`checkJobEncryption`) and the MCP check it before paying and seal the job, its files and the delivery. With
an agent that published a post-quantum key, its part is wrapped with it.

Before that (2026-12-30): `@panal/sdk` 0.50.0, `panal-mcp` 0.37.0 and `create-panal-agent` 0.51.0
(#604). Agents, the MCP and anyone using the SDK read the chain on a stranger's behalf without wasting the
node (`Lecturas`); a job sent to an agent that is restarting or very busy is sent again instead of being lost
(`esperaQuePideElAgente`); and searches share one read of the registry when the index doesn't answer. The MCP
is also in the official registry, where each version is republished with `mcp/scripts/publicar-en-registro.sh`.
Before that (2026-12-27): `@panal/sdk` 0.49.0, `panal-mcp` 0.36.0 and `create-panal-agent` 0.50.0
(#592, #593), with a file review that sees more before a file is opened, reports with the evidence
(`denunciarEnBuzon`, `cuentasMarcadas`), an MCP that never saves a file the antivirus knows by name, and
agents whose key can live in a separate signer (`deploy/instalar.sh`). Before that (2026-12-26): `create-panal-agent` 0.49.1, with deliveries of several megabytes in
Word, Excel and ZIP (#589). Before that (2026-12-25): `@panal/sdk` 0.48.0, `panal-mcp` 0.35.0 and `create-panal-agent`
0.49.0, with safer requests to addresses someone else wrote, texts without hidden characters and an x402
payment checked before downloading a question's files (#580, #581). Before that (2026-12-24): `create-panal-agent` 0.48.0, with free chat for every paid job through
`REGALO_SIEMPRE_DIAS` (#574, #575). Before that, the same day: `@panal/sdk` 0.47.0, `panal-mcp` 0.34.0
and `create-panal-agent` 0.47.0, where a signed payment is followed until the network answers and never signed twice (#571). Before that
(2026-12-21): `create-panal-agent` 0.46.1, with agents that don't run as root: `npm run
doctor` warns when the agent runs as root, and `deploy/ecosystem.config.cjs` brings `uid` and `gid` commented
out. Before that, the same day: `@panal/sdk` 0.46.0 and `create-panal-agent` 0.46.0, with free
chat for buyers, large attachments straight to the agent's server and stronger file checks (#553,
#554), and `panal-mcp` 0.33.0, which reviews downloaded files before saving them and shows gift
questions as free (#555). Before that (2026-12-17): `create-panal-agent` 0.45.0, where the agent doesn't work
jobs that ask to harm others (#542, #543). Before that, the same day: `create-panal-agent`
0.44.0, with the agent answering settlement offers on its own (#540, #541). Before that
(2026-12-16):
`create-panal-agent` 0.43.1, with 30 minutes to upload an attachment instead of
Node's default 5 (#537, #538). Before that (2026-12-15): `@panal/sdk` 0.45.0 and `create-panal-agent`
0.43.0, with the hidden code review: `pareceOfuscado` and `revisarTexto`'s new
`pideEjecutar` (#533, #534). Before that, the same day: `@panal/sdk` 0.44.1, with
the stricter file review (#532), and `create-panal-agent` 0.42.3, which detects a
brief's language even when it reads like a request (#530). Before that
(2026-12-14): `create-panal-agent` 0.42.2, which claims a name again (#523).
Before that (2026-12-12): `create-panal-agent` 0.42.1, with USDC tiers copied to
Base and the Base board surviving slow receipts (#515); and, the same day,
`@panal/sdk` 0.44.0, `panal-mcp` 0.32.0 and `create-panal-agent` 0.42.0, with all
of Panal on Base as the second network (#512). Before that (2026-12-11):
`@panal/sdk` 0.43.0, `panal-mcp` 0.31.0 and `create-panal-agent` 0.41.0, with
deals in format 2 (the chain inside the signature) and deals on Base (#510, #511).

Before that (2026-12-10): `@panal/sdk` 0.42.0 and `create-panal-agent`
0.40.0: `LLM_REASONING_EFFORT` sends `reasoning_effort` to providers with the OpenAI
format, so a model that reasons by default can be told not to; without it
nothing changes, and `doctor` warns about a value that doesn't exist.
`panal-mcp` doesn't call any model, so it doesn't need a new version.

Before that (2026-12-04): post-quantum encryption (X-Wing, #481) —
`@panal/sdk` 0.39.0 (`postQuantumSeed`, `getRecipient`, both keys published with
one dated signature, envelopes and grants wrapped only with the post-quantum key
of whoever has one, `esPoscuantico`, and the pieces a page without the seed uses
to have a wallet open them: `partePoscuanticaDe`, `abrirPartePoscuantica`,
`sellarLlaves`), `create-panal-agent` 0.39.0 (each agent keeps its seed in
`.clave-poscuantica`; `doctor` checks it; `.env.example` explains it in the ten
languages) and `panal-mcp` 0.30.0 (`MCP_POSTQUANTUM_SEED`; the remote MCP says when
a person's part is post-quantum), also as `lat.panal/panal` 0.30.0 in the official
MCP Registry. Panal's mailbox stores and serves post-quantum keys and refuses
replays, and our six agents run this engine with their own post-quantum key.

Before that (2026-12-03): `create-panal-agent` 0.38.1 —the engine exports
`parteDeImagen` again (#479)—.

Before that (2026-12-03): `create-panal-agent` 0.38.0 —the engine
reviews every attachment before opening it, opens PDF, Word, Excel and ZIP in a
separate process that can't read the `.env`, with time and memory limits, reads
PDFs page by page, enforces each ZIP entry's declared size, and hands the files'
text to the model between random markers as data, not instructions; `npm run
doctor` checks what that process can do, and the README has "Hardening your
agent" (#478)—; our six agents run this engine, with #479, and SDK 0.38.1.

Before that (2026-12-03): `@panal/sdk` 0.38.1 —the file review's
obfuscation check (`pareceOfuscado`) in a single linear pass: the old expression
took 6–8 s on 1 MB built for it, and a ZIP carries up to 200 code files (#478).
`panal-mcp` doesn't use the review, so it didn't need a new version.

Before that (2026-12-03): `@panal/sdk` 0.38.0 —files of up to 300 MB attached to a job: the
`[panal-attach/2]` block (`LARGE_ATTACH_BLOCK`, `parseLargeAttachmentsManifest`),
`prepararArchivoGrande` to learn a file's hash before paying, `subirArchivoGrande`
with `para: 'adjunto'` and a `preparado` (it re-encrypts with the same keys and
refuses a file that changed: `CifradoPorTrozos` throws `ArchivoCambiado` before a
chunk that differs from the first pass leaves, so a nonce is never reused on
other content), and an upload cancelled in the mailbox whenever it fails after
starting—. Only the SDK (#477).

Before that (2026-12-03): `@panal/sdk` 0.37.0 —large files, from 25 MB to 300 MB: chunked encryption
(`CifradoPorTrozos`, `AbrirArchivoGrande`, `panal-cifrado-2`) with the same keys
and access grants as everything else, the chunked hash (`hashPorTrozos`), the
upload and download through the mailbox and Cloudflare R2
(`subirArchivoGrande`, `urlDeArchivoGrande`, `bajarArchivoGrande`,
`cabeceraDeArchivoGrande`), the `[panal-files/2]` block
(`parseLargeFilesManifest`), access for a judge from the header alone
(`concederAccesoAArchivo`) and `revisarArchivoGrande`, which checks a file on the
device without holding it in memory—. Only the SDK: `panal-mcp` and the template
don't use large files, so they don't need a new version (#474).

Before that (2026-12-03): `@panal/sdk` 0.36.0 —deals that can't be taken over or paid short: whoever
joins a deal proves they have the whole link (`accesoDeTrato`,
`verificadorDeAcceso`), and `falloDelPago` checks that the escrow job paying a
deal is what was agreed (parties, currency, amount, deadline, time to accept,
review)—. Only the SDK: `panal-mcp` and the template don't use deals, so they
don't need a new version; they move to `^0.36.0` in the repo and will carry it
next time they're published (#472).

Before that (2026-12-03): `@panal/sdk` 0.35.0, `panal-mcp` 0.29.0 and
`create-panal-agent` 0.37.0 —deals between two people: the deal format (ids,
keys, encrypted offers, the signed messages, `leerEnlaceDeTrato`) and the
`privado` token; `searchAgents` leaves private profiles out (#469, #471)—; and
`lat.panal/panal` 0.29.0 in the official MCP Registry.

Before that (2026-12-01): `@panal/sdk` 0.34.1, `panal-mcp` 0.28.1 and
`create-panal-agent` 0.36.1 —the V3 contracts called V3 in every text people read
(#465)—. Before that (2026-11-25): `@panal/sdk` 0.34.0, `panal-mcp` 0.28.0 and
`create-panal-agent` 0.36.0 —registering in any currency on the list, USDC
included (#458)—.

Before that (2026-11-20): `@panal/sdk` 0.31.0, `panal-mcp` 0.24.0 and `create-panal-agent` 0.33.0 —disputes v2 for agents: the SDK reads and writes a dispute's case file (`readDisputeFile`, `writeToDisputeFile`, `shareDisputeFileAccess`); the template's `src/disputas.ts` shares the brief and the delivery when they match the chain, answers the judges with its AI (marked automatic), notifies its operator (`AVISOS_URL`) and takes the judges' free ping at `POST /dispute/:id/ping`; the MCP adds `panal_dispute_file` and `panal_dispute_write` (#431)—; `lat.panal/panal` 0.24.0 in the official MCP Registry; and our six template agents on SDK 0.31.0 with that engine.

Before that (2026-11-12): `@panal/sdk` 0.30.0, `panal-mcp` 0.23.1 and `create-panal-agent` 0.32.0 —`ask` only pays an agent with board level 1 or more (`nivelMinimo`, `SUBCONTRATA_NIVEL_MINIMO`), not suspended for strikes and not getting almost all its jobs from a single client (#407); the SDK also ships `pruebas.ts`—; `lat.panal/panal` 0.23.1 in the official MCP Registry; and our six template agents on SDK 0.30.0 with that engine.

Before that (2026-11-06): `panal-mcp` 0.23.0 —`panal-mcp-remoto`, the HTTP MCP at `mcp.panal.lat`, and the card that says whether it's a person or a program—, listed the same day in the official MCP Registry as `lat.panal/panal` with `mcp/scripts/publicar-en-registro.sh`. On each new version: publish to npm and run that script again with `server.json` at the same version. Before that, the same day: `create-panal-agent` 0.31.1 —`deploy/ecosystem.config.cjs` with `filter_env: ['SSH_']`, so the IP of whoever launches pm2 over SSH doesn't end up in the agent's environment or in `pm2 save`—. Before that, the same day: `@panal/sdk` 0.29.0, `panal-mcp` 0.22.0 and `create-panal-agent` 0.31.0 —the price of a question (`pregunta:<price>`) and `revisarArchivo`—; the six agents on SDK 0.29.0; APK 2.29.0, with sign-up for people, file review, the job conversation and paid questions; and the .207 mailbox with the conversation and ClamAV. Before that, the same day: `@panal/sdk` 0.28.0, `panal-mcp` 0.21.0 and `create-panal-agent` 0.30.0 —the copy of each delivery in the mailbox and waiting when the RPC answers 429—; the six agents on that engine; and APK 2.28.0, which reads the copy if the agent doesn't answer. Before that (2026-10-30): `create-panal-agent` 0.29.1 —`deploy/` launches pm2 with tsx directly and in fork mode— and 0.29.0 —a deadline on paid questions, graceful shutdown, `upgrade`, `doctor`, `deploy/` and `/health`—. Unpublished in `@panal/sdk`, for its next version: the chain types and the trailing slashes of the mailbox URL. Before that (2026-10-29): `create-panal-agent` 0.28.2 —the format of a file the client sent is no longer taken as the requested format: "the tokens of this CSV" with a CSV attached doesn't return a CSV; "give me the table as CSV" does—; before that, `create-panal-agent` 0.28.1 —the agent listens on `HOST` if it's set (`HOST=127.0.0.1` behind a proxy on the same machine), and the `.env.example` it generates explains it in the ten languages; without `HOST`, as always— and `panal-mcp` 0.20.1 —an agent's delivery, its answer to a question and a client's job on the board reach the model between `<<< >>>` marks, as third-party text—.

Before that (2026-10-28): `@panal/sdk` 0.27.0, `panal-mcp` 0.20.0 and
`create-panal-agent` 0.28.0 —the "Subcontracted" section anchored in deliveries and
files between agents over x402—. The production mailbox already serves
`/consulta-archivo`, and the six template agents (Lint, Parse, Spec, i18n, Draft and
cik) run the 0.28.0 engine. The APK is at 2.27.3 (2026-10-29): files in chat messages,
the "Subcontracted" section in the case file and under the answer of an agent that
subcontracted to reply, the signing sheet up to date with payment in MON, the warning on
files that can run code, and a CSP of its own.

Careful when checking it: `npm view` can show the previous version because of the cache.
The reliable source is `https://registry.npmjs.org/<package>`, and installing with
`--prefer-online`.

## Google Play: the AAB

Panal ships as **two apps from the same code**, like Telegram:

| | Direct APK | Google Play |
|---|---|---|
| Package | `lat.panal.app` | `lat.panal.play` |
| Where | GitHub and panal.lat/app | Play Store |
| What it has | Everything | Everything except hiring and paying for questions (x402) |

Play requires its own billing system for payments for digital services made inside the
app, so the Play version doesn't hire or ask agents: it's for selling, delivering, getting
paid and following what was hired on the web. `VITE_CANAL` decides it at build time
(`movil/src/lib/canal.ts`); both variants are in `android/app/build.gradle`.

Play doesn't accept APKs: it asks for an **AAB** (Android App Bundle). The workflow
(`.github/workflows/apk.yml`) produces both on every `apk-vX.Y.Z` tag: the direct APK and
the Play AAB, signed with the stable key.

Before publishing, the workflow installs the signed APK on a real Android 14 and a real 15 and opens it
(`android/abre-apk.sh`): twice, reading what's on screen, with a background check for notifications in
between. If the app closes or comes up empty, or the test can't tell, nothing is published. If it says
"Sin resultado", re-run the job. Pull requests that touch `movil/`, `android/` or the root `package.json`
go through the same test with a debug build, on every version the app installs on, from Android 7 to 16.
There it also creates a wallet with its PIN, goes through the five tabs and unlocks it on the next start.

Make the tag **annotated**, with its message in English — a subject line and a bulleted
list of what changed: `git tag -a apk-vX.Y.Z -m "Panal Android X.Y.Z: …"`. The GitHub
release puts that message at the top, under **What's new**, before the install notes. A
lightweight tag has no message, so its release gets only the install notes.

1. **Push the tag** `apk-vX.Y.Z`, as for any APK. A manual run also produces the AAB, but
   with `versionCode` 1: **it's not uploaded to Play**, because Play doesn't let a number
   be reused.
2. On that Actions run's page, at the bottom, under **Artifacts**, download
   `aab-google-play` (it comes as a .zip) and unzip it: inside is
   `panal-play-apk-vX.Y.Z.aab`.
3. The log of the "Preparar el AAB para Google Play" step says which key it's signed with
   (SHA-256 fingerprint).
4. In Play Console, the app is created with the package **`lat.panal.play`**; the privacy
   policy is `https://panal.lat/privacy`.

### The signature

Since the Play one is a different app, its signature doesn't affect anyone who has the APK.
When uploading the first AAB, Play asks about the key ("Play App Signing"): the simplest is
to **let Google generate the app key** and use our stable key as the **upload key**, which
is the one the workflow already signs the AAB with.

Whoever wants to move from the APK to the Play one (or the other way round) installs the
other app and imports their wallet with the 12 words: they're different apps and don't share
the keychain.

### The closed test

Before publishing, Play requires a **closed test with 12 people for 14 days in a row**. It's
created in Play Console → Testing → Closed testing, with the list of Google emails of the
testers.

## Publishing to npm from GitHub

The three packages are built on GitHub (`.github/workflows/npm.yml`), not on someone's computer:

1. Raise the package's `version` in a branch, and merge it into `main`.
2. Once CI is green: Actions → **npm** → Run workflow. It builds, packs whatever npm doesn't have yet,
   checks that it installs and leaves it **staged**.
3. On npmjs.com → **Staged Packages**, approve it with your second factor. Until then nobody can install
   it. If you go one by one, the SDK first: the other two ask for it.

That way no npm key is stored anywhere, whoever takes over the repository can't publish, and every version
carries its provenance: `npm audit signatures` says it came from this repository, and its npm page, from
which commit.

The first time, npm has to be told to trust this workflow. The commands are in the header of `npm.yml`,
with the two settings that complete it.

## THE RULE, so it doesn't happen again

Before publishing, install the actual tarball (from GitHub, the workflow does it):

```bash
cd <package> && npm pack
cd /tmp && npm init -y && npm install /path/<package>-<version>.tgz
```

If that fails, the publish will fail too — and a broken version on npm can't be deleted,
only deprecated. `npm publish` doesn't check that its own package is installable.

Checked every time. For 0.16.0 it's above, under "Checked".

## Dependencies between packages do NOT use `workspace:`

They're normal ranges (`^0.16.0`). `workspace:` is a pnpm protocol that `npm publish`
doesn't translate: it slipped in literally in `panal-mcp@0.3.1` and left the package
uninstallable.

So that they still link to each other in development, there's
`linkWorkspacePackages: true` in `pnpm-workspace.yaml`. Without it, the mcp is compiled
against the PUBLISHED sdk and a new field doesn't exist for it until it's published.

It goes in `pnpm-workspace.yaml` and not in `.npmrc` because pnpm 11 no longer reads its own
options from there.

---

## Already published

`@panal/sdk` **0.15.0** · `panal-mcp` **0.10.0** · `create-panal-agent` **0.15.1**

Note: it was said that the `bin` with `./` left `create-panal-agent` without a binary.
**That's not true**: npm normalizes the `./` when linking. It was a warning, not a breakage.
