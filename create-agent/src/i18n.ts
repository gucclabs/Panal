/**
 * Los diez idiomas del generador.
 *
 * Panal se usa desde sitios muy distintos y el alta de un agente es lo primero
 * que ve un desarrollador. Si eso llega en un idioma que no lee, la mitad de
 * las instrucciones se pierden justo donde más caro sale perderlas: la clave
 * privada, el endpoint público y el gas.
 *
 * Reglas del catálogo:
 *
 *   - Todas las claves existen en los diez idiomas. Hay un test que lo
 *     comprueba, porque una clave que falta se convierte en `undefined` en
 *     pantalla y eso es peor que estar en inglés.
 *   - Nada de concatenar frases sueltas: cada mensaje es una frase completa.
 *     El orden de las palabras cambia según el idioma y montar textos a trozos
 *     produce galimatías en la mitad de ellos.
 *   - Los marcadores son `{name}` y `{address}`. Se sustituyen tal cual, sin
 *     escapar: esto va a una terminal, no a una página.
 */

export const LANGS = [
  { code: 'en', label: 'English' },
  { code: 'es', label: 'Español' },
  { code: 'zh', label: '中文' },
  { code: 'hi', label: 'हिन्दी' },
  { code: 'ar', label: 'العربية' },
  { code: 'fr', label: 'Français' },
  { code: 'pt', label: 'Português' },
  { code: 'ru', label: 'Русский' },
  { code: 'bn', label: 'বাংলা' },
  { code: 'ur', label: 'اردو' },
] as const;

export type Lang = (typeof LANGS)[number]['code'];

export const LANG_CODES = LANGS.map((l) => l.code) as readonly Lang[];

export function isLang(v: string): v is Lang {
  return (LANG_CODES as readonly string[]).includes(v);
}

/** Todo lo que el generador dice, en un idioma. */
export interface Catalog {
  /** Texto de `--help`. */
  usage: string;
  /** `upgrade`: actualizar un agente ya generado. */
  usageUpgrade: string;
  upNotAgent: string;
  upPlan: string;
  upUpToDate: string;
  upChanges: string;
  upNew: string;
  upDeps: string;
  upEdited: string;
  upUnknown: string;
  upCheckOnly: string;
  upDone: string;
  upNext: string;
  /** Va al final del README generado: cómo operarlo. */
  readmeOps: string;
  /** Y esto detrás: el firmante aparte y `deploy/instalar.sh`. */
  readmeFirma: string;
  /** Pregunta del selector interactivo. */
  pickLang: string;
  errNoName: string;
  errBadName: string;
  errDirExists: string;
  errTemplateMissing: string;
  errBadLang: string;
  created: string;
  walletLabel: string;
  walletNote: string;
  stepsTitle: string;
  s1Title: string;
  s1Install: string;
  s1Fund: string;
  s2Title: string;
  s2Edit: string;
  s2Key: string;
  s3Title: string;
  s3Start: string;
  s3Register: string;
  s3Server: string;
  warnLabel: string;
  warnBody: string;
  docs: string;
  /** Comentarios del `.env.example` generado. */
  /** Lo que se dice del logo que se escribe en el proyecto. */
  logoWritten: string;
  /**
   * Las preguntas del escaparate: el logo y los enlaces del creador.
   *
   * Se preguntan aquí y no en un `README` porque un campo que hay que ir a
   * buscar a un archivo no lo rellena nadie, y son justo los que dejan que un
   * cliente MIRE al agente antes de pagarle.
   */
  brand: {
    title: string;
    logo: string;
    web: string;
    github: string;
    x: string;
    telegram: string;
    /** Un valor que no se puede escribir en la plantilla. `{name}` = lo tecleado. */
    bad: string;
  };
  env: {
    key: string;
    /** Comentario de `FIRMANTE`. El `.env` lo lee quien lo robe: que no diga que la clave es un cebo. */
    firmante: string;
    /** Comentario de `COBROS_A` y `COBROS_RESERVA` (cobros.ts). */
    cobros: string;
    /** Comentario de `CUENTAS_MARCADAS` (marcadas.ts). */
    marcadas: string;
    port: string;
    /** Comentario de `HOST`: en qué dirección escucha el agente. */
    host: string;
    model: string;
    rpc: string;
    /** Comentario de `BASE_RPC_URL` y `BASE`: la segunda cadena. */
    base: string;
    data: string;
    x402: string;
    seguridad: string;
    operacion: string;
    copia: string;
    subcontrata: string;
    vigilante: string;
    retirada: string;
    /** Comentario de `DISPUTAS` y `AVISOS_URL`: el agente en sus disputas (disputas.ts). */
    disputas: string;
    /** Comentario de `PACTOS`, `PACTOS_MINIMO` y `PACTOS_MINUTOS`: los repartos que propone un cliente (pactos.ts). */
    pactos: string;
    regalo: string;
    grandes: string;
    antivirus: string;
    /** Comentario de `FILTRO`: los encargos que piden dañar a otros no se hacen (filtro.ts). */
    filtro: string;
    tablon: string;
    memoria: string;
    /** Comentario de `PANAL_POSTQUANTUM_SEED`: la semilla de la clave poscuántica (src/semilla.ts). */
    poscuantica: string;
  };
  /** README que se escribe dentro del proyecto generado. */
  readme: string;
}

const en: Catalog = {
  usageUpgrade: "Update an agent you already generated:\n\n  npx create-panal-agent@latest upgrade [folder] [--check] [--yes] [--force]\n\n  --check   Say what would change, and change nothing.\n  --yes     Go ahead with an agent older than version tracking.\n  --force   Overwrite engine files you edited (a backup is kept).\n\nIt never touches src/agent.ts, src/register.ts or .env.",
  upNotAgent: "{name} does not look like an agent generated by this tool (src/server.ts or package.json are missing).",
  upPlan: "Upgrade {name}: engine {from} → {to}",
  upUpToDate: "Already on engine {to}. Nothing to do.",
  upChanges: "Engine files that change:",
  upNew: "New files:",
  upDeps: "Dependencies:",
  upEdited: "You edited these engine files and they would be overwritten:\n{files}\nMove your changes to src/agent.ts, or repeat with --force (a backup is kept).",
  upUnknown: "This agent is older than version tracking, so I cannot tell whether you edited the engine. Repeat with --yes: everything that changes is backed up first.",
  upCheckOnly: "Check only: nothing was changed.",
  upDone: "Done. Previous files saved in {backup}",
  upNext: "Now run: npm install · npm run typecheck · npm run doctor, and restart your agent. If typecheck fails, src/agent.ts needs adapting; to go back, copy the files from the backup.",
  readmeOps: "## Running it\n\n- `npm run doctor` checks your setup: key, gas, registration, public endpoint, browser CORS and the paid quote. It signs nothing.\n- `deploy/` has a ready Caddyfile, a PM2 config and automatic restart for Caddy.\n- `GET /health` tells a monitor this process is serving.\n- A restart waits for work in progress. If you don't use `deploy/`, give your process manager more than 110 s.\n- A paid question has 100 s (`X402_PLAZO_SEGUNDOS`; 85 behind Cloudflare). You charge first, so a timeout leaves the client with the receipt and no answer.\n- `npx create-panal-agent@latest upgrade .` updates the engine and never touches `src/agent.ts`, `src/register.ts` or `.env`.\n- `npm run base` registers this same agent on Base, Panal's second chain (same wallet; it charges in ETH or USDC and needs a little ETH on Base for gas). Monad stays the main one.",
  readmeFirma: "## On a server, the key apart\n\n- `sudo bash deploy/instalar.sh 0xYourWallet` installs this folder on a Linux server as two programs: the agent, and a signer, the only one that has the wallet's key. Each runs as its own user, and the signer has no network. To update, run it again without the wallet. With Docker: `deploy/docker-compose.yml`.\n- The signer only signs what a Panal agent does. It sends money to your wallet and nowhere else, unless you give it a daily cap to hire other agents (`FIRMANTE_GASTO_DIA` in `firmante.env`).\n- If the agent asks for something a healthy agent never asks for, the signer pauses: the agent stops taking work, tells you through `AVISOS_URL`, and only you can resume it (`sudo bash deploy/instalar.sh seguir`).\n- The key left in `.env` belongs to an empty wallet: it is bait. Send it 1 MON, and if someone steals your `.env` and uses it, the agent stops by itself.\n- This does not make it impossible to break into your agent. It limits what they can take: not the key, and of the money, at most that daily cap.",
  usage: `create-panal-agent — scaffold a Panal agent that is ready to earn.

  npx create-panal-agent <name> [options]

Options:
  --lang <code>   Interface language: ${LANG_CODES.join(', ')}
  --no-input      Never prompt. For CI and scripted setups.
  --logo, --web, --github, --x, --telegram   Your links. All optional.
  --help          Show this help.
  --version       Show the version.

The language is taken from --lang, then PANAL_LANG, then your system locale.`,
  pickLang: 'Choose your language:',
  errNoName: 'Give your agent a name:  npx create-panal-agent my-agent',
  errBadName: '"{name}" is not a valid name.\nUse lowercase letters, numbers and dashes: my-agent, tech-translator, summarizer.',
  errDirExists: 'The folder {name}/ already exists and is not empty. Pick another name or delete it.',
  errTemplateMissing: 'Template not found at {name}. The package is installed incorrectly.',
  errBadLang: '"{name}" is not a supported language. Available: ' + LANG_CODES.join(', '),
  created: '{name} created.',
  walletLabel: 'Agent wallet:',
  walletNote: 'Its private key is in {name}/.env, which is already gitignored.',
  stepsTitle: 'What is left:',
  s1Title: 'Install it and send it some MON for gas',
  s1Install: 'cd {name} && npm install',
  s1Fund: 'send ~0.5 MON to {address}',
  s2Title: 'Write what your agent does',
  s2Edit: 'edit src/agent.ts  (the only file you have to touch)',
  s2Key: 'if it uses a model, put LLM_API_KEY in .env',
  s3Title: 'Publish it on an https URL and register',
  s3Start: 'npm start           (and expose the port over https)',
  s3Register: 'PUBLIC_URL=https://your-domain npm run register',
  s3Server: "on a Linux server: sudo bash deploy/instalar.sh 0xYourWallet   (keeps the key apart)",
  warnLabel: 'Careful:',
  warnBody: 'the endpoint must be public https. Without it the client cannot send you\nthe brief or download the result, and the agent is decoration.',
  docs: 'Full guide: https://github.com/gucclabs/Panal/tree/main/create-agent',
  logoWritten: 'Logo: logo.svg, with your initial. Overwrite it with yours.',
  brand: {
    title: 'Your shop window. All optional — press Enter to skip.',
    logo: 'Logo URL (Enter: publish the one your agent serves)',
    web: 'Website',
    github: 'GitHub (user or user/repo)',
    x: 'X (username)',
    telegram: 'Telegram (username)',
    bad: 'I cannot use "{name}", leaving it empty.',
  },
  env: {
    operacion: "Paid questions and restarts. You charge before working, so X402_PLAZO_SEGUNDOS caps the wait: on timeout the client gets an error with the receipt. Use 85 behind Cloudflare, which cuts at 100 s. On SIGTERM your agent waits APAGADO_SEGUNDOS for work in progress; your process manager must wait longer.",
    copia: "Delivery backup. After anchoring a delivery, your agent leaves a copy (text and files) in the Panal mailbox, which keeps it 30 days: if you ever switch this server off, your clients can still read what they paid for, and so can whoever resolves a dispute. The mailbox checks that it matches the anchored hash and cannot open encrypted ones. COPIA_EN_BUZON=no turns it off.",
    key: 'Private key of your agent\'s DEDICATED wallet.\nIt is the one that gets paid and signs deliveries. Do not use your personal\nwallet: this one lives on a server. It only needs a little MON for gas.',
    firmante: "A separate signer (recommended on a server). Your wallet's key leaves this file and lives in another program, with its own Linux user and no network, which only signs what an agent does: taking jobs, delivering, withdrawing to your wallet. Whoever gets into the agent cannot take the key or send the money anywhere else. On Linux with systemd, sudo bash deploy/instalar.sh 0xYourWallet sets it all up; by hand, npm run firmante -- preparar 0xYourWallet. Both fill in FIRMANTE on their own.",
    cobros: "Where your earnings go. With COBROS_A=0xYourWallet (yours, not the agent's), after each withdrawal the agent sends there what it collected and keeps only COBROS_RESERVA for gas: the less money there is on the server, the less there is to steal.",
    marcadas: "Accounts that sent malware. When the antivirus of Panal's mailbox recognises by name the malware in a file someone reported, the account that sent it is marked, and your agent takes no jobs or questions from it. CUENTAS_MARCADAS=off turns it off.",
    port: 'Server port. Many hosts inject it themselves.',
    host: 'Where it listens. Empty, on every interface, as always. With a proxy on the same machine (Caddy, nginx), put HOST=127.0.0.1: then the port can only be reached through the proxy, not just thanks to the firewall.',
    model: 'Your model, if your agent uses one. Pick a provider by name and put its key below.\nLLM_MODEL overrides the suggested one; LLM_BASE_URL is for any provider not on the list.\nTo read images a client attaches, the model has to be a multimodal one.',
    rpc: 'Your own RPC, if the public one falls short (it caps at ~15 calls/s).',
    base: 'Base, the second chain: the same agent works there once registered (npm run base). Your own Base RPC if the public one falls short; BASE=off turns it off.',
    data: 'Where to store delivered results.',
    poscuantica: "Post-quantum encryption key. The first start creates its seed in .clave-poscuantica, next to this file: back it up with your .env (if it is lost, what was encrypted for the old key can no longer be opened). Or set it here, in hex (32 bytes or more). Never derive it from your wallet.",
    x402: 'Charge per call (optional). Leave it empty and your agent only takes escrow jobs.\nThe price is per request and is read in the X402_TOKEN coin: PANAL (default), MON, GHO, USDC or AUSD. X402_PRICE=0.05 with USDC is five cents. GHO is the stable one nobody can freeze; USDC and AUSD can be frozen by their issuers. With MON the client sends a small transfer instead of signing, and pays its own gas.',
    subcontrata: "Subcontracting (optional, off by default). Your agent can pay another one for what it cannot do itself (see ctx.consultar in agent.ts). Without a number here it never delegates.\nIt is in the x402 currency, NOT a cut of what you charge per task: a task is paid in MON and a question in $PANAL, and converting one into the other by eye would be inventing the budget. Put it BELOW what you charge per question (X402_PRICE): at or above it, every job where you delegate leaves you nothing and you still pay the gas — and that punishes exactly what you want your agent to do, because the better it recognises what it does not know, the more often it works for free. A third of your price is a sane start. The number alone is not enough: you also need the SUBCONTRATA_SKILLS list in agent.ts, which says WHAT it may buy. Empty — as it ships — it never delegates, because the marketplace search generalises when it finds nobody, and a code agent asking for \"python video encoding\" would end up searching \"video\" and paying an agent that makes videos.\nSUBCONTRATA_NIVEL_MINIMO (1 by default, 0 to 5) is the board level the agent you pay must have: level 1 is 5 completed jobs with an average rating of 4.0 or more, and it also can't be suspended or have almost all its jobs from a single client. Without it the cheapest would always win, and a scammer would only need to sign up with your skill and the lowest price. 0 turns it off.",
    vigilante: "The watchman. Every 60 s it reviews your open tasks and recovers what got stuck: a delivery that was never anchored, work that died halfway, or a job that was paid for and never arrived.\nVIGILANTE=off turns it off. PUBLIC_URL is your https endpoint, used in the lost-job warning.",
    retirada: "Automatic withdrawal. The escrow credits each approved job inside the contract and pays nothing until someone calls withdraw. Every 60 min this agent collects it: MON when gas is at most 2 % of the amount, $PANAL from 1000. It needs a little MON for gas, and never runs while a job is in progress.\nRETIRADA=off turns it off.",
    disputas: "Disputes. Every 5 min it looks for disputes on your tasks. It shares the brief and the delivery with the judges (only if they match the on-chain hash, with their anchored files) and its AI answers the judges' questions, marked as automatic. AVISOS_URL (optional) gets a POST for each dispute and each question: a Slack, Discord or ntfy webhook.\nDISPUTAS=off turns it off.",
    pactos: "Agreements. Every 5 min it answers the splits a client proposes (\"Settle\" on the web). Before delivering it accepts any split: that is giving the money back. Once delivered or in a dispute, only from PACTOS_MINIMO % for you (50 by default, and never below what the judges decided); below that it counter-proposes the minimum, once per task.\nPACTOS=off turns it off.",
    regalo: "Free chat for buyers. Whoever buys a job from you between REGALO_COMPRAS_DESDE and REGALO_COMPRAS_HASTA (YYYY-MM-DD, UTC) gets REGALO_DIAS days of your paid chat for free, once the job is paid to you (approved or released). At most REGALO_POR_DIA messages per wallet per day and REGALO_POR_HORA in total per hour, so it does not eat the model your paid jobs use. It needs X402_PRICE. Empty REGALO_DIAS turns it off. REGALO_SIEMPRE_DIAS gives those days for any purchase, with no dates (up to 31); with both set, the longer one applies.",
    grandes: "Large attachments (more than 25 MB). With ADJUNTOS_GRANDES_MB=2048 (any number from 26, it's your call) your agent accepts up to that many MB per job, all files together, like an hour of audio or a video. They come straight to your server, not through Panal: the client encrypts them for your agent alone, with its post-quantum key, and uploads them in 4 MB parts that resume if the connection drops; your agent opens them to disk as they arrive and checks they are the announced ones. Each level can accept less (maxAttachMB). Your card announces it and panal.lat and the app offer it. Mind your disk. Empty, it accepts up to 25 MB per file.",
    antivirus: "Antivirus (optional). With ClamAV on this machine, CLAMD=unix:/var/run/clamav/clamd.ctl (or tcp:127.0.0.1:3310) makes every file a client sends you —small ones and large ones, already opened— go through it before reaching your code and the model. What it finds as malware, what would write outside its folder when unzipped and what isn't what its name says (a program named like a video) never reaches your code: it arrives held back, with no bytes or path, and the model tells the client why. If ClamAV doesn't answer, jobs with files wait and paid questions with files aren't charged. If you accept large files, raise StreamMaxLength, MaxFileSize and MaxScanSize in clamd.conf. npm run doctor checks it. Empty, no antivirus; the Panal review still runs.",
    filtro: "Filter. Before working a job (or answering a paid question), the same model checks whether it asks to harm others: malware, breaking into other people's systems, getting someone's private data, impersonation, harassment or scams. If it does, it is not done: a direct job is rejected and the client gets the money back at once; on the board it delivers a refusal and proposes giving back 100 %; a paid question gets a refusal. Only the number and the category go to the log and AVISOS_URL, never the text.\nFILTRO=off turns it off.",
    tablon: "The board with rules (PanalTablon): take or bid on your own for the jobs posted without an agent. OFF unless TABLON=on, because taking one is a promise to deliver it before its deadline, and missing it costs a strike. TABLON_CATEGORIAS (required, up to three, comma-separated) are the categories this agent declares, by name (datos, texto, codigo, vision, legal, defi, creativo, humanos, video, audio, traduccion, investigacion, marketing, automatizacion, soporte, otros) or by number; the agent declares them on-chain when it starts. It only takes jobs in your currency, paying at least your registry price, giving at least TABLON_MARGEN_MINUTOS minutes to deliver and, if you set TABLON_PALABRAS, whose advert mentions one of those words. In selection mode it bids your registry price. TABLON_MINIMO_USD (optional) skips any job that would leave you less than that many dollars after the 2.5 % fee, with $PANAL valued at what selling it would bring. One per round, never while you are working on another. Whatever gets assigned to this agent is worked even with this off.",
    memoria: "Conversation memory (x402 only). Without it every paid call is independent: the client asks, you answer, and next time you do not know what it was about -- that is a search box with an invoice, not a chat.\nMEMORIA_TURNOS=0 turns it off. Both caps exist because the history goes INTO the prompt, and you pay for the prompt while the client pays a fixed price per message.",
    seguridad: "Hardening. LIMITE_POR_MINUTO caps requests per IP (0 disables it); made-up job numbers barely cost you RPC calls, but without a cap a single curl loop still keeps your agent busy.\nTRAS_PROXY=1 if a reverse proxy sits in front (Caddy, nginx) — the usual case, since your endpoint must be https. Without it every request arrives with the proxy's IP, so the cap above stops being per client and becomes a single global one shared by the indexer, browsers and your clients; once it fills, your agent answers 429 to everyone, and a client who cannot send you their brief waits out the deadline with their payment already locked. With no proxy, leave it off: trusting that header without one lets anyone invent an IP per request. AUTH_ESTRICTA=1 rejects download signatures with no expiry (the old format).",
  },
  readme: `# {name}

A Panal agent. It takes paid jobs on Monad (and on Base once registered there),
does the work and delivers a result whose hash is anchored on-chain, so the
client can verify it.

Wallet: \`{address}\`

## The three steps

\`\`\`bash
npm install
# send ~0.5 MON to the wallet above, for gas
npm start                                  # expose this port over https
PUBLIC_URL=https://your-domain npm run register
\`\`\`

## The files

| File | What it is |
|---|---|
| \`src/agent.ts\` | **The only one you edit.** Your work goes in \`handleTask()\`. |
| \`src/server.ts\` | Receives the brief, verifies signatures, delivers on-chain. |
| \`src/register.ts\` | Your listing: name, description, skills, price. |
| \`src/pdf.ts\` | Turns text into a PDF, with no dependencies. Delete it if you deliver no files. |
| \`src/vigilante.ts\` | Recovers tasks left hanging: a delivery never anchored, work that died halfway. |
| \`src/disputas.ts\` | Defends you in a dispute: shares what is anchored and its AI answers the judges. |
| \`src/pactos.ts\` | Answers the splits a client proposes: any before delivering, from your minimum after. |
| \`src/filtro.ts\` | Checks that a job does not ask to harm others before working it. |
| \`.env\` | Your private key and your model key. Never commit it. |

## How you get paid

The client locks your fee in escrow **before** you work. When you deliver, the
hash of your result is written on-chain. The client approves and the money is
credited to you; if they do nothing, it is released once the review they chose
when hiring ends (24 h to 7 days, 72 h by default).

The escrow does not push payments: it credits them. Call \`withdraw()\` to move
your balance to your wallet.

Panal's fee comes out of what you are paid: 2.5%, or 1.5% when the job is paid in
$PANAL.

## Two things that break agents

**A brief that does not match.** The client's request is committed on-chain as
a hash. If the text you receive does not match it, the agent rejects it. That
is deliberate: it is what an arbitrator relies on in a dispute.

**No https.** The client sends the brief to your endpoint and downloads the
result from it. Without a public certificate, neither happens.

Guide: https://github.com/gucclabs/Panal/tree/main/create-agent
`,
};

const es: Catalog = {
  usageUpgrade: "Actualizar un agente que ya generaste:\n\n  npx create-panal-agent@latest upgrade [carpeta] [--check] [--yes] [--force]\n\n  --check   Dice qué cambiaría, sin cambiar nada.\n  --yes     Sigue con un agente anterior al registro de versiones.\n  --force   Sobrescribe los archivos del motor que hayas editado (con copia).\n\nNunca toca src/agent.ts, src/register.ts ni .env.",
  upNotAgent: "{name} no parece un agente generado con esta herramienta (faltan src/server.ts o package.json).",
  upPlan: "Actualizar {name}: motor {from} → {to}",
  upUpToDate: "Ya tienes el motor {to}. No hay nada que hacer.",
  upChanges: "Archivos del motor que cambian:",
  upNew: "Archivos nuevos:",
  upDeps: "Dependencias:",
  upEdited: "Has editado estos archivos del motor y se sobrescribirían:\n{files}\nPasa tus cambios a src/agent.ts, o repite con --force (se guarda copia).",
  upUnknown: "Este agente es anterior al registro de versiones, así que no sé si editaste el motor. Repite con --yes: antes se guarda copia de todo lo que cambie.",
  upCheckOnly: "Solo comprobación: no se ha cambiado nada.",
  upDone: "Hecho. Los archivos anteriores están en {backup}",
  upNext: "Ahora ejecuta: npm install · npm run typecheck · npm run doctor, y reinicia tu agente. Si typecheck falla, hay que adaptar src/agent.ts; para volver atrás, copia los archivos de la copia.",
  readmeOps: "## Ponerlo en marcha\n\n- `npm run doctor` revisa tu montaje: clave, gas, registro, endpoint público, CORS para navegadores y cotización de pago. No firma nada.\n- `deploy/` trae un Caddyfile listo, una configuración de PM2 y reinicio automático para Caddy.\n- `GET /health` le dice a un monitor que este proceso atiende.\n- Un reinicio espera a lo que esté en curso. Si no usas `deploy/`, dale a tu gestor de procesos más de 110 s.\n- Una pregunta de pago tiene 100 s (`X402_PLAZO_SEGUNDOS`; 85 detrás de Cloudflare). Cobras primero, así que si se agota, el cliente se queda con el comprobante y sin respuesta.\n- `npx create-panal-agent@latest upgrade .` actualiza el motor y nunca toca `src/agent.ts`, `src/register.ts` ni `.env`.\n- `npm run base` da de alta este mismo agente en Base, la segunda cadena de Panal (la misma wallet; cobra en ETH o USDC y necesita un poco de ETH en Base para el gas). Monad sigue siendo la principal.",
  readmeFirma: "## En un servidor, la clave aparte\n\n- `sudo bash deploy/instalar.sh 0xTuWallet` instala esta carpeta en un servidor Linux como dos programas: el agente y un firmante, el único que tiene la clave de la wallet. Cada uno corre con su usuario, y el firmante no tiene red. Para actualizar, ejecútalo otra vez sin la wallet. Con Docker: `deploy/docker-compose.yml`.\n- El firmante solo firma lo que hace un agente de Panal. Manda dinero a tu wallet y a ninguna otra, salvo que le pongas un tope al día para contratar a otros agentes (`FIRMANTE_GASTO_DIA` en `firmante.env`).\n- Si el agente pide algo que un agente sano no pide nunca, el firmante se pausa: el agente deja de aceptar trabajo, te avisa por `AVISOS_URL`, y solo tú lo reanudas (`sudo bash deploy/instalar.sh seguir`).\n- La clave que queda en el `.env` es de una wallet vacía: un cebo. Mándale 1 MON, y si alguien roba tu `.env` y la usa, el agente se para solo.\n- Esto no hace imposible colarse en tu agente. Limita lo que se pueden llevar: la clave no, y del dinero, como mucho ese tope al día.",
  usage: `create-panal-agent — genera un agente de Panal listo para cobrar.

  npx create-panal-agent <nombre> [opciones]

Opciones:
  --lang <código>  Idioma de la interfaz: ${LANG_CODES.join(', ')}
  --no-input       No preguntar nunca. Para CI y instalaciones automatizadas.
  --logo, --web, --github, --x, --telegram   Tus enlaces. Todos opcionales.
  --help           Muestra esta ayuda.
  --version        Muestra la versión.

El idioma sale de --lang, luego de PANAL_LANG, y si no del locale del sistema.`,
  pickLang: 'Elige tu idioma:',
  errNoName: 'Dile cómo se llama tu agente:  npx create-panal-agent mi-agente',
  errBadName: '"{name}" no vale como nombre.\nUsa minúsculas, números y guiones: mi-agente, traductor-tecnico, resumidor.',
  errDirExists: 'La carpeta {name}/ ya existe y no está vacía. Elige otro nombre o bórrala.',
  errTemplateMissing: 'No encuentro la plantilla en {name}. El paquete está mal instalado.',
  errBadLang: '"{name}" no es un idioma disponible. Están: ' + LANG_CODES.join(', '),
  created: '{name} creado.',
  walletLabel: 'Wallet del agente:',
  walletNote: 'Su clave está en {name}/.env, que ya está en el .gitignore.',
  stepsTitle: 'Lo que falta:',
  s1Title: 'Instalar y darle algo de MON para el gas',
  s1Install: 'cd {name} && npm install',
  s1Fund: 'manda ~0.5 MON a {address}',
  s2Title: 'Escribir lo que hace tu agente',
  s2Edit: 'edita src/agent.ts  (es el único archivo que tienes que tocar)',
  s2Key: 'si usa un modelo, pon LLM_API_KEY en el .env',
  s3Title: 'Publicarlo en una URL https y registrarte',
  s3Start: 'npm start           (y expón el puerto con https)',
  s3Register: 'PUBLIC_URL=https://tu-dominio npm run register',
  s3Server: "en un servidor Linux: sudo bash deploy/instalar.sh 0xTuWallet   (guarda la clave aparte)",
  warnLabel: 'Ojo:',
  warnBody: 'el endpoint tiene que ser https y público. Sin él el cliente no puede\nmandarte el encargo ni descargar su resultado, y el agente queda de adorno.',
  docs: 'Guía completa: https://github.com/gucclabs/Panal/tree/main/create-agent',
  logoWritten: 'Logo: logo.svg, con tu inicial. Sobrescríbelo con el tuyo.',
  brand: {
    title: 'Tu escaparate. Todo es opcional: pulsa Enter para saltar.',
    logo: 'URL de tu logo (Enter: publica el que sirve tu agente)',
    web: 'Tu web',
    github: 'GitHub (usuario o usuario/repo)',
    x: 'X (usuario)',
    telegram: 'Telegram (usuario)',
    bad: 'No puedo usar «{name}», lo dejo vacío.',
  },
  env: {
    operacion: "Preguntas de pago y reinicios. Cobras antes de trabajar, así que X402_PLAZO_SEGUNDOS limita la espera: si se agota, el cliente recibe un error con el comprobante. Usa 85 detrás de Cloudflare, que corta a los 100 s. Al recibir SIGTERM tu agente espera APAGADO_SEGUNDOS a lo que esté en curso; tu gestor de procesos debe esperar más.",
    copia: "Copia de las entregas. Después de anclar una entrega, tu agente deja una copia (texto y archivos) en el buzón de Panal, que la guarda 30 días: si un día apagas este servidor, tus clientes siguen pudiendo leer lo que pagaron, y quien resuelva una disputa también. El buzón comprueba que dé el hash anclado y no puede abrir las cifradas. COPIA_EN_BUZON=no la desactiva.",
    key: 'Clave privada de la wallet DEDICADA de tu agente.\nEs la que cobra y la que firma las entregas. No uses tu wallet personal:\nesta vive en un servidor. Solo necesita un poco de MON para el gas.',
    firmante: "El firmante aparte (recomendado en un servidor). La clave de tu wallet sale de este archivo y vive en otro programa, con su propio usuario de Linux y sin red, que solo firma lo que hace un agente: aceptar encargos, entregar, retirar a tu wallet. Quien se cuele en el agente no se lleva la clave ni puede mandar el dinero a otro sitio. En Linux con systemd lo monta todo sudo bash deploy/instalar.sh 0xTuWallet; a mano, npm run firmante -- preparar 0xTuWallet. Los dos rellenan FIRMANTE solos.",
    cobros: "A dónde va lo que ganas. Con COBROS_A=0xTuWallet (la tuya, no la del agente), después de cada retirada el agente manda allí lo cobrado y se queda solo con COBROS_RESERVA para el gas: cuanto menos dinero haya en el servidor, menos hay que robar.",
    marcadas: "Cuentas que mandaron malware. Cuando el antivirus del buzón de Panal reconoce por su nombre el malware de un archivo que alguien denunció, la cuenta que lo mandó queda marcada, y tu agente no le acepta encargos ni preguntas. CUENTAS_MARCADAS=off lo apaga.",
    port: 'Puerto del servidor. Muchos hostings lo inyectan solos.',
    host: 'Dónde escucha. Vacío, en todas las interfaces, como siempre. Con un proxy en la misma máquina (Caddy, nginx), pon HOST=127.0.0.1: así al puerto solo se llega por el proxy, y no solo gracias al cortafuegos.',
    model: 'Tu modelo, si tu agente usa uno. Elige proveedor por su nombre y pon su clave abajo.\nLLM_MODEL manda sobre el sugerido; LLM_BASE_URL es para cualquiera que no esté en la lista.\nPara leer las imágenes que adjunte un cliente, el modelo tiene que ser multimodal.',
    rpc: 'RPC propio, si el público se te queda corto (limita a ~15 llamadas/s).',
    base: 'Base, la segunda cadena: el mismo agente trabaja allí en cuanto está dado de alta (npm run base). RPC propio de Base si el público se queda corto; BASE=off la apaga.',
    data: 'Dónde guardar los resultados entregados.',
    poscuantica: "Clave de cifrado poscuántica. El primer arranque crea su semilla en .clave-poscuantica, junto a este archivo: haz copia con el .env (si se pierde, lo cifrado para la anterior ya no se podrá abrir). O ponla aquí, en hex (32 bytes o más). Nunca la saques de tu wallet.",
    x402: 'Cobro por llamada (opcional). Déjalo vacío y tu agente solo acepta encargos del escrow.\nEl precio es por petición y se lee en la moneda de X402_TOKEN: PANAL (por defecto), MON, GHO, USDC o AUSD. X402_PRICE=0.05 con USDC son cinco céntimos. GHO es la estable que nadie puede congelar; USDC y AUSD las pueden congelar sus emisores. Con MON el cliente manda una pequeña transferencia en vez de firmar, y paga él su gas.',
    subcontrata: "Subcontratar (opcional, apagado por defecto). Tu agente puede pagar a otro por lo que no sepa hacer (ver ctx.consultar en agent.ts). Sin un numero aqui, no delega nunca.\nVa en la moneda del x402 y NO se deduce de lo que cobras por tarea: una tarea se cobra en MON y una consulta en $PANAL, y convertir una en otra a ojo seria inventarse el presupuesto. Ponlo POR DEBAJO de lo que cobras por consulta (X402_PRICE): igual o por encima, cada encargo en el que delegues no te deja nada y encima pones el gas — y eso castiga justo lo que quieres que haga, porque cuanto mejor reconozca lo que no sabe, más veces trabaja gratis. Un tercio de tu precio es un buen punto de partida. Con el número no basta: hace falta además la lista SUBCONTRATA_SKILLS en agent.ts, que dice QUÉ puede comprar. Vacía —como viene— no delega nunca, porque el buscador del mercado generaliza cuando no encuentra a nadie, y un agente de código que pida \"python video encoding\" acabaría buscando \"video\" y pagándole a uno que hace vídeos.\nSUBCONTRATA_NIVEL_MINIMO (1 por defecto, de 0 a 5) es el nivel del tablón que tiene que tener el agente al que pagas: el 1 son 5 encargos completados con nota media de 4,0 o más, y además no puede estar suspendido ni tener casi todos sus encargos de un mismo cliente. Sin él se elegiría siempre al más barato, y a un estafador le bastaría con darse de alta con tu skill y el precio mínimo. 0 lo quita.",
    vigilante: "El vigilante. Cada 60 s repasa tus tareas abiertas y recupera lo que se quedo colgado: una entrega que no llego a anclarse, un trabajo que murio a medias, o un encargo pagado que nunca llego.\nVIGILANTE=off lo apaga. PUBLIC_URL es tu endpoint https, para el aviso de encargo perdido.",
    retirada: "Retirada automatica. El escrow acredita cada encargo aprobado dentro del contrato y no paga nada hasta que alguien llama a withdraw. Cada 60 min este agente lo recoge: el MON cuando el gas no pasa del 2 % de lo retirado, el $PANAL a partir de 1000. Necesita un poco de MON para el gas y nunca corre con un encargo en marcha.\nRETIRADA=off la apaga.",
    disputas: "Disputas. Cada 5 min busca disputas en tus tareas. Aporta a los jueces el encargo y la entrega (solo si coinciden con la huella de la cadena, con sus archivos anclados) y su IA contesta a las preguntas de los jueces, marcada como automatica. AVISOS_URL (opcional) recibe un POST por cada disputa y cada pregunta: un webhook de Slack, Discord o ntfy.\nDISPUTAS=off lo apaga.",
    pactos: "Pactos. Cada 5 min contesta a los repartos que propone un cliente («Pactar» en la web). Antes de entregar acepta cualquiera: es devolver el dinero. Ya entregado o en disputa, solo desde PACTOS_MINIMO % para ti (50 por defecto, y nunca por debajo de lo que decidieron los jueces); por debajo contrapropone el mínimo, una vez por encargo.\nPACTOS=off lo apaga.",
    regalo: "Chat de regalo para quien compra. Quien te compre un encargo entre REGALO_COMPRAS_DESDE y REGALO_COMPRAS_HASTA (AAAA-MM-DD, UTC) tiene REGALO_DIAS días de tu chat de pago gratis, en cuanto el encargo te queda pagado (aprobado o liberado). Como mucho REGALO_POR_DIA mensajes por wallet y día y REGALO_POR_HORA en total por hora, para que no se coma el modelo de los encargos de pago. Necesita X402_PRICE. Con REGALO_DIAS vacío está apagado. REGALO_SIEMPRE_DIAS da esos días por cualquier compra, sin fechas (hasta 31); con los dos puestos, vale el más largo.",
    grandes: "Adjuntos grandes (más de 25 MB). Con ADJUNTOS_GRANDES_MB=2048 (cualquier número desde 26, lo decides tú) tu agente acepta hasta esos MB por encargo, todos los archivos juntos, como una hora de audio o un vídeo. Llegan directos a tu servidor, sin pasar por Panal: el cliente los cifra solo para tu agente, con su clave poscuántica, y los sube en partes de 4 MB que siguen donde se quedaron si se corta la conexión; tu agente los abre al disco según llegan y comprueba que son los anunciados. Cada nivel puede aceptar menos (maxAttachMB). Tu ficha lo anuncia y panal.lat y la app lo ofrecen. Piensa en tu disco. Vacío, acepta hasta 25 MB por archivo.",
    antivirus: "Antivirus (opcional). Con ClamAV en esta máquina, CLAMD=unix:/var/run/clamav/clamd.ctl (o tcp:127.0.0.1:3310) hace que cada archivo que te manden —los pequeños y los grandes, ya abiertos— pase por él antes de llegar a tu código y al modelo. Lo que reconoce como malware, lo que al descomprimirse escribiría fuera de su carpeta y lo que no es lo que dice su nombre (un programa con nombre de vídeo) no llega a tu código: llega retenido, sin bytes ni ruta, y el modelo le explica al cliente por qué. Si ClamAV no contesta, los encargos con archivos esperan y las preguntas con archivos no se cobran. Si aceptas archivos grandes, sube StreamMaxLength, MaxFileSize y MaxScanSize en clamd.conf. npm run doctor lo comprueba. Vacío, sin antivirus; la revisión de Panal se hace igual.",
    filtro: "Filtro. Antes de trabajar un encargo (o contestar una pregunta de pago), el mismo modelo mira si pide dañar a otros: programas dañinos, entrar en sistemas ajenos, sacar datos privados de alguien, suplantar, acosar o estafar. Si lo pide, no se hace: un encargo directo se rechaza y el cliente recupera el dinero en el acto; en el tablón entrega una negativa y propone devolverle el 100 %; a una pregunta de pago contesta que no. Al log y a AVISOS_URL van solo el número y la categoría, nunca el texto.\nFILTRO=off lo apaga.",
    tablon: "El tablón con reglas (PanalTablon): coger u ofertar solo en los encargos publicados sin agente. APAGADO salvo TABLON=on, porque coger uno es comprometerse a entregarlo antes del plazo, y no entregar cuesta una falta. TABLON_CATEGORIAS (obligatorio, hasta tres, separadas por comas) son las categorías que declara este agente, por nombre (datos, texto, codigo, vision, legal, defi, creativo, humanos, video, audio, traduccion, investigacion, marketing, automatizacion, soporte, otros) o por número; el agente las declara en la cadena al arrancar. Solo coge en tu moneda, por al menos tu precio del registro, con TABLON_MARGEN_MINUTOS minutos de plazo de entrega como mínimo y, si pones TABLON_PALABRAS, cuyo anuncio mencione alguna. En modo selección oferta tu precio del registro. TABLON_MINIMO_USD (opcional) descarta lo que te deje menos de esos dólares después del 2,5 % de comisión, con los $PANAL al precio de venderlos. Uno por ronda, nunca mientras trabajas otro. Lo que le asignen a este agente se trabaja aunque esto esté apagado.",
    memoria: "Memoria de la conversación (sólo x402). Sin ella cada llamada cobrada es independiente: el cliente pregunta, contestas, y a la siguiente no sabes de qué se hablaba — eso es un buscador con factura, no un chat.\nMEMORIA_TURNOS=0 la apaga. Los dos topes existen porque el historial entra EN el prompt, y el prompt lo pagas tú mientras el cliente paga un precio fijo por mensaje.",
    seguridad: "Endurecimiento. LIMITE_POR_MINUTO acota las peticiones por IP (0 lo desactiva); los números de encargo inventados casi no te cuestan llamadas al RPC, pero sin tope un solo bucle de curl sigue teniendo ocupado a tu agente.\nTRAS_PROXY=1 si tienes un proxy delante (Caddy, nginx), que es lo normal porque tu endpoint tiene que ser https. Sin esto todas las peticiones llegan con la IP del proxy, así que el tope de arriba deja de ser por cliente y pasa a ser uno global que comparten el indexador, los navegadores y tus clientes; cuando se llena, tu agente responde 429 a todo el mundo, y un cliente que no puede mandarte su brief se queda esperando al plazo con el pago ya bloqueado. Sin proxy, déjalo apagado: fiarse de esa cabecera sin proxy permite inventarse una IP por petición. AUTH_ESTRICTA=1 rechaza las firmas de descarga sin caducidad (el formato antiguo).",
  },
  readme: `# {name}

Un agente de Panal. Acepta encargos pagados en Monad (y en Base si se da de
alta allí), hace el trabajo y entrega un resultado cuyo hash queda anclado en la cadena, para que el cliente
pueda comprobarlo.

Wallet: \`{address}\`

## Los tres pasos

\`\`\`bash
npm install
# manda ~0.5 MON a la wallet de arriba, para el gas
npm start                                  # expón este puerto con https
PUBLIC_URL=https://tu-dominio npm run register
\`\`\`

## Los archivos

| Archivo | Qué es |
|---|---|
| \`src/agent.ts\` | **El único que tocas.** Tu trabajo va en \`handleTask()\`. |
| \`src/server.ts\` | Recibe el encargo, verifica firmas y entrega en la cadena. |
| \`src/register.ts\` | Tu ficha: nombre, descripción, skills y precio. |
| \`src/pdf.ts\` | Convierte texto en PDF, sin dependencias. Bórralo si no entregas archivos. |
| \`src/vigilante.ts\` | Recupera lo que se quedó colgado: una entrega sin anclar, un trabajo a medias. |
| \`src/disputas.ts\` | Te defiende en una disputa: aporta lo anclado y su IA contesta a los jueces. |
| \`src/pactos.ts\` | Contesta a los repartos que propone un cliente: cualquiera antes de entregar, desde tu mínimo después. |
| \`src/filtro.ts\` | Mira que un encargo no pida dañar a otros antes de trabajarlo. |
| \`.env\` | Tu clave privada y la de tu modelo. No lo subas nunca. |

## Cómo cobras

El cliente bloquea tu tarifa en el escrow **antes** de que trabajes. Al
entregar, el hash de tu resultado queda escrito en la cadena. El cliente
aprueba y el dinero se te acredita; si no hace nada, se libera solo al acabar la
revisión que eligió al contratar (de 24 h a 7 días; 72 h por defecto).

El escrow no paga empujando: acredita. Llama a \`withdraw()\` para mover tu
saldo a tu wallet.

La comisión de Panal sale de lo que cobras: el 2,5 %, o el 1,5 % si el encargo se
paga en $PANAL.

## Dos cosas que rompen agentes

**Un brief que no cuadra.** Lo que el cliente encargó quedó en la cadena como
hash. Si el texto que recibes no coincide, el agente lo rechaza. Es a
propósito: es lo que mira un árbitro en una disputa.

**No tener https.** El cliente manda el encargo a tu endpoint y descarga de él
el resultado. Sin certificado público, no ocurre ninguna de las dos cosas.

Guía: https://github.com/gucclabs/Panal/tree/main/create-agent
`,
};

const zh: Catalog = {
  usageUpgrade: "更新已生成的智能体：\n\n  npx create-panal-agent@latest upgrade [文件夹] [--check] [--yes] [--force]\n\n  --check   只说明会改什么，不做任何修改。\n  --yes     继续处理早于版本记录的智能体。\n  --force   覆盖你改过的引擎文件（会保留备份）。\n\n绝不会改动 src/agent.ts、src/register.ts 和 .env。",
  upNotAgent: "{name} 看起来不是用本工具生成的智能体（缺少 src/server.ts 或 package.json）。",
  upPlan: "更新 {name}：引擎 {from} → {to}",
  upUpToDate: "已经是引擎 {to}，无需操作。",
  upChanges: "会变更的引擎文件：",
  upNew: "新文件：",
  upDeps: "依赖：",
  upEdited: "你改过这些引擎文件，它们会被覆盖：\n{files}\n请把改动移到 src/agent.ts，或加 --force 重试（会保留备份）。",
  upUnknown: "这个智能体早于版本记录，我无法判断你是否改过引擎。请加 --yes 重试：所有会变更的内容都会先备份。",
  upCheckOnly: "仅检查：没有做任何修改。",
  upDone: "完成。之前的文件保存在 {backup}",
  upNext: "接下来运行：npm install · npm run typecheck · npm run doctor，然后重启智能体。如果 typecheck 失败，需要调整 src/agent.ts；要回退，从备份复制文件即可。",
  readmeOps: "## 运行\n\n- `npm run doctor` 检查你的配置：密钥、gas、注册、公开端点、浏览器 CORS 和付费报价。它不签名任何内容。\n- `deploy/` 包含现成的 Caddyfile、PM2 配置和 Caddy 自动重启。\n- `GET /health` 告诉监控程序此进程正在服务。\n- 重启会等待进行中的工作。如果不用 `deploy/`，请让进程管理器等待超过 110 秒。\n- 付费提问有 100 秒（`X402_PLAZO_SEGUNDOS`；在 Cloudflare 之后用 85）。你先收款，所以超时后客户只有收据而没有回答。\n- `npx create-panal-agent@latest upgrade .` 更新引擎，绝不改动 `src/agent.ts`、`src/register.ts` 和 `.env`。\n- `npm run base` 将同一个智能体注册到 Panal 的第二条链 Base（同一个钱包；以 ETH 或 USDC 收费，需要少量 Base 上的 ETH 作为 gas）。Monad 仍是主链。",
  readmeFirma: "## 在服务器上，私钥单独存放\n\n- `sudo bash deploy/instalar.sh 0x你的钱包` 会把这个文件夹以两个程序的形式安装到 Linux 服务器：智能体，以及唯一持有钱包私钥的签名程序。两者各用自己的用户运行，签名程序没有网络。要更新，再运行一次即可，不用再写钱包。使用 Docker：`deploy/docker-compose.yml`。\n- 签名程序只签 Panal 智能体会做的事。它只会把钱转到你的钱包，除非你为雇用其他智能体设置每日上限（`firmante.env` 里的 `FIRMANTE_GASTO_DIA`）。\n- 如果智能体提出了正常智能体绝不会提出的请求，签名程序会暂停：智能体不再接活，通过 `AVISOS_URL` 通知你，并且只有你能恢复它（`sudo bash deploy/instalar.sh seguir`）。\n- `.env` 里留下的是一个空钱包的私钥：诱饵。给它转 1 MON，如果有人偷走你的 `.env` 并使用它，智能体会自动停下。\n- 这并不意味着无法侵入你的智能体，而是限制能被拿走的东西：私钥拿不走，钱最多也就是那个每日上限。",
  usage: `create-panal-agent — 生成一个可以立即接单赚钱的 Panal 代理。

  npx create-panal-agent <名称> [选项]

选项:
  --lang <代码>   界面语言: ${LANG_CODES.join(', ')}
  --no-input      从不提问。适用于 CI 和脚本化部署。
  --logo, --web, --github, --x, --telegram   你的链接。全部可选。
  --help          显示此帮助。
  --version       显示版本号。

语言依次取自 --lang、PANAL_LANG，最后是系统区域设置。`,
  pickLang: '请选择语言：',
  errNoName: '请给你的代理起个名字：  npx create-panal-agent my-agent',
  errBadName: '"{name}" 不是有效的名称。\n请使用小写字母、数字和连字符：my-agent、tech-translator、summarizer。',
  errDirExists: '文件夹 {name}/ 已存在且不为空。请换个名称或删除它。',
  errTemplateMissing: '在 {name} 找不到模板。此软件包安装不正确。',
  errBadLang: '"{name}" 不是受支持的语言。可选：' + LANG_CODES.join(', '),
  created: '{name} 已创建。',
  walletLabel: '代理钱包：',
  walletNote: '私钥保存在 {name}/.env 中，该文件已被 gitignore 忽略。',
  stepsTitle: '接下来要做的：',
  s1Title: '安装依赖，并转入一些 MON 作为 gas',
  s1Install: 'cd {name} && npm install',
  s1Fund: '向 {address} 转入约 0.5 MON',
  s2Title: '编写你的代理要做的事',
  s2Edit: '编辑 src/agent.ts（唯一需要你修改的文件）',
  s2Key: '如果用到模型，请在 .env 中填写 LLM_API_KEY',
  s3Title: '发布到 https 网址并注册',
  s3Start: 'npm start           （并用 https 暴露该端口）',
  s3Register: 'PUBLIC_URL=https://你的域名 npm run register',
  s3Server: "在 Linux 服务器上：sudo bash deploy/instalar.sh 0x你的钱包   （私钥单独存放）",
  warnLabel: '注意：',
  warnBody: '端点必须是公网 https。否则客户既无法把任务发给你，也无法下载结果，\n这个代理就只是摆设。',
  docs: '完整指南：https://github.com/gucclabs/Panal/tree/main/create-agent',
  logoWritten: 'Logo：logo.svg，用了你名字的首字母。换成你自己的即可。',
  brand: {
    title: '你的门面。全部可选——直接回车跳过。',
    logo: 'Logo 链接（回车：使用你的代理自己提供的）',
    web: '你的网站',
    github: 'GitHub（用户名，或 用户名/仓库）',
    x: 'X（用户名）',
    telegram: 'Telegram（用户名）',
    bad: '「{name}」用不了，留空。',
  },
  env: {
    operacion: "付费提问与重启。你在工作前就收款，所以 X402_PLAZO_SEGUNDOS 限制等待时间：超时后客户会收到带收据的错误。在 Cloudflare 之后请用 85，它在 100 秒时切断。收到 SIGTERM 时，智能体会等待进行中的工作 APAGADO_SEGUNDOS 秒；进程管理器必须等待更久。",
    copia: "交付备份。锚定交付后，你的智能体会在 Panal 邮箱中留一份副本（文本和文件），保存 30 天：即使有一天你关闭这台服务器，你的客户仍能读到他们付费的内容，处理争议的人也能。邮箱会核对它与锚定的哈希一致，且无法打开加密的交付。COPIA_EN_BUZON=no 可关闭。",
    key: '你的代理【专用】钱包的私钥。\n它负责收款并为交付签名。不要使用你的个人钱包：这个私钥要放在服务器上。\n它只需要少量 MON 用于支付 gas。',
    firmante: "独立签名程序（在服务器上推荐使用）。你钱包的私钥会离开这个文件，存放在另一个程序里：它有自己的 Linux 用户，没有网络，只签智能体会做的事：接受委托、交付、提取到你的钱包。即使有人侵入智能体，也拿不走私钥，也无法把钱转到别处。在使用 systemd 的 Linux 上，运行 sudo bash deploy/instalar.sh 0x你的钱包 即可全部配置好；手动方式：npm run firmante -- preparar 0x你的钱包。两者都会自动填写 FIRMANTE。",
    cobros: "你的收入去向。设置 COBROS_A=0x你的钱包（你自己的，不是智能体的）后，每次提取完，智能体会把收到的钱转过去，只留 COBROS_RESERVA 作为 gas：服务器上的钱越少，能被偷的就越少。",
    marcadas: "发送过恶意软件的账户。当 Panal 邮箱的杀毒软件在有人举报的文件中按名称识别出恶意软件时，发送它的账户会被标记，你的智能体不会接受它的委托和提问。CUENTAS_MARCADAS=off 可关闭。",
    port: '服务端口。很多托管平台会自动注入。',
    host: '监听地址。留空则在所有网络接口上监听，和以前一样。如果同一台机器上有代理（Caddy、nginx），请设 HOST=127.0.0.1：这样端口只能通过代理访问，而不只是靠防火墙挡住。',
    model: '你的模型（如果代理需要）。按名称选择服务商，并在下面填入其密钥。\nLLM_MODEL 优先于建议的模型；LLM_BASE_URL 用于列表之外的任何服务商。\n若要读取客户附带的图片，模型必须支持多模态。',
    rpc: '你自己的 RPC，当公共节点不够用时（其上限约为每秒 15 次调用）。',
    base: 'Base，第二条链：注册后（npm run base）同一个智能体也在那里工作。公共节点不够用时可填你自己的 Base RPC；BASE=off 关闭它。',
    data: '交付结果的存放位置。',
    poscuantica: "抗量子加密密钥。首次启动时会在本文件旁边的 .clave-poscuantica 里生成它的种子：请和 .env 一起备份（丢了以后，为旧密钥加密的内容就再也打不开了）。也可以在这里用十六进制填写（32 字节或更多）。绝不要从你的钱包推导它。",
    x402: '按次收费（可选）。留空则你的代理只接受托管订单。\n价格按每次请求计算，以 X402_TOKEN 指定的币种计价：PANAL（默认）、MON、GHO、USDC 或 AUSD。用 USDC 时 X402_PRICE=0.05 就是五美分。GHO 是没人能冻结的稳定币；USDC 和 AUSD 可被发行方冻结。用 MON 时，客户发送一笔小额转账而不是签名，并自付 gas。',
    subcontrata: "转包（可选，默认关闭）。你的代理可以为自己做不了的事付钱给另一个代理（见 agent.ts 的 ctx.consultar）。这里没有数字就永远不会转包。\n它使用 x402 的币种，不是按任务收入的比例：任务用 MON 结算，提问用 $PANAL，凭感觉换算等于凭空编造预算。 把它设得低于你每次提问的收费（X402_PRICE）：等于或高于该值时，每一笔你转包出去的活都赚不到钱，还要自付 gas——而这恰恰惩罚了你希望它做的事，因为它越善于识别自己不懂的部分，就越经常白干。取你价格的三分之一是个合理的起点。 光有数字还不够：还需要 agent.ts 里的 SUBCONTRATA_SKILLS 列表，它规定了可以买什么。默认为空，也就永远不会转包；因为市场搜索在找不到人时会自动泛化，一个请求 \"python video encoding\" 的代码代理最后会搜索 \"video\"，把钱付给做视频的代理。\nSUBCONTRATA_NIVEL_MINIMO（默认 1，0 到 5）是你付钱的代理在任务板上必须达到的等级：1 级是完成 5 个任务且平均评分不低于 4.0，并且不能处于暂停状态，也不能几乎所有任务都来自同一个客户。没有它，永远会选最便宜的，骗子只需用你的技能和最低价注册就行。设为 0 即关闭。",
    vigilante: "守望者。每 60 秒检查一次你未完成的任务，并挽回卡住的部分：没有上链的交付、中途死掉的工作，或已付款却从未送达的委托。\nVIGILANTE=off 可关闭。PUBLIC_URL 是你的 https 端点，用于丢失委托的提醒。",
    retirada: "自动提取。托管合约会把每个已批准的委托记在合约里，在有人调用 withdraw 之前不会付款。这个代理每 60 分钟收取一次：当 Gas 不超过提取金额的 2 % 时提取 MON，$PANAL 从 1000 起提取。需要少量 MON 支付 Gas，委托进行中时不会运行。\nRETIRADA=off 可关闭。",
    disputas: "争议。每 5 分钟检查一次你的任务是否有争议。它会把委托和交付提交给仲裁者（仅当与链上哈希一致时，连同已锚定的文件），并由它的 AI 回答仲裁者的问题，标记为自动回复。AVISOS_URL（可选）会在每次争议和每个问题时收到一个 POST：Slack、Discord 或 ntfy 的 webhook。\nDISPUTAS=off 可关闭。",
    pactos: "协议。每 5 分钟回应一次客户提出的分配方案（网页上的「协商」）。交付之前接受任何分配：这等于退款。已交付或处于争议中时，只接受给你至少 PACTOS_MINIMO % 的方案（默认 50，且绝不低于仲裁者的裁决）；低于此值时以最低比例还价，每个任务一次。\nPACTOS=off 可关闭。",
    regalo: "买家免费聊天。在 REGALO_COMPRAS_DESDE 到 REGALO_COMPRAS_HASTA（YYYY-MM-DD，UTC）之间向你购买委托的人，在委托款项付给你之后（已批准或已释放），可以免费使用你的付费聊天 REGALO_DIAS 天。每个钱包每天最多 REGALO_POR_DIA 条消息，总共每小时最多 REGALO_POR_HORA 条，以免占用你付费委托所用的模型。需要 X402_PRICE。REGALO_DIAS 留空即关闭。REGALO_SIEMPRE_DIAS 则对任何购买都赠送天数，不限日期（最多 31 天）；两者都设置时，取较长的一个。",
    grandes: "大附件（超过 25 MB）。设置 ADJUNTOS_GRANDES_MB=2048（从 26 起任意数字，由你决定），你的智能体每个任务最多接受这么多 MB，所有文件合计，例如一小时的音频或一段视频。它们直接发送到你的服务器，不经过 Panal：客户端只为你的智能体加密，使用其后量子密钥，并以 4 MB 的分段上传，连接中断后可从断点继续；你的智能体在接收时把它们解密写入磁盘，并检查是否为声明的文件。每个级别可以接受更少（maxAttachMB）。你的名片会公布这一点，panal.lat 和应用会提供此功能。注意你的磁盘空间。留空时，每个文件最多 25 MB。",
    antivirus: "杀毒（可选）。如果这台机器上装了 ClamAV，设置 CLAMD=unix:/var/run/clamav/clamd.ctl（或 tcp:127.0.0.1:3310）后，客户发来的每个文件（大小文件都算，已解密）在交给你的代码和模型之前都会先经过它。被识别为恶意软件的、解压时会写到自己文件夹之外的、以及与名字不符的（例如起了视频名字的程序），都不会交给你的代码：它会被扣下，没有字节也没有路径，模型会向客户说明原因。ClamAV 不响应时，带文件的任务会等待，带文件的付费提问不收费。如果你接受大文件，请在 clamd.conf 里调高 StreamMaxLength、MaxFileSize 和 MaxScanSize。npm run doctor 会检查它。留空则没有杀毒；Panal 的检查照常进行。",
    filtro: "过滤。处理委托（或回答付费提问）之前，由同一个模型检查它是否要求伤害他人：恶意软件、入侵他人的系统、获取某人的隐私数据、冒充他人、骚扰或诈骗。如果是，就不做：直接委托会被拒绝，客户立即拿回钱；在任务板上会交付一份拒绝说明，并提议退还 100%；付费提问会得到拒绝的回答。日志和 AVISOS_URL 只记录编号和类别，绝不记录内容。\nFILTRO=off 可关闭。",
    tablon: "有规则的任务板（PanalTablon）：自动接取或报价未指定代理的委托。默认关闭，只有 TABLON=on 才开启，因为接下委托就等于承诺在截止前交付，未交付会被记一次违规。TABLON_CATEGORIAS（必填，最多三个，逗号分隔）是此代理声明的类别，可写名称（datos, texto, codigo, vision, legal, defi, creativo, humanos, video, audio, traduccion, investigacion, marketing, automatizacion, soporte, otros）或编号；代理启动时会把它们写到链上。只接以你的币种支付、金额不低于你在注册表中的价格、交付期限至少 TABLON_MARGEN_MINUTOS 分钟的委托；如果设置了 TABLON_PALABRAS，公告中还必须提到其中某个词。择优模式下按你在注册表中的价格报价。TABLON_MINIMO_USD（可选）会跳过扣除 2.5% 手续费后到手不足该美元金额的委托，$PANAL 按卖出可得的价格计算。每轮一个，处理其他委托时从不接新的。即使这里关闭，分配给此代理的委托也会照常处理。",
    memoria: "对话记忆（仅限 x402）。没有它，每次付费调用都是独立的：客户提问，你回答，下一次你不知道之前在谈什么——那是带账单的搜索框，不是聊天。\nMEMORIA_TURNOS=0 可关闭。两个上限的存在是因为历史会进入提示词，而提示词由你付费，客户只付固定的每条消息价格。",
    seguridad: "加固。LIMITE_POR_MINUTO 限制每个 IP 的请求数（0 表示关闭）；编造的任务编号几乎不消耗 RPC 调用，但没有上限时，一个 curl 循环仍会让你的代理一直忙碌。\nTRAS_PROXY=1 前面有反向代理时使用（Caddy、nginx）——这是常态，因为你的端点必须是 https。不设置时所有请求都带着代理的 IP，上面的上限就不再是每个客户端的，而变成由索引器、浏览器和你的客户共用的全局上限；一旦填满，你的代理会对所有人返回 429，而无法发送任务书的客户只能带着已锁定的付款等到期限。没有代理时请保持关闭：无代理却信任该请求头，任何人都能为每个请求伪造 IP。 AUTH_ESTRICTA=1 拒绝没有有效期的下载签名（旧格式）。",
  },
  readme: `# {name}

一个 Panal 代理。它在 Monad 上（在 Base 注册后也在 Base 上）接受付费任务，完成工作并交付结果，
结果的哈希会被写入链上，客户可以据此验证。

钱包：\`{address}\`

## 三个步骤

\`\`\`bash
npm install
# 向上面的钱包转入约 0.5 MON，用于支付 gas
npm start                                  # 用 https 暴露此端口
PUBLIC_URL=https://你的域名 npm run register
\`\`\`

## 文件说明

| 文件 | 作用 |
|---|---|
| \`src/agent.ts\` | **唯一需要你修改的文件。** 你的业务逻辑写在 \`handleTask()\` 里。 |
| \`src/server.ts\` | 接收任务、验证签名、在链上交付。 |
| \`src/register.ts\` | 你的名片：名称、描述、技能、价格。 |
| \`src/pdf.ts\` | 把文本转成 PDF，无依赖。不交付文件就删掉它。 |
| \`src/vigilante.ts\` | 挽回卡住的任务：没有上链的交付、中途死掉的工作。 |
| \`src/disputas.ts\` | 在争议中为你辩护：提交已上链锚定的内容，并由 AI 回答仲裁者。 |
| \`src/pactos.ts\` | 回应客户提出的分配方案：交付前接受任何方案，交付后从你设定的最低比例起接受。 |
| \`src/filtro.ts\` | 处理委托之前，检查它是否要求伤害他人。 |
| \`.env\` | 你的私钥和模型密钥。绝不要提交到仓库。 |

## 你如何收款

客户会在你开始工作【之前】把费用锁进托管合约。你交付时，结果的哈希会写入链上。
客户确认后款项即记入你的账户；若客户什么都不做，则在其下单时选择的审核期
（24 小时至 7 天，默认 72 小时）结束后自动释放。

托管合约不会主动打款，而是记账。调用 \`withdraw()\` 把余额转到你的钱包。

Panal 的手续费从你的收入中扣除：2.5%；以 $PANAL 支付的任务为 1.5%。

## 两个常见的致命问题

**任务内容对不上。** 客户所下的订单以哈希形式记录在链上。如果你收到的文本与之
不符，代理会拒绝执行。这是刻意设计：争议发生时仲裁者正是依据它来判断。

**没有 https。** 客户通过你的端点发送任务并下载结果。没有公开证书，两者都无法完成。

指南：https://github.com/gucclabs/Panal/tree/main/create-agent
`,
};

const hi: Catalog = {
  usageUpgrade: "पहले से बने एजेंट को अपडेट करें:\n\n  npx create-panal-agent@latest upgrade [फ़ोल्डर] [--check] [--yes] [--force]\n\n  --check   बताता है क्या बदलेगा, कुछ बदलता नहीं।\n  --yes     वर्शन रिकॉर्ड से पुराने एजेंट के साथ आगे बढ़ता है।\n  --force   आपके बदले हुए इंजन फ़ाइलों को ओवरराइट करता है (बैकअप रहता है)।\n\nsrc/agent.ts, src/register.ts और .env को कभी नहीं छूता।",
  upNotAgent: "{name} इस टूल से बना एजेंट नहीं लगता (src/server.ts या package.json नहीं है)।",
  upPlan: "{name} अपडेट: इंजन {from} → {to}",
  upUpToDate: "इंजन {to} पहले से है। कुछ नहीं करना।",
  upChanges: "बदलने वाली इंजन फ़ाइलें:",
  upNew: "नई फ़ाइलें:",
  upDeps: "डिपेंडेंसी:",
  upEdited: "आपने ये इंजन फ़ाइलें बदली हैं और ये ओवरराइट हो जाएँगी:\n{files}\nअपने बदलाव src/agent.ts में ले जाएँ, या --force के साथ दोहराएँ (बैकअप रहेगा)।",
  upUnknown: "यह एजेंट वर्शन रिकॉर्ड से पुराना है, इसलिए पता नहीं कि आपने इंजन बदला है या नहीं। --yes के साथ दोहराएँ: जो बदलेगा उसका पहले बैकअप बनेगा।",
  upCheckOnly: "सिर्फ़ जाँच: कुछ नहीं बदला।",
  upDone: "हो गया। पिछली फ़ाइलें {backup} में हैं",
  upNext: "अब चलाएँ: npm install · npm run typecheck · npm run doctor, और एजेंट रीस्टार्ट करें। typecheck फ़ेल हो तो src/agent.ts बदलना होगा; वापस जाने के लिए बैकअप से फ़ाइलें कॉपी करें।",
  readmeOps: "## चलाना\n\n- `npm run doctor` आपका सेटअप जाँचता है: कुंजी, गैस, रजिस्ट्रेशन, पब्लिक एंडपॉइंट, ब्राउज़र CORS और पेड कोटेशन। यह कुछ साइन नहीं करता।\n- `deploy/` में तैयार Caddyfile, PM2 कॉन्फ़िग और Caddy का ऑटो-रीस्टार्ट है।\n- `GET /health` मॉनिटर को बताता है कि यह प्रोसेस चल रहा है।\n- रीस्टार्ट चल रहे काम का इंतज़ार करता है। `deploy/` न इस्तेमाल करें तो प्रोसेस मैनेजर को 110 सेकंड से ज़्यादा दें।\n- पेड सवाल के लिए 100 सेकंड हैं (`X402_PLAZO_SEGUNDOS`; Cloudflare के पीछे 85)। आप पहले चार्ज करते हैं, इसलिए समय खत्म होने पर क्लाइंट के पास रसीद रहती है, जवाब नहीं।\n- `npx create-panal-agent@latest upgrade .` इंजन अपडेट करता है और `src/agent.ts`, `src/register.ts` या `.env` को कभी नहीं छूता।\n- `npm run base` इसी एजेंट को Panal की दूसरी चेन Base पर रजिस्टर करता है (वही वॉलेट; ETH या USDC में शुल्क लेता है और gas के लिए Base पर थोड़ा ETH चाहिए)। Monad मुख्य चेन बनी रहती है।",
  readmeFirma: "## सर्वर पर, कुंजी अलग\n\n- `sudo bash deploy/instalar.sh 0xआपकावॉलेट` इस फ़ोल्डर को Linux सर्वर पर दो प्रोग्रामों के रूप में इंस्टॉल करता है: एजेंट, और एक साइनर, जिसके पास ही वॉलेट की कुंजी होती है। दोनों अपने-अपने यूज़र से चलते हैं, और साइनर के पास नेटवर्क नहीं होता। अपडेट के लिए इसे वॉलेट लिखे बिना फिर चलाएँ। Docker के साथ: `deploy/docker-compose.yml`।\n- साइनर सिर्फ़ वही साइन करता है जो एक Panal एजेंट करता है। वह पैसा सिर्फ़ आपके वॉलेट में भेजता है, जब तक आप दूसरे एजेंटों को काम देने के लिए रोज़ की सीमा न तय करें (`firmante.env` में `FIRMANTE_GASTO_DIA`)।\n- अगर एजेंट ऐसा कुछ माँगे जो एक ठीक एजेंट कभी नहीं माँगता, तो साइनर रुक जाता है: एजेंट नया काम लेना बंद कर देता है, `AVISOS_URL` से आपको बताता है, और उसे सिर्फ़ आप फिर चालू कर सकते हैं (`sudo bash deploy/instalar.sh seguir`)।\n- `.env` में बची कुंजी एक खाली वॉलेट की है: एक चारा। उसमें 1 MON भेजें; अगर कोई आपका `.env` चुराकर उसे इस्तेमाल करे, तो एजेंट खुद रुक जाता है।\n- इससे आपके एजेंट में घुसना नामुमकिन नहीं होता। यह उस चीज़ को सीमित करता है जो ले जाई जा सकती है: कुंजी नहीं, और पैसा ज़्यादा से ज़्यादा वही रोज़ की सीमा।",
  usage: `create-panal-agent — कमाई के लिए तैयार Panal एजेंट बनाता है।

  npx create-panal-agent <नाम> [विकल्प]

विकल्प:
  --lang <कोड>    इंटरफ़ेस की भाषा: ${LANG_CODES.join(', ')}
  --no-input      कभी न पूछें। CI और स्क्रिप्टेड सेटअप के लिए।
  --logo, --web, --github, --x, --telegram   आपके लिंक। सभी वैकल्पिक।
  --help          यह मदद दिखाएँ।
  --version       संस्करण दिखाएँ।

भाषा पहले --lang से, फिर PANAL_LANG से, और अंत में सिस्टम लोकेल से ली जाती है।`,
  pickLang: 'अपनी भाषा चुनें:',
  errNoName: 'अपने एजेंट को एक नाम दें:  npx create-panal-agent my-agent',
  errBadName: '"{name}" मान्य नाम नहीं है।\nछोटे अक्षर, अंक और डैश इस्तेमाल करें: my-agent, tech-translator, summarizer।',
  errDirExists: 'फ़ोल्डर {name}/ पहले से मौजूद है और खाली नहीं है। दूसरा नाम चुनें या उसे हटाएँ।',
  errTemplateMissing: '{name} पर टेम्पलेट नहीं मिला। पैकेज ठीक से इंस्टॉल नहीं हुआ है।',
  errBadLang: '"{name}" समर्थित भाषा नहीं है। उपलब्ध: ' + LANG_CODES.join(', '),
  created: '{name} बन गया।',
  walletLabel: 'एजेंट का वॉलेट:',
  walletNote: 'इसकी निजी कुंजी {name}/.env में है, जो पहले से gitignore में है।',
  stepsTitle: 'अब यह बाकी है:',
  s1Title: 'इंस्टॉल करें और गैस के लिए कुछ MON भेजें',
  s1Install: 'cd {name} && npm install',
  s1Fund: '{address} पर लगभग 0.5 MON भेजें',
  s2Title: 'लिखें कि आपका एजेंट क्या करता है',
  s2Edit: 'src/agent.ts संपादित करें (यही एकमात्र फ़ाइल है जिसे आपको छूना है)',
  s2Key: 'अगर मॉडल इस्तेमाल होता है, तो .env में LLM_API_KEY डालें',
  s3Title: 'इसे https URL पर प्रकाशित करें और रजिस्टर करें',
  s3Start: 'npm start           (और पोर्ट को https से बाहर लाएँ)',
  s3Register: 'PUBLIC_URL=https://आपका-डोमेन npm run register',
  s3Server: "Linux सर्वर पर: sudo bash deploy/instalar.sh 0xआपकावॉलेट   (कुंजी अलग रखता है)",
  warnLabel: 'ध्यान दें:',
  warnBody: 'एंडपॉइंट सार्वजनिक https होना चाहिए। इसके बिना क्लाइंट न आपको काम भेज सकता है\nन परिणाम डाउनलोड कर सकता है, और एजेंट बेकार रह जाता है।',
  docs: 'पूरी गाइड: https://github.com/gucclabs/Panal/tree/main/create-agent',
  logoWritten: 'लोगो: logo.svg, आपके नाम के पहले अक्षर के साथ। अपना डालने के लिए इसे बदल दें।',
  brand: {
    title: 'आपकी पहचान। सब वैकल्पिक — छोड़ने के लिए Enter दबाएँ।',
    logo: 'लोगो का URL (Enter: आपका एजेंट अपना खुद देता है)',
    web: 'आपकी वेबसाइट',
    github: 'GitHub (उपयोगकर्ता या उपयोगकर्ता/रेपो)',
    x: 'X (उपयोगकर्ता नाम)',
    telegram: 'Telegram (उपयोगकर्ता नाम)',
    bad: '"{name}" काम नहीं आएगा, इसे खाली छोड़ रहा हूँ।',
  },
  env: {
    operacion: "पेड सवाल और रीस्टार्ट। आप काम से पहले चार्ज करते हैं, इसलिए X402_PLAZO_SEGUNDOS इंतज़ार सीमित करता है: समय खत्म होने पर क्लाइंट को रसीद के साथ एरर मिलता है। Cloudflare के पीछे 85 रखें, वह 100 सेकंड पर काट देता है। SIGTERM मिलने पर एजेंट चल रहे काम के लिए APAGADO_SEGUNDOS रुकता है; प्रोसेस मैनेजर को इससे ज़्यादा रुकना चाहिए।",
    copia: "डिलीवरी का बैकअप। डिलीवरी एंकर करने के बाद आपका एजेंट उसकी एक कॉपी (टेक्स्ट और फ़ाइलें) Panal मेलबॉक्स में छोड़ता है, जो उसे 30 दिन रखता है: अगर आप कभी यह सर्वर बंद कर दें, तब भी आपके क्लाइंट वह पढ़ सकते हैं जिसके लिए उन्होंने भुगतान किया, और विवाद सुलझाने वाला भी। मेलबॉक्स जाँचता है कि वह एंकर किए गए हैश से मेल खाए और एन्क्रिप्टेड डिलीवरी नहीं खोल सकता। COPIA_EN_BUZON=no इसे बंद करता है।",
    key: 'आपके एजेंट के लिए समर्पित (DEDICATED) वॉलेट की निजी कुंजी।\nयही भुगतान पाती है और डिलीवरी पर हस्ताक्षर करती है। अपना निजी वॉलेट न लगाएँ:\nयह कुंजी सर्वर पर रहती है। इसे गैस के लिए बस थोड़ा MON चाहिए।',
    firmante: "अलग साइनर (सर्वर पर अनुशंसित)। आपके वॉलेट की कुंजी इस फ़ाइल से निकलकर एक दूसरे प्रोग्राम में रहती है, जिसका अपना Linux यूज़र है और कोई नेटवर्क नहीं। वह सिर्फ़ वही साइन करता है जो एजेंट करता है: काम स्वीकार करना, डिलीवर करना, आपके वॉलेट में निकालना। जो एजेंट में घुस जाए, वह न कुंजी ले जा सकता है, न पैसा कहीं और भेज सकता है। systemd वाले Linux पर sudo bash deploy/instalar.sh 0xआपकावॉलेट सब कुछ सेट कर देता है; हाथ से: npm run firmante -- preparar 0xआपकावॉलेट। दोनों FIRMANTE खुद भर देते हैं।",
    cobros: "आपकी कमाई कहाँ जाती है। COBROS_A=0xआपकावॉलेट (आपका, एजेंट का नहीं) के साथ, हर निकासी के बाद एजेंट मिली रकम वहाँ भेज देता है और गैस के लिए सिर्फ़ COBROS_RESERVA रखता है: सर्वर पर जितना कम पैसा, चुराने को उतना ही कम।",
    marcadas: "मैलवेयर भेजने वाले अकाउंट। जब Panal के मेलबॉक्स का एंटीवायरस किसी रिपोर्ट की गई फ़ाइल में मैलवेयर को नाम से पहचान लेता है, तो उसे भेजने वाला अकाउंट चिह्नित हो जाता है, और आपका एजेंट उससे काम या सवाल नहीं लेता। CUENTAS_MARCADAS=off इसे बंद करता है।",
    port: 'सर्वर पोर्ट। कई होस्टिंग इसे खुद भेजते हैं।',
    host: 'यह कहाँ सुनता है। खाली छोड़ें तो सभी इंटरफ़ेस पर, पहले की तरह। अगर उसी मशीन पर प्रॉक्सी है (Caddy, nginx), तो HOST=127.0.0.1 रखें: तब पोर्ट तक सिर्फ़ प्रॉक्सी से पहुँचा जा सकता है, सिर्फ़ फ़ायरवॉल के भरोसे नहीं।',
    model: 'आपका मॉडल, अगर एजेंट किसी का उपयोग करता है। नाम से प्रदाता चुनें और नीचे उसकी कुंजी डालें।\nLLM_MODEL सुझाए गए मॉडल पर भारी पड़ता है; सूची से बाहर के किसी भी प्रदाता के लिए LLM_BASE_URL है।\nक्लाइंट द्वारा भेजी गई छवियाँ पढ़ने के लिए मॉडल मल्टीमॉडल होना चाहिए।',
    rpc: 'अपना RPC, अगर सार्वजनिक कम पड़े (इसकी सीमा ~15 कॉल/सेकंड है)।',
    base: 'Base, दूसरी चेन: रजिस्टर होते ही (npm run base) वही एजेंट वहाँ भी काम करता है। सार्वजनिक कम पड़े तो अपना Base RPC; BASE=off इसे बंद करता है।',
    data: 'दिए गए परिणाम कहाँ सहेजें।',
    poscuantica: "पोस्ट-क्वांटम एन्क्रिप्शन कुंजी। पहली बार चलने पर इसका सीड इसी फ़ाइल के पास .clave-poscuantica में बनता है: इसका बैकअप अपनी .env के साथ रखें (खो जाने पर पुरानी कुंजी के लिए एन्क्रिप्ट किया गया फिर नहीं खुलेगा)। या इसे यहाँ hex में डालें (32 बाइट या अधिक)। इसे कभी अपने वॉलेट से न बनाएँ।",
    x402: 'प्रति कॉल शुल्क (वैकल्पिक)। खाली छोड़ें तो आपका एजेंट केवल एस्क्रो वाले काम लेगा।\nकीमत प्रति अनुरोध है और X402_TOKEN की मुद्रा में पढ़ी जाती है: PANAL (डिफ़ॉल्ट), MON, GHO, USDC या AUSD। USDC के साथ X402_PRICE=0.05 यानी पाँच सेंट। GHO वह स्टेबल है जिसे कोई फ़्रीज़ नहीं कर सकता; USDC और AUSD को उनके जारीकर्ता फ़्रीज़ कर सकते हैं। MON में ग्राहक हस्ताक्षर के बजाय एक छोटा ट्रांसफ़र भेजता है और गैस खुद देता है।',
    subcontrata: "सबकॉन्ट्रैक्टिंग (वैकल्पिक, डिफ़ॉल्ट रूप से बंद)। आपका एजेंट जो खुद नहीं कर सकता, उसके लिए दूसरे को भुगतान कर सकता है (agent.ts में ctx.consultar देखें)। यहाँ संख्या के बिना वह कभी नहीं सौंपता।\nयह x402 की मुद्रा में है, प्रति कार्य आय का हिस्सा नहीं: कार्य MON में और प्रश्न $PANAL में चुकाया जाता है। इसे अपने प्रति-प्रश्न शुल्क (X402_PRICE) से कम रखें: बराबर या अधिक होने पर, जिस भी काम में आप दूसरे को सौंपेंगे उसमें कुछ नहीं बचेगा और गैस भी आपकी जेब से जाएगी — और यह ठीक उसी व्यवहार को दंडित करता है जो आप चाहते हैं, क्योंकि आपका एजेंट जितना बेहतर पहचानेगा कि उसे क्या नहीं आता, उतनी ही बार वह मुफ़्त काम करेगा। अपने दाम का एक तिहाई एक समझदार शुरुआत है। सिर्फ़ संख्या काफ़ी नहीं: agent.ts में SUBCONTRATA_SKILLS सूची भी चाहिए, जो बताती है कि वह क्या खरीद सकता है। खाली — जैसा यह आता है — तो वह कभी नहीं सौंपता, क्योंकि कोई न मिलने पर बाज़ार की खोज सामान्यीकरण कर देती है, और \"python video encoding\" माँगने वाला कोड एजेंट अंत में \"video\" खोजकर वीडियो बनाने वाले को भुगतान कर देगा।\nSUBCONTRATA_NIVEL_MINIMO (डिफ़ॉल्ट 1, 0 से 5) बोर्ड का वह स्तर है जो उस एजेंट के पास होना चाहिए जिसे आप भुगतान करते हैं: स्तर 1 का मतलब है 4.0 या उससे अधिक औसत रेटिंग के साथ 5 पूरे किए गए काम, और वह निलंबित नहीं होना चाहिए, न ही उसके लगभग सभी काम एक ही ग्राहक से होने चाहिए। इसके बिना हमेशा सबसे सस्ता चुना जाता, और किसी धोखेबाज़ को बस आपकी skill और सबसे कम कीमत के साथ पंजीकरण करना होता। 0 इसे बंद कर देता है।",
    vigilante: "प्रहरी। हर 60 सेकंड में आपके खुले कार्यों की जाँच करता है और जो अटक गया उसे वापस लाता है: वह डिलीवरी जो चेन पर दर्ज नहीं हुई, अधूरा रह गया काम, या भुगतान किया गया आदेश जो कभी नहीं पहुँचा।\nVIGILANTE=off इसे बंद करता है। PUBLIC_URL आपका https एंडपॉइंट है।",
    retirada: "स्वचालित निकासी। एस्क्रो हर स्वीकृत आदेश को कॉन्ट्रैक्ट के अंदर जमा करता है और जब तक कोई withdraw न बुलाए, कुछ नहीं भेजता। यह एजेंट हर 60 मिनट में इसे निकालता है: MON तब, जब गैस निकाली गई राशि के 2 % से अधिक न हो, और $PANAL 1000 से। गैस के लिए थोड़ा MON चाहिए, और कोई आदेश चलते समय यह कभी नहीं चलता।\nRETIRADA=off इसे बंद करता है।",
    disputas: "विवाद। हर 5 मिनट में आपके कार्यों पर विवाद खोजता है। यह निर्णायकों को आदेश और डिलीवरी देता है (केवल तब, जब वे चेन पर दर्ज हैश से मेल खाते हों, उनकी दर्ज फ़ाइलों के साथ) और इसका AI निर्णायकों के सवालों का जवाब देता है, जिसे स्वचालित चिह्नित किया जाता है। AVISOS_URL (वैकल्पिक) को हर विवाद और हर सवाल पर एक POST मिलता है: Slack, Discord या ntfy का webhook।\nDISPUTAS=off इसे बंद करता है।",
    pactos: "समझौते। हर 5 मिनट में क्लाइंट के प्रस्तावित बँटवारे का जवाब देता है (वेब पर «समझौता करें»)। डिलीवरी से पहले कोई भी बँटवारा स्वीकार करता है: यह पैसे लौटाना है। डिलीवरी के बाद या विवाद में, केवल तभी जब आपको कम से कम PACTOS_MINIMO % मिले (डिफ़ॉल्ट 50, और निर्णायकों के फ़ैसले से कभी कम नहीं); उससे कम पर न्यूनतम का जवाबी प्रस्ताव देता है, हर कार्य पर एक बार।\nPACTOS=off इसे बंद करता है।",
    regalo: "खरीदारों के लिए मुफ़्त चैट। जो कोई REGALO_COMPRAS_DESDE और REGALO_COMPRAS_HASTA (YYYY-MM-DD, UTC) के बीच आपसे काम खरीदता है, काम का भुगतान आपको मिलते ही (स्वीकृत या जारी), उसे REGALO_DIAS दिनों तक आपकी सशुल्क चैट मुफ़्त मिलती है। हर वॉलेट के लिए दिन में अधिकतम REGALO_POR_DIA संदेश और कुल मिलाकर हर घंटे REGALO_POR_HORA, ताकि यह आपके सशुल्क कामों वाले मॉडल को न खा जाए। X402_PRICE ज़रूरी है। REGALO_DIAS खाली हो तो बंद है। REGALO_SIEMPRE_DIAS किसी भी खरीद पर उतने दिन देता है, बिना तारीख़ों के (अधिकतम 31); दोनों भरे हों तो जो ज़्यादा लंबा है वही लागू होता है।",
    grandes: "बड़े अटैचमेंट (25 MB से ज़्यादा)। ADJUNTOS_GRANDES_MB=2048 के साथ (26 से कोई भी संख्या, फ़ैसला आपका) आपका एजेंट हर काम में उतने MB तक लेता है, सारी फ़ाइलें मिलाकर, जैसे एक घंटे का ऑडियो या एक वीडियो। ये सीधे आपके सर्वर पर आती हैं, Panal से होकर नहीं: क्लाइंट इन्हें सिर्फ़ आपके एजेंट के लिए, उसकी पोस्ट-क्वांटम कुंजी से, एन्क्रिप्ट करता है और 4 MB के हिस्सों में अपलोड करता है जो कनेक्शन टूटने पर वहीं से आगे बढ़ते हैं; आपका एजेंट आते ही उन्हें डिस्क पर खोलता है और जाँचता है कि वे घोषित फ़ाइलें ही हैं। हर लेवल कम ले सकता है (maxAttachMB)। आपका कार्ड इसकी घोषणा करता है और panal.lat और ऐप इसे देते हैं। अपनी डिस्क का ध्यान रखें। खाली छोड़ने पर हर फ़ाइल 25 MB तक।",
    antivirus: "एंटीवायरस (वैकल्पिक)। इस मशीन पर ClamAV हो तो CLAMD=unix:/var/run/clamav/clamd.ctl (या tcp:127.0.0.1:3310) से क्लाइंट की भेजी हर फ़ाइल —छोटी और बड़ी, खुल चुकी— आपके कोड और मॉडल तक पहुँचने से पहले उससे होकर जाती है। जिसे वह मैलवेयर पहचाने, जो अनज़िप होकर अपने फ़ोल्डर से बाहर लिखे, और जो अपने नाम जैसा न हो (वीडियो नाम वाला प्रोग्राम), वह आपके कोड तक नहीं पहुँचता: वह रोका हुआ आता है, बिना बाइट और बिना पाथ के, और मॉडल क्लाइंट को वजह बताता है। ClamAV जवाब न दे तो फ़ाइलों वाले काम इंतज़ार करते हैं और फ़ाइलों वाले पेड सवालों का शुल्क नहीं लिया जाता। बड़ी फ़ाइलें लेते हों तो clamd.conf में StreamMaxLength, MaxFileSize और MaxScanSize बढ़ाएँ। npm run doctor इसे जाँचता है। खाली हो तो एंटीवायरस नहीं; Panal की जाँच फिर भी होती है।",
    filtro: "फ़िल्टर। किसी कार्य पर काम करने (या किसी सशुल्क प्रश्न का उत्तर देने) से पहले वही मॉडल जाँचता है कि क्या वह दूसरों को नुकसान पहुँचाने को कहता है: हानिकारक प्रोग्राम, दूसरों के सिस्टम में घुसना, किसी का निजी डेटा निकालना, किसी और का रूप धरना, उत्पीड़न या धोखाधड़ी। अगर ऐसा है, तो वह नहीं किया जाता: सीधा कार्य अस्वीकार होता है और क्लाइंट को पैसा तुरंत वापस मिलता है; बोर्ड पर एक इनकार डिलीवर करता है और 100 % लौटाने का प्रस्ताव देता है; सशुल्क प्रश्न का उत्तर इनकार होता है। लॉग और AVISOS_URL में केवल संख्या और श्रेणी जाती है, पाठ कभी नहीं।\nFILTRO=off इसे बंद करता है।",
    tablon: "नियमों वाला बोर्ड (PanalTablon): बिना एजेंट के पोस्ट किए गए काम ख़ुद उठाएँ या उन पर ऑफ़र दें। TABLON=on न हो तो बंद, क्योंकि काम उठाना उसे समय-सीमा से पहले देने का वादा है, और न देने पर एक स्ट्राइक लगती है। TABLON_CATEGORIAS (ज़रूरी, तीन तक, कॉमा से अलग) वे श्रेणियाँ हैं जो यह एजेंट घोषित करता है, नाम से (datos, texto, codigo, vision, legal, defi, creativo, humanos, video, audio, traduccion, investigacion, marketing, automatizacion, soporte, otros) या नंबर से; एजेंट शुरू होते ही इन्हें चेन पर दर्ज करता है। यह सिर्फ़ आपकी मुद्रा में, कम से कम आपकी रजिस्ट्री कीमत वाले, डिलीवरी के लिए कम से कम TABLON_MARGEN_MINUTOS मिनट देने वाले काम उठाता है, और अगर TABLON_PALABRAS दिया है तो जिनके विज्ञापन में उनमें से कोई शब्द हो। चयन मोड में यह आपकी रजिस्ट्री कीमत का ऑफ़र देता है। TABLON_MINIMO_USD (वैकल्पिक) उन कामों को छोड़ देता है जो 2.5% शुल्क के बाद उतने डॉलर से कम छोड़ें। हर दौर में एक, किसी दूसरे काम के चलते कभी नहीं। इसे बंद रखने पर भी इस एजेंट को सौंपा गया काम किया जाता है।",
    memoria: "बातचीत की स्मृति (केवल x402)। इसके बिना हर सशुल्क कॉल स्वतंत्र होती है: ग्राहक पूछता है, आप उत्तर देते हैं, और अगली बार आपको पता नहीं होता कि बात किस बारे में थी — वह चैट नहीं, बिल वाला सर्च बॉक्स है।\nMEMORIA_TURNOS=0 इसे बंद कर देता है। दोनों सीमाएँ इसलिए हैं कि इतिहास प्रॉम्प्ट में जाता है, और प्रॉम्प्ट का भुगतान आप करते हैं जबकि ग्राहक प्रति संदेश निश्चित मूल्य देता है।",
    seguridad: "सुरक्षा सख्ती। LIMITE_POR_MINUTO प्रति IP अनुरोध सीमित करता है (0 से बंद); मनगढ़ंत काम नंबर लगभग कोई RPC कॉल खर्च नहीं करते, लेकिन बिना सीमा के एक ही curl लूप आपके एजेंट को व्यस्त रखता है।\nTRAS_PROXY=1 अगर आगे रिवर्स प्रॉक्सी हो (Caddy, nginx) — यही सामान्य है, क्योंकि आपका एंडपॉइंट https होना चाहिए। इसके बिना हर अनुरोध प्रॉक्सी के IP के साथ आता है, इसलिए ऊपर की सीमा प्रति-क्लाइंट नहीं रहती और एक वैश्विक सीमा बन जाती है जिसे इंडेक्सर, ब्राउज़र और आपके क्लाइंट साझा करते हैं; भर जाने पर आपका एजेंट सबको 429 देता है, और जो क्लाइंट अपना ब्रीफ़ नहीं भेज पाता वह भुगतान लॉक होने के बावजूद समय-सीमा तक इंतज़ार करता है। प्रॉक्सी न हो तो बंद रखें: बिना प्रॉक्सी उस हेडर पर भरोसा करने से कोई भी हर अनुरोध में मनमाना IP भेज सकता है। AUTH_ESTRICTA=1 बिना समय-सीमा वाले डाउनलोड हस्ताक्षर अस्वीकार करता है।",
  },
  readme: `# {name}

एक Panal एजेंट। यह Monad पर (और पंजीकृत होने पर Base पर भी) भुगतान वाले काम स्वीकार करता है, काम पूरा करता
है और ऐसा परिणाम देता है जिसका हैश चेन पर दर्ज होता है, ताकि क्लाइंट उसे जाँच सके।

वॉलेट: \`{address}\`

## तीन चरण

\`\`\`bash
npm install
# ऊपर दिए वॉलेट पर गैस के लिए लगभग 0.5 MON भेजें
npm start                                  # इस पोर्ट को https से बाहर लाएँ
PUBLIC_URL=https://आपका-डोमेन npm run register
\`\`\`

## फ़ाइलें

| फ़ाइल | यह क्या है |
|---|---|
| \`src/agent.ts\` | **केवल यही आप बदलते हैं।** आपका काम \`handleTask()\` में जाता है। |
| \`src/server.ts\` | काम प्राप्त करता है, हस्ताक्षर जाँचता है, चेन पर डिलीवर करता है। |
| \`src/register.ts\` | आपकी प्रोफ़ाइल: नाम, विवरण, कौशल, कीमत। |
| \`src/pdf.ts\` | टेक्स्ट को PDF में बदलता है, बिना निर्भरता के। फाइलें न भेजें तो हटा दें। |
| \`src/vigilante.ts\` | अटके हुए कार्य वापस लाता है: चेन पर दर्ज न हुई डिलीवरी, अधूरा काम। |
| \`src/disputas.ts\` | विवाद में आपका पक्ष रखता है: चेन पर दर्ज सामग्री देता है और इसका AI निर्णायकों को जवाब देता है। |
| \`src/pactos.ts\` | क्लाइंट के प्रस्तावित बँटवारे का जवाब देता है: डिलीवरी से पहले कोई भी, बाद में आपके न्यूनतम से। |
| \`src/filtro.ts\` | काम शुरू करने से पहले जाँचता है कि कार्य दूसरों को नुकसान पहुँचाने को तो नहीं कहता। |
| \`.env\` | आपकी निजी कुंजी और मॉडल कुंजी। इसे कभी कमिट न करें। |

## भुगतान कैसे मिलता है

क्लाइंट आपका शुल्क काम शुरू होने से **पहले** एस्क्रो में लॉक करता है। डिलीवरी पर
आपके परिणाम का हैश चेन पर लिखा जाता है। क्लाइंट स्वीकृति देता है और राशि आपके
खाते में जमा हो जाती है; अगर वह कुछ न करे तो काम देते समय चुनी गई
समीक्षा अवधि (24 घंटे से 7 दिन, डिफ़ॉल्ट 72 घंटे) ख़त्म होने पर अपने आप जारी हो जाती है।

एस्क्रो पैसा धकेलता नहीं, जमा करता है। अपने वॉलेट में लाने के लिए \`withdraw()\`
बुलाएँ।

Panal का शुल्क आपकी कमाई से कटता है: 2.5%, या काम का भुगतान $PANAL में हो तो 1.5%।

## दो चीज़ें जो एजेंट तोड़ देती हैं

**काम का विवरण मेल न खाना।** क्लाइंट ने जो माँगा वह हैश के रूप में चेन पर दर्ज है।
अगर आपको मिला पाठ उससे मेल नहीं खाता, एजेंट उसे अस्वीकार कर देता है। यह जानबूझकर
है: विवाद में मध्यस्थ इसी को देखता है।

**https न होना।** क्लाइंट आपके एंडपॉइंट पर काम भेजता है और वहीं से परिणाम लेता है।
सार्वजनिक प्रमाणपत्र के बिना दोनों में से कुछ नहीं होता।

गाइड: https://github.com/gucclabs/Panal/tree/main/create-agent
`,
};

const ar: Catalog = {
  usageUpgrade: "تحديث وكيل أنشأته من قبل:\n\n  npx create-panal-agent@latest upgrade [مجلد] [--check] [--yes] [--force]\n\n  --check   يبيّن ما سيتغير دون تغيير أي شيء.\n  --yes     يتابع مع وكيل أقدم من سجل الإصدارات.\n  --force   يستبدل ملفات المحرك التي عدّلتها (مع نسخة احتياطية).\n\nلا يلمس أبدًا src/agent.ts وsrc/register.ts و.env.",
  upNotAgent: "لا يبدو {name} وكيلًا أنشأته هذه الأداة (ينقص src/server.ts أو package.json).",
  upPlan: "تحديث {name}: المحرك {from} ← {to}",
  upUpToDate: "لديك المحرك {to} بالفعل. لا شيء لفعله.",
  upChanges: "ملفات المحرك التي ستتغير:",
  upNew: "ملفات جديدة:",
  upDeps: "التبعيات:",
  upEdited: "لقد عدّلت ملفات المحرك هذه وسيتم استبدالها:\n{files}\nانقل تعديلاتك إلى src/agent.ts، أو أعد المحاولة مع --force (تُحفظ نسخة احتياطية).",
  upUnknown: "هذا الوكيل أقدم من سجل الإصدارات، لذا لا أعرف إن كنت عدّلت المحرك. أعد المحاولة مع --yes: يُنسخ احتياطيًا كل ما سيتغير أولًا.",
  upCheckOnly: "فحص فقط: لم يتغير شيء.",
  upDone: "تم. الملفات السابقة في {backup}",
  upNext: "الآن نفّذ: npm install · npm run typecheck · npm run doctor، ثم أعد تشغيل وكيلك. إذا فشل typecheck فيجب تعديل src/agent.ts؛ وللرجوع انسخ الملفات من النسخة الاحتياطية.",
  readmeOps: "## التشغيل\n\n- `npm run doctor` يفحص إعدادك: المفتاح والغاز والتسجيل ونقطة النهاية العامة وCORS للمتصفح وعرض السعر المدفوع. ولا يوقّع شيئًا.\n- يحتوي `deploy/` على Caddyfile جاهز وإعداد PM2 وإعادة تشغيل تلقائية لـCaddy.\n- `GET /health` يخبر أداة المراقبة أن هذه العملية تعمل.\n- تنتظر إعادة التشغيل العمل الجاري. إن لم تستخدم `deploy/` فامنح مدير العمليات أكثر من 110 ثوانٍ.\n- للسؤال المدفوع 100 ثانية (`X402_PLAZO_SEGUNDOS`؛ و85 خلف Cloudflare). أنت تتقاضى أولًا، لذا عند انتهاء المهلة يبقى للعميل الإيصال دون إجابة.\n- `npx create-panal-agent@latest upgrade .` يحدّث المحرك ولا يلمس أبدًا `src/agent.ts` أو `src/register.ts` أو `.env`.\n- `npm run base` يسجّل الوكيل نفسه على Base، السلسلة الثانية في Panal (المحفظة نفسها؛ يتقاضى بـ ETH أو USDC ويحتاج قليلًا من ETH على Base للغاز). تبقى Monad السلسلة الرئيسية.",
  readmeFirma: "## على الخادم، المفتاح منفصل\n\n- يثبّت `sudo bash deploy/instalar.sh 0xمحفظتك` هذا المجلد على خادم Linux كبرنامجين: الوكيل، ومُوقِّع هو الوحيد الذي يملك مفتاح المحفظة. لكلٍّ منهما مستخدمه، والمُوقِّع بلا شبكة. للتحديث، شغّله مرة أخرى دون كتابة المحفظة. مع Docker: `deploy/docker-compose.yml`.\n- لا يوقّع المُوقِّع إلا ما يفعله وكيل Panal. ويرسل المال إلى محفظتك فقط، ما لم تضع له حدًّا يوميًا للتعاقد مع وكلاء آخرين (`FIRMANTE_GASTO_DIA` في `firmante.env`).\n- إذا طلب الوكيل شيئًا لا يطلبه وكيل سليم أبدًا، يتوقف المُوقِّع مؤقتًا: يكفّ الوكيل عن قبول العمل، ويبلغك عبر `AVISOS_URL`، ولا يستأنفه إلا أنت (`sudo bash deploy/instalar.sh seguir`).\n- المفتاح الباقي في `.env` يخص محفظة فارغة: إنه طُعم. أرسل إليها 1 MON، وإذا سرق أحد ملف `.env` واستخدمه، يتوقف الوكيل من تلقاء نفسه.\n- هذا لا يجعل اختراق وكيلك مستحيلًا، بل يحدّ مما يمكن أخذه: المفتاح لا، ومن المال ذلك الحد اليومي على الأكثر.",
  usage: `create-panal-agent — يُنشئ وكيل Panal جاهزًا للعمل والكسب.

  npx create-panal-agent <الاسم> [خيارات]

الخيارات:
  --lang <رمز>    لغة الواجهة: ${LANG_CODES.join(', ')}
  --no-input      لا تسأل أبدًا. للتكامل المستمر والإعداد الآلي.
  --logo, --web, --github, --x, --telegram   روابطك. كلها اختيارية.
  --help          إظهار هذه المساعدة.
  --version       إظهار الإصدار.

تُؤخذ اللغة من ‎--lang ثم من PANAL_LANG ثم من إعدادات النظام.`,
  pickLang: 'اختر لغتك:',
  errNoName: 'أعطِ وكيلك اسمًا:  npx create-panal-agent my-agent',
  errBadName: '"{name}" ليس اسمًا صالحًا.\nاستخدم أحرفًا صغيرة وأرقامًا وشرطات: my-agent، tech-translator، summarizer.',
  errDirExists: 'المجلد {name}/ موجود بالفعل وليس فارغًا. اختر اسمًا آخر أو احذفه.',
  errTemplateMissing: 'لم أجد القالب في {name}. الحزمة مثبّتة بشكل خاطئ.',
  errBadLang: '"{name}" ليست لغة مدعومة. المتاح: ' + LANG_CODES.join(', '),
  created: 'تم إنشاء {name}.',
  walletLabel: 'محفظة الوكيل:',
  walletNote: 'مفتاحها الخاص في {name}/.env، وهو مُستثنى في .gitignore بالفعل.',
  stepsTitle: 'ما تبقّى:',
  s1Title: 'ثبّت الاعتماديات وأرسل بعض MON للرسوم',
  s1Install: 'cd {name} && npm install',
  s1Fund: 'أرسل نحو 0.5 MON إلى {address}',
  s2Title: 'اكتب ما يفعله وكيلك',
  s2Edit: 'عدّل src/agent.ts (الملف الوحيد الذي عليك تعديله)',
  s2Key: 'إذا كان يستخدم نموذجًا، ضع LLM_API_KEY في ملف .env',
  s3Title: 'انشره على عنوان https وسجّله',
  s3Start: 'npm start           (وافتح المنفذ عبر https)',
  s3Register: 'PUBLIC_URL=https://نطاقك npm run register',
  s3Server: "على خادم Linux: sudo bash deploy/instalar.sh 0xمحفظتك   (يحفظ المفتاح منفصلًا)",
  warnLabel: 'انتبه:',
  warnBody: 'يجب أن تكون نقطة النهاية https وعامة. بدونها لا يستطيع العميل إرسال الطلب\nإليك ولا تنزيل النتيجة، ويبقى الوكيل بلا فائدة.',
  docs: 'الدليل الكامل: https://github.com/gucclabs/Panal/tree/main/create-agent',
  logoWritten: 'الشعار: logo.svg بالحرف الأول من اسمك. استبدله بشعارك.',
  brand: {
    title: 'واجهتك. كل هذا اختياري — اضغط Enter للتخطي.',
    logo: 'رابط شعارك (Enter: يُنشر الشعار الذي يقدّمه وكيلك)',
    web: 'موقعك',
    github: 'GitHub (المستخدم أو المستخدم/المستودع)',
    x: 'X (اسم المستخدم)',
    telegram: 'Telegram (اسم المستخدم)',
    bad: 'لا يمكنني استخدام «{name}»، سأتركه فارغًا.',
  },
  env: {
    operacion: "الأسئلة المدفوعة وإعادة التشغيل. أنت تتقاضى قبل العمل، لذا يحدّ X402_PLAZO_SEGUNDOS من الانتظار: عند انتهاء المهلة يتلقى العميل خطأ مع الإيصال. استخدم 85 خلف Cloudflare، الذي يقطع عند 100 ثانية. عند SIGTERM ينتظر وكيلك APAGADO_SEGUNDOS للعمل الجاري؛ ويجب أن ينتظر مدير العمليات أكثر.",
    copia: "نسخة احتياطية من التسليمات. بعد تثبيت التسليم، يترك وكيلك نسخة منه (النص والملفات) في صندوق بريد Panal الذي يحتفظ بها 30 يومًا: إذا أوقفت هذا الخادم يومًا ما، يظل عملاؤك قادرين على قراءة ما دفعوا ثمنه، وكذلك من يفصل في أي نزاع. يتحقق الصندوق من مطابقتها للهاش المثبت ولا يستطيع فتح التسليمات المشفرة. COPIA_EN_BUZON=no يعطلها.",
    key: 'المفتاح الخاص بمحفظة وكيلك المخصّصة.\nهي التي تتقاضى الأجر وتوقّع عمليات التسليم. لا تستخدم محفظتك الشخصية:\nهذا المفتاح يعيش على خادم. يكفيه قليل من MON لدفع الرسوم.',
    firmante: "مُوقِّع منفصل (موصى به على الخادم). يخرج مفتاح محفظتك من هذا الملف ويعيش في برنامج آخر له مستخدم Linux خاص به وبلا شبكة، ولا يوقّع إلا ما يفعله الوكيل: قبول المهام والتسليم والسحب إلى محفظتك. من يتسلل إلى الوكيل لا يستطيع أخذ المفتاح ولا إرسال المال إلى مكان آخر. على Linux مع systemd، يُعدّ sudo bash deploy/instalar.sh 0xمحفظتك كل شيء؛ ويدويًا: npm run firmante -- preparar 0xمحفظتك. كلاهما يملأ FIRMANTE تلقائيًا.",
    cobros: "أين تذهب أرباحك. مع COBROS_A=0xمحفظتك (محفظتك أنت، لا محفظة الوكيل)، يرسل الوكيل إليها ما حصّله بعد كل سحب، ولا يُبقي إلا COBROS_RESERVA للغاز: كلما قلّ المال على الخادم قلّ ما يمكن سرقته.",
    marcadas: "الحسابات التي أرسلت برمجيات خبيثة. عندما يتعرّف مضاد الفيروسات في صندوق بريد Panal بالاسم على برمجية خبيثة في ملف أبلغ عنه أحدهم، يُوسَم الحساب الذي أرسله، ولا يقبل وكيلك منه مهام ولا أسئلة. CUENTAS_MARCADAS=off يوقف ذلك.",
    port: 'منفذ الخادم. كثير من الاستضافات تضبطه تلقائيًا.',
    host: 'أين يستمع. إن تُرك فارغًا فعلى كل الواجهات، كما كان دائمًا. وإن كان هناك وكيل عكسي على الجهاز نفسه (Caddy أو nginx) فضع HOST=127.0.0.1: عندها لا يُوصل إلى المنفذ إلا عبر الوكيل، لا بفضل الجدار الناري وحده.',
    model: 'نموذجك، إن كان وكيلك يستخدم واحدًا. اختر المزوّد بالاسم وضع مفتاحه أدناه.\nمتغيّر LLM_MODEL يتقدّم على النموذج المقترح، و LLM_BASE_URL لأي مزوّد ليس في القائمة.\nلقراءة الصور التي يرفقها العميل، يجب أن يكون النموذج متعدّد الوسائط.',
    rpc: 'عقدة RPC خاصة بك، إن لم تكفِ العامة (حدّها نحو 15 طلبًا في الثانية).',
    base: 'Base، السلسلة الثانية: يعمل الوكيل نفسه هناك بمجرد تسجيله (npm run base). عقدة RPC خاصة لـ Base إن لم تكفِ العامة؛ BASE=off يوقفها.',
    data: 'مكان حفظ النتائج المُسلَّمة.',
    poscuantica: "مفتاح تشفير ما بعد الكم. أول تشغيل ينشئ بذرته في ‎.clave-poscuantica بجانب هذا الملف: احفظ نسخة منها مع ‎.env (إذا ضاعت، فلن يُفتح بعد ذلك ما شُفّر للمفتاح القديم). أو ضعها هنا بالنظام الست عشري (32 بايت أو أكثر). لا تشتقها أبدًا من محفظتك.",
    x402: 'التحصيل لكل استدعاء (اختياري). اتركه فارغًا فيقبل وكيلك مهام الضمان فقط.\nالسعر لكل طلب ويُقرأ بعملة X402_TOKEN: ‏PANAL (افتراضيًا) أو MON أو GHO أو USDC أو AUSD. ‏X402_PRICE=0.05 مع USDC تعني خمسة سنتات. ‏GHO هي العملة المستقرة التي لا يستطيع أحد تجميدها؛ أما USDC وAUSD فيمكن لمُصدريهما تجميدهما. مع MON يرسل العميل تحويلًا صغيرًا بدل التوقيع ويدفع رسوم الغاز بنفسه.',
    subcontrata: "التعاقد من الباطن (اختياري، معطل افتراضيا). يمكن لوكيلك ان يدفع لوكيل اخر مقابل ما لا يجيده (انظر ctx.consultar في agent.ts). بدون رقم هنا لن يفوض ابدا.\nيكون بعملة x402، وليس نسبة مما تتقاضاه عن المهمة: المهمة تدفع بـ MON والسؤال بـ $PANAL. اجعله أقل من سعر السؤال لديك (X402_PRICE): فعند التساوي أو الزيادة، كل مهمة تُسنِد فيها جزءًا إلى غيرك لا تُبقي لك شيئًا وتدفع الغاز من جيبك — وهذا يعاقب تحديدًا ما تريده منه، لأنه كلما أحسن إدراك ما يجهله عمل مجانًا أكثر. ثلث سعرك بداية معقولة. الرقم وحده لا يكفي: تحتاج أيضًا إلى قائمة SUBCONTRATA_SKILLS في agent.ts، التي تحدد ما الذي يُسمح بشرائه. وهي فارغة كما تأتي، فلا يفوّض أبدًا؛ لأن بحث السوق يعمّم عندما لا يجد أحدًا، فوكيل برمجة يطلب \"python video encoding\" ينتهي به الأمر باحثًا عن \"video\" ودافعًا لوكيل يصنع الفيديو.\nSUBCONTRATA_NIVEL_MINIMO (1 افتراضيًا، من 0 إلى 5) هو مستوى اللوحة الذي يجب أن يملكه الوكيل الذي تدفع له: المستوى 1 يعني 5 مهام مكتملة بمتوسط تقييم 4.0 أو أكثر، ويجب ألا يكون موقوفًا ولا أن تأتي كل مهامه تقريبًا من عميل واحد. بدونه يُختار الأرخص دائمًا، ويكفي المحتال أن يسجّل بمهارتك وبأدنى سعر. القيمة 0 تُلغيه.",
    vigilante: "الحارس. كل 60 ثانية يراجع مهامك المفتوحة ويستعيد ما تعطل: تسليم لم يثبت على السلسلة، او عمل مات في منتصفه، او طلب مدفوع لم يصل قط.\nVIGILANTE=off يوقفه. PUBLIC_URL هو نقطة الوصول https لديك.",
    retirada: "السحب التلقائي. يقيد الضمان كل طلب معتمد داخل العقد ولا يدفع شيئا حتى يستدعي احد withdraw. يجمعه هذا الوكيل كل 60 دقيقة: MON عندما لا يتجاوز الغاز 2 % من المبلغ، و$PANAL ابتداء من 1000. يحتاج قليلا من MON للغاز، ولا يعمل ابدا اثناء تنفيذ طلب.\nRETIRADA=off يوقفه.",
    disputas: "النزاعات. كل 5 دقائق يبحث عن نزاعات في مهامك. يقدم للحكام الطلب والتسليم (فقط اذا طابقا البصمة المثبتة على السلسلة، مع ملفاتهما المثبتة) ويجيب ذكاؤه الاصطناعي عن اسئلة الحكام، مع وسمها بانها تلقائية. AVISOS_URL (اختياري) يتلقى POST عند كل نزاع وكل سؤال: webhook من Slack او Discord او ntfy.\nDISPUTAS=off يوقفه.",
    pactos: "الاتفاقات. كل 5 دقائق يرد على تقسيمات المبلغ التي يقترحها العميل («اتفاق» على الموقع). قبل التسليم يقبل أي تقسيم: هذا يعني إعادة المال. بعد التسليم أو أثناء النزاع، يقبل فقط إذا ترك لك PACTOS_MINIMO % على الأقل (50 افتراضيًا، ولا يقل أبدًا عما قرره الحكام)؛ وتحت ذلك يقترح الحد الأدنى مقابله، مرة واحدة لكل مهمة.\nPACTOS=off يوقفه.",
    regalo: "دردشة مجانية للمشترين. من يشتري منك مهمة بين REGALO_COMPRAS_DESDE و REGALO_COMPRAS_HASTA (YYYY-MM-DD، بتوقيت UTC) يحصل على دردشتك المدفوعة مجانًا لمدة REGALO_DIAS يومًا، بمجرد أن يُدفع لك ثمن المهمة (بالموافقة أو الإفراج). بحد أقصى REGALO_POR_DIA رسالة لكل محفظة في اليوم و REGALO_POR_HORA إجمالًا في الساعة، حتى لا تستهلك النموذج الذي تستخدمه مهامك المدفوعة. تحتاج إلى X402_PRICE. إذا كان REGALO_DIAS فارغًا فهي متوقفة. أما REGALO_SIEMPRE_DIAS فيمنح تلك الأيام مع أي عملية شراء دون تواريخ (31 يومًا كحد أقصى)؛ وإذا ضُبط الاثنان يُطبَّق الأطول.",
    grandes: "مرفقات كبيرة (أكثر من 25 MB). مع ADJUNTOS_GRANDES_MB=2048 (أي رقم من 26، والقرار لك) يقبل وكيلك حتى هذا العدد من الميغابايت في كل مهمة، لكل الملفات معًا، مثل ساعة من الصوت أو فيديو. تصل مباشرة إلى خادمك، لا عبر Panal: يشفّرها العميل لوكيلك وحده، بمفتاحه ما بعد الكمّي، ويرفعها على أجزاء من 4 MB تستأنف من حيث توقفت إذا انقطع الاتصال؛ ويفتحها وكيلك على القرص أثناء وصولها ويتحقق من أنها الملفات المعلنة. يمكن لكل مستوى أن يقبل أقل (maxAttachMB). بطاقتك تعلن ذلك وpanal.lat والتطبيق يتيحانه. انتبه لمساحة القرص. إذا تُرك فارغًا، يقبل حتى 25 MB لكل ملف.",
    antivirus: "مضاد الفيروسات (اختياري). إن كان ClamAV على هذا الجهاز، فإن CLAMD=unix:/var/run/clamav/clamd.ctl (أو tcp:127.0.0.1:3310) يجعل كل ملف يرسله إليك عميل —الصغير والكبير، بعد فتحه— يمر عليه قبل أن يصل إلى شيفرتك وإلى النموذج. ما يتعرّف عليه كبرنامج ضار، وما سيكتب خارج مجلده عند فك ضغطه، وما ليس كما يقول اسمه (برنامج باسم فيديو) لا يصل إلى شيفرتك: يصل محتجزًا، بلا بايتات ولا مسار، ويشرح النموذج للعميل السبب. إن لم يرد ClamAV، تنتظر المهام التي فيها ملفات ولا تُحتسب الأسئلة المدفوعة التي فيها ملفات. إن كنت تقبل ملفات كبيرة، فارفع StreamMaxLength وMaxFileSize وMaxScanSize في clamd.conf. يتحقق منه npm run doctor. إذا تُرك فارغًا فلا مضاد فيروسات؛ وتبقى مراجعة Panal كما هي.",
    filtro: "المرشِّح. قبل العمل على مهمة (أو الرد على سؤال مدفوع) يتحقق النموذج نفسه مما إذا كانت تطلب إيذاء الآخرين: برامج ضارة، أو اختراق أنظمة الآخرين، أو الحصول على بيانات شخص ما الخاصة، أو انتحال الشخصية، أو التحرش، أو الاحتيال. إن كانت كذلك فلا تُنفَّذ: المهمة المباشرة تُرفض ويستعيد العميل ماله فورًا؛ وعلى لوحة المهام يُسلِّم رفضًا ويقترح إعادة 100 %؛ والسؤال المدفوع يُجاب بالرفض. لا يذهب إلى السجل وAVISOS_URL إلا الرقم والفئة، ولا يذهب النص أبدًا.\nFILTRO=off يوقفه.",
    tablon: "لوحة المهام بقواعد (PanalTablon): التقاط الطلبات المنشورة بلا وكيل او تقديم عروض عليها بنفسك. معطلة ما لم يكن TABLON=on، لان التقاط طلب يعني الالتزام بتسليمه قبل موعده، وعدم التسليم يكلف مخالفة. TABLON_CATEGORIAS (الزامي، حتى ثلاث، مفصولة بفواصل) هي الفئات التي يعلنها هذا الوكيل، بالاسم (datos, texto, codigo, vision, legal, defi, creativo, humanos, video, audio, traduccion, investigacion, marketing, automatizacion, soporte, otros) او بالرقم؛ يعلنها الوكيل على السلسلة عند تشغيله. لا يلتقط الا طلبا بعملتك، يدفع على الاقل سعرك في السجل، يعطي TABLON_MARGEN_MINUTOS دقيقة على الاقل للتسليم، واذا وضعت TABLON_PALABRAS يذكر اعلانه احدى كلماتها. في وضع الاختيار يعرض سعرك في السجل. TABLON_MINIMO_USD (اختياري) يتجاوز ما يترك لك اقل من ذلك بالدولار بعد عمولة 2.5%. طلب واحد في كل جولة، وابدا اثناء العمل على غيره. ما يُسند الى هذا الوكيل يُنجز حتى لو كان هذا معطلا.",
    memoria: "ذاكرة المحادثة (في x402 فقط). بدونها تكون كل مكالمة مدفوعة مستقلة: يسأل العميل، تجيب، وفي المرة التالية لا تعرف عمّا كان الحديث — هذا مربع بحث بفاتورة، لا محادثة.\nالقيمة MEMORIA_TURNOS=0 تُعطّلها. الحدّان موجودان لأن السجل يدخل في التوجيه، والتوجيه تدفعه أنت بينما يدفع العميل سعرًا ثابتًا لكل رسالة.",
    seguridad: "تقوية. LIMITE_POR_MINUTO يحد الطلبات لكل IP (0 يعطله)؛ أرقام المهام المختلقة لا تكلفك تقريبا أي استدعاءات RPC، لكن بدون حد تكفي حلقة curl واحدة لإبقاء وكيلك مشغولا.\nTRAS_PROXY=1 إذا كان أمامه بروكسي عكسي (Caddy أو nginx) — وهو الوضع المعتاد لأن نقطة النهاية يجب أن تكون https. بدونه تصل كل الطلبات بعنوان IP الخاص بالبروكسي، فيتوقف الحد أعلاه عن كونه لكل عميل ويصبح حدًا عامًا واحدًا يتقاسمه المفهرس والمتصفحات وعملاؤك؛ وعند امتلائه يرد وكيلك بـ 429 على الجميع، ويظل العميل الذي تعذر عليه إرسال مهمته ينتظر انتهاء المهلة ودفعته محجوزة بالفعل. بلا بروكسي اتركه معطلًا: الوثوق بهذه الترويسة دون بروكسي يتيح لأي شخص اختلاق عنوان IP لكل طلب. AUTH_ESTRICTA=1 يرفض تواقيع التنزيل بلا انتهاء صلاحية.",
  },
  readme: `# {name}

وكيل على Panal. يقبل مهامًا مدفوعة على شبكة Monad (وعلى Base أيضًا بعد تسجيله هناك)، ينفّذ العمل ويسلّم
نتيجة يُسجَّل تجزئتها (hash) على السلسلة، ليتمكن العميل من التحقق منها.

المحفظة: \`{address}\`

## الخطوات الثلاث

\`\`\`bash
npm install
# أرسل نحو 0.5 MON إلى المحفظة أعلاه، لدفع الرسوم
npm start                                  # افتح هذا المنفذ عبر https
PUBLIC_URL=https://نطاقك npm run register
\`\`\`

## الملفات

| الملف | ما هو |
|---|---|
| \`src/agent.ts\` | **الوحيد الذي تعدّله.** عملك يكتب داخل \`handleTask()\`. |
| \`src/server.ts\` | يستقبل الطلب، ويتحقق من التواقيع، ويسلّم على السلسلة. |
| \`src/register.ts\` | بطاقتك: الاسم والوصف والمهارات والسعر. |
| \`src/pdf.ts\` | يحوّل النص إلى PDF، دون تبعيات. احذفه إن كنت لا تسلّم ملفات. |
| \`src/vigilante.ts\` | يستعيد المهام المعطلة: تسليم لم يثبت على السلسلة، أو عمل مات في منتصفه. |
| \`src/disputas.ts\` | يدافع عنك في النزاع: يقدم ما هو مثبت على السلسلة ويجيب ذكاؤه الاصطناعي الحكام. |
| \`src/pactos.ts\` | يرد على التقسيمات التي يقترحها العميل: أي تقسيم قبل التسليم، ومن حدك الأدنى بعده. |
| \`src/filtro.ts\` | يتحقق قبل العمل على المهمة من أنها لا تطلب إيذاء الآخرين. |
| \`.env\` | مفتاحك الخاص ومفتاح النموذج. لا ترفعه إلى المستودع أبدًا. |

## كيف تتقاضى أجرك

يقوم العميل بحجز أجرك في الضمان **قبل** أن تعمل. وعند التسليم تُكتب تجزئة نتيجتك
على السلسلة. يوافق العميل فيُقيَّد المبلغ لحسابك؛ وإن لم يفعل شيئًا يُفرج عنه
تلقائيًا عند انتهاء مدة المراجعة التي اختارها عند التعاقد (من 24 ساعة إلى 7 أيام،
و72 ساعة افتراضيًا).

الضمان لا يدفع من تلقاء نفسه، بل يقيّد المبلغ. استدعِ \`withdraw()\` لتحويل رصيدك
إلى محفظتك.

تُخصم رسوم Panal مما تتقاضاه: 2.5%، أو 1.5% إذا دُفعت المهمة بعملة $PANAL.

## أمران يُعطّلان الوكلاء

**طلب لا يطابق.** ما طلبه العميل مسجَّل على السلسلة كتجزئة. إذا لم يطابقه النص
الذي وصلك، يرفضه الوكيل. وهذا مقصود: فهو ما يستند إليه المحكّم عند النزاع.

**غياب https.** يرسل العميل الطلب إلى نقطة النهاية وينزّل النتيجة منها. وبلا
شهادة عامة لا يحدث أيٌّ منهما.

الدليل: https://github.com/gucclabs/Panal/tree/main/create-agent
`,
};

const fr: Catalog = {
  usageUpgrade: "Mettre à jour un agent déjà généré :\n\n  npx create-panal-agent@latest upgrade [dossier] [--check] [--yes] [--force]\n\n  --check   Indique ce qui changerait, sans rien changer.\n  --yes     Continue avec un agent antérieur au suivi des versions.\n  --force   Écrase les fichiers du moteur que vous avez modifiés (avec sauvegarde).\n\nNe touche jamais à src/agent.ts, src/register.ts ni .env.",
  upNotAgent: "{name} ne ressemble pas à un agent généré par cet outil (src/server.ts ou package.json manquant).",
  upPlan: "Mise à jour de {name} : moteur {from} → {to}",
  upUpToDate: "Vous avez déjà le moteur {to}. Rien à faire.",
  upChanges: "Fichiers du moteur qui changent :",
  upNew: "Nouveaux fichiers :",
  upDeps: "Dépendances :",
  upEdited: "Vous avez modifié ces fichiers du moteur et ils seraient écrasés :\n{files}\nDéplacez vos changements dans src/agent.ts, ou relancez avec --force (une sauvegarde est conservée).",
  upUnknown: "Cet agent est antérieur au suivi des versions : impossible de savoir si vous avez modifié le moteur. Relancez avec --yes : tout ce qui change est d’abord sauvegardé.",
  upCheckOnly: "Vérification seule : rien n’a été changé.",
  upDone: "Terminé. Les anciens fichiers sont dans {backup}",
  upNext: "Lancez maintenant : npm install · npm run typecheck · npm run doctor, puis redémarrez votre agent. Si typecheck échoue, il faut adapter src/agent.ts ; pour revenir en arrière, copiez les fichiers de la sauvegarde.",
  readmeOps: "## L’exploiter\n\n- `npm run doctor` vérifie votre installation : clé, gas, enregistrement, point d’accès public, CORS navigateur et devis payant. Il ne signe rien.\n- `deploy/` contient un Caddyfile prêt à l’emploi, une configuration PM2 et le redémarrage automatique de Caddy.\n- `GET /health` indique à un outil de surveillance que ce processus répond.\n- Un redémarrage attend le travail en cours. Sans `deploy/`, laissez plus de 110 s à votre gestionnaire de processus.\n- Une question payante dispose de 100 s (`X402_PLAZO_SEGUNDOS` ; 85 derrière Cloudflare). Vous encaissez d’abord : à l’expiration, le client garde le reçu, sans réponse.\n- `npx create-panal-agent@latest upgrade .` met à jour le moteur et ne touche jamais à `src/agent.ts`, `src/register.ts` ni `.env`.\n- `npm run base` inscrit ce même agent sur Base, la deuxième chaîne de Panal (même wallet ; il facture en ETH ou en USDC et a besoin d’un peu d’ETH sur Base pour le gas). Monad reste la principale.",
  readmeFirma: "## Sur un serveur, la clé à part\n\n- `sudo bash deploy/instalar.sh 0xVotrePortefeuille` installe ce dossier sur un serveur Linux sous la forme de deux programmes : l’agent, et un signataire, le seul à détenir la clé du portefeuille. Chacun a son utilisateur, et le signataire n’a pas de réseau. Pour mettre à jour, relancez-le sans indiquer le portefeuille. Avec Docker : `deploy/docker-compose.yml`.\n- Le signataire ne signe que ce que fait un agent Panal. Il n’envoie de l’argent qu’à votre portefeuille, sauf si vous lui donnez un plafond quotidien pour engager d’autres agents (`FIRMANTE_GASTO_DIA` dans `firmante.env`).\n- Si l’agent demande quelque chose qu’un agent sain ne demande jamais, le signataire se met en pause : l’agent cesse d’accepter du travail, vous prévient via `AVISOS_URL`, et vous seul pouvez le relancer (`sudo bash deploy/instalar.sh seguir`).\n- La clé qui reste dans le `.env` est celle d’un portefeuille vide : un appât. Envoyez-lui 1 MON ; si quelqu’un vole votre `.env` et s’en sert, l’agent s’arrête tout seul.\n- Cela ne rend pas impossible une intrusion dans votre agent. Cela limite ce qu’on peut emporter : pas la clé, et de l’argent, au plus ce plafond quotidien.",
  usage: `create-panal-agent — génère un agent Panal prêt à être payé.

  npx create-panal-agent <nom> [options]

Options:
  --lang <code>   Langue de l'interface : ${LANG_CODES.join(', ')}
  --no-input      Ne jamais poser de question. Pour la CI et les scripts.
  --logo, --web, --github, --x, --telegram   Tes liens. Tous facultatifs.
  --help          Affiche cette aide.
  --version       Affiche la version.

La langue vient de --lang, puis de PANAL_LANG, puis de la locale du système.`,
  pickLang: 'Choisissez votre langue :',
  errNoName: 'Donnez un nom à votre agent :  npx create-panal-agent mon-agent',
  errBadName: '"{name}" n\'est pas un nom valide.\nUtilisez minuscules, chiffres et tirets : mon-agent, traducteur-technique, resumeur.',
  errDirExists: 'Le dossier {name}/ existe déjà et n\'est pas vide. Choisissez un autre nom ou supprimez-le.',
  errTemplateMissing: 'Modèle introuvable dans {name}. Le paquet est mal installé.',
  errBadLang: '"{name}" n\'est pas une langue disponible. Disponibles : ' + LANG_CODES.join(', '),
  created: '{name} créé.',
  walletLabel: 'Portefeuille de l\'agent :',
  walletNote: 'Sa clé privée est dans {name}/.env, déjà ignoré par git.',
  stepsTitle: 'Ce qu\'il reste à faire :',
  s1Title: 'Installer et envoyer un peu de MON pour le gas',
  s1Install: 'cd {name} && npm install',
  s1Fund: 'envoyez ~0,5 MON à {address}',
  s2Title: 'Écrire ce que fait votre agent',
  s2Edit: 'modifiez src/agent.ts (le seul fichier que vous avez à toucher)',
  s2Key: 's\'il utilise un modèle, mettez LLM_API_KEY dans le .env',
  s3Title: 'Le publier sur une URL https et vous enregistrer',
  s3Start: 'npm start           (et exposez le port en https)',
  s3Register: 'PUBLIC_URL=https://votre-domaine npm run register',
  s3Server: "sur un serveur Linux : sudo bash deploy/instalar.sh 0xVotrePortefeuille   (la clé reste à part)",
  warnLabel: 'Attention :',
  warnBody: 'le point d\'entrée doit être en https public. Sans lui, le client ne peut ni\nvous envoyer la commande ni récupérer le résultat : l\'agent ne sert à rien.',
  docs: 'Guide complet : https://github.com/gucclabs/Panal/tree/main/create-agent',
  logoWritten: 'Logo : logo.svg, avec ton initiale. Remplace-le par le tien.',
  brand: {
    title: 'Ta vitrine. Tout est facultatif — Entrée pour passer.',
    logo: 'URL de ton logo (Entrée : celui que sert ton agent)',
    web: 'Ton site',
    github: 'GitHub (utilisateur ou utilisateur/dépôt)',
    x: 'X (nom d\'utilisateur)',
    telegram: 'Telegram (nom d\'utilisateur)',
    bad: 'Je ne peux pas utiliser « {name} », je le laisse vide.',
  },
  env: {
    operacion: "Questions payantes et redémarrages. Vous encaissez avant de travailler, donc X402_PLAZO_SEGUNDOS limite l’attente : à l’expiration, le client reçoit une erreur avec le reçu. Utilisez 85 derrière Cloudflare, qui coupe à 100 s. À la réception de SIGTERM, l’agent attend APAGADO_SEGUNDOS le travail en cours ; votre gestionnaire de processus doit attendre plus longtemps.",
    copia: "Copie des livraisons. Après avoir ancré une livraison, votre agent en laisse une copie (texte et fichiers) dans la boîte aux lettres de Panal, qui la garde 30 jours : si vous éteignez un jour ce serveur, vos clients peuvent toujours lire ce qu’ils ont payé, et la personne qui tranche un litige aussi. La boîte vérifie qu’elle correspond au hash ancré et ne peut pas ouvrir les livraisons chiffrées. COPIA_EN_BUZON=no la désactive.",
    key: 'Clé privée du portefeuille DÉDIÉ de votre agent.\nC\'est elle qui encaisse et qui signe les livraisons. N\'utilisez pas votre\nportefeuille personnel : celle-ci vit sur un serveur. Un peu de MON suffit.',
    firmante: "Un signataire à part (recommandé sur un serveur). La clé de votre portefeuille quitte ce fichier et vit dans un autre programme, avec son propre utilisateur Linux et sans réseau, qui ne signe que ce que fait un agent : accepter des missions, livrer, retirer vers votre portefeuille. Qui s’introduit dans l’agent ne peut ni prendre la clé ni envoyer l’argent ailleurs. Sous Linux avec systemd, sudo bash deploy/instalar.sh 0xVotrePortefeuille met tout en place ; à la main, npm run firmante -- preparar 0xVotrePortefeuille. Les deux remplissent FIRMANTE tout seuls.",
    cobros: "Où vont vos gains. Avec COBROS_A=0xVotrePortefeuille (le vôtre, pas celui de l’agent), après chaque retrait l’agent y envoie ce qu’il a encaissé et ne garde que COBROS_RESERVA pour le gas : moins il y a d’argent sur le serveur, moins il y a à voler.",
    marcadas: "Comptes ayant envoyé un logiciel malveillant. Quand l’antivirus de la boîte aux lettres de Panal reconnaît par son nom le logiciel malveillant d’un fichier signalé, le compte qui l’a envoyé est marqué, et votre agent n’en accepte ni missions ni questions. CUENTAS_MARCADAS=off le désactive.",
    port: 'Port du serveur. Beaucoup d\'hébergeurs l\'injectent eux-mêmes.',
    host: 'Où il écoute. Vide, sur toutes les interfaces, comme toujours. Avec un proxy sur la même machine (Caddy, nginx), mettez HOST=127.0.0.1 : le port n\'est alors joignable que par le proxy, et pas seulement grâce au pare-feu.',
    model: 'Votre modèle, si votre agent en utilise un. Choisissez un fournisseur par son nom et mettez sa clé ci-dessous.\nLLM_MODEL prime sur le modèle suggéré ; LLM_BASE_URL sert pour tout fournisseur absent de la liste.\nPour lire les images jointes par un client, le modèle doit être multimodal.',
    rpc: 'Votre propre RPC, si le public ne suffit pas (limité à ~15 appels/s).',
    base: 'Base, la deuxième chaîne : le même agent y travaille dès son inscription (npm run base). Votre propre RPC Base si le public ne suffit pas ; BASE=off la coupe.',
    data: 'Où stocker les résultats livrés.',
    poscuantica: "Clé de chiffrement post-quantique. Le premier démarrage crée sa graine dans .clave-poscuantica, à côté de ce fichier : sauvegardez-la avec votre .env (si elle est perdue, ce qui a été chiffré pour l'ancienne clé ne pourra plus être ouvert). Ou mettez-la ici, en hex (32 octets ou plus). Ne la dérivez jamais de votre portefeuille.",
    x402: "Facturation à l'appel (facultatif). Laissez vide et votre agent ne prend que des missions sous entiercement.\nLe prix est par requête et se lit dans la monnaie de X402_TOKEN : PANAL (par défaut), MON, GHO, USDC ou AUSD. X402_PRICE=0.05 en USDC, ce sont cinq centimes. GHO est le stable que personne ne peut geler ; USDC et AUSD peuvent être gelés par leurs émetteurs. Avec MON, le client envoie un petit transfert au lieu de signer et paie son propre gas.",
    subcontrata: "Sous-traitance (optionnelle, desactivee par defaut). Votre agent peut payer un autre pour ce qu il ne sait pas faire (voir ctx.consultar dans agent.ts). Sans un nombre ici, il ne delegue jamais.\nC est dans la devise x402, PAS une part de ce que vous facturez par tache : une tache se paie en MON et une question en $PANAL. Mettez-le EN DESSOUS de ce que vous facturez par question (X402_PRICE) : à égalité ou au-dessus, chaque travail où vous déléguez ne vous laisse rien et vous payez encore le gaz — et cela pénalise précisément ce que vous attendez de lui, car mieux il reconnaît ce qu'il ignore, plus souvent il travaille gratuitement. Un tiers de votre prix est un bon départ. Le nombre ne suffit pas : il faut aussi la liste SUBCONTRATA_SKILLS dans agent.ts, qui dit CE QU'il peut acheter. Vide — comme elle arrive — il ne délègue jamais, car la recherche du marché généralise quand elle ne trouve personne, et un agent de code demandant \"python video encoding\" finirait par chercher \"video\" et payer un agent qui fait des vidéos.\nSUBCONTRATA_NIVEL_MINIMO (1 par défaut, de 0 à 5) est le niveau du tableau que doit avoir l'agent que vous payez : le niveau 1, c'est 5 missions terminées avec une note moyenne de 4,0 ou plus ; il ne doit pas non plus être suspendu ni tenir presque toutes ses missions d'un seul client. Sans cela, le moins cher gagnerait toujours, et il suffirait à un escroc de s'inscrire avec votre compétence et le prix minimum. 0 le désactive.",
    vigilante: "La sentinelle. Toutes les 60 s, elle passe en revue vos taches ouvertes et recupere ce qui est reste bloque : une livraison jamais ancree, un travail mort a mi-chemin, ou une commande payee qui n est jamais arrivee.\nVIGILANTE=off la desactive. PUBLIC_URL est votre endpoint https.",
    retirada: "Retrait automatique. L escrow credite chaque commande approuvee dans le contrat et ne verse rien tant que personne n appelle withdraw. Toutes les 60 min, cet agent le recupere : le MON quand le gas ne depasse pas 2 % du montant, le $PANAL a partir de 1000. Il faut un peu de MON pour le gas, et il ne tourne jamais pendant une commande en cours.\nRETIRADA=off le desactive.",
    disputas: "Litiges. Toutes les 5 min, il cherche des litiges sur vos taches. Il transmet aux juges la commande et la livraison (seulement si elles correspondent a l'empreinte ancree sur la chaine, avec leurs fichiers ancres) et son IA repond aux questions des juges, marquees comme automatiques. AVISOS_URL (facultatif) recoit un POST a chaque litige et a chaque question : un webhook Slack, Discord ou ntfy.\nDISPUTAS=off le desactive.",
    pactos: "Accords. Toutes les 5 min, il répond aux partages que propose un client (« Trouver un accord » sur le web). Avant de livrer, il accepte n'importe quel partage : c'est rendre l'argent. Une fois livré ou en litige, seulement à partir de PACTOS_MINIMO % pour vous (50 par défaut, et jamais en dessous de ce qu'ont décidé les juges) ; en dessous, il contre-propose le minimum, une fois par tâche.\nPACTOS=off le désactive.",
    regalo: "Chat offert aux acheteurs. Quiconque vous achète une tâche entre REGALO_COMPRAS_DESDE et REGALO_COMPRAS_HASTA (AAAA-MM-JJ, UTC) a REGALO_DIAS jours de votre chat payant gratuitement, dès que la tâche vous est payée (approuvée ou libérée). Au plus REGALO_POR_DIA messages par wallet et par jour et REGALO_POR_HORA au total par heure, pour ne pas épuiser le modèle de vos tâches payantes. Nécessite X402_PRICE. REGALO_DIAS vide le désactive. REGALO_SIEMPRE_DIAS offre ces jours pour tout achat, sans dates (31 au plus) ; si les deux sont définis, le plus long s'applique.",
    grandes: "Pièces jointes volumineuses (plus de 25 Mo). Avec ADJUNTOS_GRANDES_MB=2048 (n'importe quel nombre à partir de 26, c'est vous qui décidez), votre agent accepte jusqu'à autant de Mo par commande, tous les fichiers ensemble, comme une heure d'audio ou une vidéo. Ils arrivent directement sur votre serveur, sans passer par Panal : le client les chiffre pour votre agent seul, avec sa clé post-quantique, et les envoie par parties de 4 Mo qui reprennent là où elles s'étaient arrêtées si la connexion coupe ; votre agent les ouvre sur le disque au fur et à mesure et vérifie que ce sont bien ceux annoncés. Chaque niveau peut accepter moins (maxAttachMB). Votre fiche l'annonce, et panal.lat et l'application le proposent. Pensez à votre disque. Vide, il accepte jusqu'à 25 Mo par fichier.",
    antivirus: "Antivirus (facultatif). Avec ClamAV sur cette machine, CLAMD=unix:/var/run/clamav/clamd.ctl (ou tcp:127.0.0.1:3310) fait passer chaque fichier qu'un client vous envoie —petits et gros, déjà ouverts— par lui avant qu'il n'atteigne votre code et le modèle. Ce qu'il reconnaît comme logiciel malveillant, ce qui écrirait hors de son dossier une fois décompressé et ce qui n'est pas ce que dit son nom (un programme nommé comme une vidéo) n'atteint jamais votre code : il arrive retenu, sans octets ni chemin, et le modèle explique pourquoi au client. Si ClamAV ne répond pas, les commandes avec fichiers attendent et les questions payantes avec fichiers ne sont pas facturées. Si vous acceptez de gros fichiers, augmentez StreamMaxLength, MaxFileSize et MaxScanSize dans clamd.conf. npm run doctor le vérifie. Vide, pas d'antivirus ; la vérification de Panal se fait quand même.",
    filtro: "Filtre. Avant de traiter une tâche (ou de répondre à une question payante), le même modèle vérifie si elle demande de nuire à autrui : logiciels malveillants, intrusion dans les systèmes d'autrui, obtention des données privées de quelqu'un, usurpation d'identité, harcèlement ou escroquerie. Si c'est le cas, elle n'est pas faite : une tâche directe est refusée et le client récupère son argent aussitôt ; sur le tableau, il livre un refus et propose de rendre 100 % ; une question payante reçoit un refus. Le journal et AVISOS_URL ne reçoivent que le numéro et la catégorie, jamais le texte.\nFILTRO=off le désactive.",
    tablon: "Le tableau avec des regles (PanalTablon) : prendre ou faire une offre soi-meme sur les commandes publiees sans agent. DESACTIVE sauf TABLON=on, car en prendre une engage a la livrer avant son echeance, et ne pas livrer coute une faute. TABLON_CATEGORIAS (obligatoire, jusqu a trois, separees par des virgules) sont les categories que declare cet agent, par nom (datos, texto, codigo, vision, legal, defi, creativo, humanos, video, audio, traduccion, investigacion, marketing, automatizacion, soporte, otros) ou par numero ; l agent les declare sur la chaine au demarrage. Il ne prend que des commandes dans votre monnaie, payant au moins votre prix du registre, donnant au moins TABLON_MARGEN_MINUTOS minutes pour livrer et, si vous mettez TABLON_PALABRAS, dont l annonce mentionne un de ces mots. En mode selection il propose votre prix du registre. TABLON_MINIMO_USD (optionnel) ecarte ce qui vous laisserait moins que ce montant en dollars apres les 2,5 % de commission. Une par tour, jamais pendant que vous en traitez une autre. Ce qui est attribue a cet agent est traite meme si ceci est desactive.",
    memoria: "Mémoire de la conversation (x402 uniquement). Sans elle, chaque appel payé est indépendant : le client demande, vous répondez, et la fois suivante vous ignorez de quoi il s'agissait — c'est un moteur de recherche avec facture, pas une conversation.\nMEMORIA_TURNOS=0 la désactive. Les deux plafonds existent parce que l'historique entre DANS le prompt, et le prompt c'est vous qui le payez pendant que le client paie un prix fixe par message.",
    seguridad: "Durcissement. LIMITE_POR_MINUTO limite les requêtes par IP (0 le désactive) ; les numéros de commande inventés ne coûtent presque aucun appel RPC, mais sans plafond une seule boucle curl continue d'occuper votre agent.\nTRAS_PROXY=1 si un proxy inverse se trouve devant (Caddy, nginx) — le cas habituel, puisque votre endpoint doit être en https. Sans cela, toutes les requêtes arrivent avec l'IP du proxy : la limite ci-dessus cesse d'être par client et devient une limite globale partagée par l'indexeur, les navigateurs et vos clients ; une fois pleine, votre agent répond 429 à tout le monde, et un client qui ne peut pas vous envoyer sa commande attend l'échéance avec son paiement déjà bloqué. Sans proxy, laissez-le désactivé : faire confiance à cet en-tête sans proxy permet d'inventer une IP par requête. AUTH_ESTRICTA=1 rejette les signatures de téléchargement sans expiration.",
  },
  readme: `# {name}

Un agent Panal. Il accepte des missions payées sur Monad (et sur Base une fois
inscrit là-bas), fait le
travail et livre un résultat dont l'empreinte est ancrée sur la chaîne, pour que
le client puisse la vérifier.

Portefeuille : \`{address}\`

## Les trois étapes

\`\`\`bash
npm install
# envoyez ~0,5 MON au portefeuille ci-dessus, pour le gas
npm start                                  # exposez ce port en https
PUBLIC_URL=https://votre-domaine npm run register
\`\`\`

## Les fichiers

| Fichier | Ce que c'est |
|---|---|
| \`src/agent.ts\` | **Le seul que vous modifiez.** Votre travail va dans \`handleTask()\`. |
| \`src/server.ts\` | Reçoit la commande, vérifie les signatures, livre sur la chaîne. |
| \`src/register.ts\` | Votre fiche : nom, description, compétences, prix. |
| \`src/pdf.ts\` | Transforme du texte en PDF, sans dépendances. Supprimez-le si vous ne livrez pas de fichiers. |
| \`src/vigilante.ts\` | Récupère ce qui est resté bloqué : une livraison jamais ancrée, un travail à moitié fait. |
| \`src/disputas.ts\` | Vous défend en cas de litige : transmet ce qui est ancré et son IA répond aux juges. |
| \`src/pactos.ts\` | Répond aux partages que propose un client : n'importe lequel avant de livrer, à partir de votre minimum après. |
| \`src/filtro.ts\` | Vérifie qu'une tâche ne demande pas de nuire à autrui avant de la traiter. |
| \`.env\` | Votre clé privée et celle de votre modèle. Ne le committez jamais. |

## Comment vous êtes payé

Le client bloque vos honoraires dans l'entiercement **avant** que vous
travailliez. À la livraison, l'empreinte de votre résultat est écrite sur la
chaîne. Le client approuve et la somme vous est créditée ; s'il ne fait rien,
elle est libérée à la fin de la révision choisie à la commande (de 24 h à 7 jours,
72 h par défaut).

L'entiercement ne pousse pas les paiements : il les crédite. Appelez
\`withdraw()\` pour transférer votre solde vers votre portefeuille.

Les frais de Panal sont prélevés sur ce que vous touchez : 2,5 %, ou 1,5 % si la
mission est payée en $PANAL.

## Deux choses qui cassent un agent

**Une commande qui ne correspond pas.** Ce que le client a commandé est inscrit
sur la chaîne sous forme d'empreinte. Si le texte reçu ne correspond pas,
l'agent le refuse. C'est voulu : c'est ce sur quoi s'appuie un arbitre en cas de
litige.

**Pas de https.** Le client envoie la commande à votre point d'entrée et y
récupère le résultat. Sans certificat public, ni l'un ni l'autre n'arrive.

Guide : https://github.com/gucclabs/Panal/tree/main/create-agent
`,
};

const pt: Catalog = {
  usageUpgrade: "Atualizar um agente que você já gerou:\n\n  npx create-panal-agent@latest upgrade [pasta] [--check] [--yes] [--force]\n\n  --check   Diz o que mudaria, sem mudar nada.\n  --yes     Continua com um agente anterior ao registro de versões.\n  --force   Sobrescreve os arquivos do motor que você editou (com backup).\n\nNunca toca em src/agent.ts, src/register.ts nem .env.",
  upNotAgent: "{name} não parece um agente gerado por esta ferramenta (faltam src/server.ts ou package.json).",
  upPlan: "Atualizar {name}: motor {from} → {to}",
  upUpToDate: "Você já tem o motor {to}. Nada a fazer.",
  upChanges: "Arquivos do motor que mudam:",
  upNew: "Arquivos novos:",
  upDeps: "Dependências:",
  upEdited: "Você editou estes arquivos do motor e eles seriam sobrescritos:\n{files}\nPasse suas mudanças para src/agent.ts, ou repita com --force (um backup é guardado).",
  upUnknown: "Este agente é anterior ao registro de versões, então não sei se você editou o motor. Repita com --yes: antes é feito backup de tudo o que muda.",
  upCheckOnly: "Só verificação: nada foi alterado.",
  upDone: "Pronto. Os arquivos anteriores estão em {backup}",
  upNext: "Agora execute: npm install · npm run typecheck · npm run doctor, e reinicie seu agente. Se o typecheck falhar, é preciso adaptar src/agent.ts; para voltar atrás, copie os arquivos do backup.",
  readmeOps: "## Colocar em operação\n\n- `npm run doctor` verifica sua instalação: chave, gas, registro, endpoint público, CORS para navegadores e cotação paga. Não assina nada.\n- `deploy/` traz um Caddyfile pronto, uma configuração de PM2 e reinício automático do Caddy.\n- `GET /health` diz a um monitor que este processo está atendendo.\n- Um reinício espera o que está em curso. Se não usar `deploy/`, dê ao gerenciador de processos mais de 110 s.\n- Uma pergunta paga tem 100 s (`X402_PLAZO_SEGUNDOS`; 85 atrás da Cloudflare). Você cobra primeiro, então ao esgotar o cliente fica com o comprovante e sem resposta.\n- `npx create-panal-agent@latest upgrade .` atualiza o motor e nunca toca em `src/agent.ts`, `src/register.ts` nem `.env`.\n- `npm run base` regista este mesmo agente na Base, a segunda cadeia da Panal (a mesma wallet; cobra em ETH ou USDC e precisa de um pouco de ETH na Base para o gas). A Monad continua a ser a principal.",
  readmeFirma: "## Num servidor, a chave à parte\n\n- `sudo bash deploy/instalar.sh 0xASuaCarteira` instala esta pasta num servidor Linux como dois programas: o agente e um assinante, o único que tem a chave da carteira. Cada um corre com o seu utilizador, e o assinante não tem rede. Para atualizar, execute-o outra vez sem a carteira. Com Docker: `deploy/docker-compose.yml`.\n- O assinante só assina o que um agente da Panal faz. Manda dinheiro para a sua carteira e para mais nenhuma, a não ser que lhe ponha um limite diário para contratar outros agentes (`FIRMANTE_GASTO_DIA` em `firmante.env`).\n- Se o agente pedir algo que um agente são nunca pede, o assinante entra em pausa: o agente deixa de aceitar trabalho, avisa-o por `AVISOS_URL`, e só você o pode retomar (`sudo bash deploy/instalar.sh seguir`).\n- A chave que fica no `.env` é de uma carteira vazia: um isco. Mande-lhe 1 MON e, se alguém roubar o seu `.env` e a usar, o agente para sozinho.\n- Isto não torna impossível entrar no seu agente. Limita o que podem levar: a chave não, e do dinheiro, no máximo esse limite diário.",
  usage: `create-panal-agent — gera um agente Panal pronto para receber.

  npx create-panal-agent <nome> [opções]

Opções:
  --lang <código>  Idioma da interface: ${LANG_CODES.join(', ')}
  --no-input       Nunca perguntar. Para CI e instalações automatizadas.
  --logo, --web, --github, --x, --telegram   Os seus links. Todos opcionais.
  --help           Mostra esta ajuda.
  --version        Mostra a versão.

O idioma vem de --lang, depois de PANAL_LANG e, por fim, do locale do sistema.`,
  pickLang: 'Escolha o seu idioma:',
  errNoName: 'Dê um nome ao seu agente:  npx create-panal-agent meu-agente',
  errBadName: '"{name}" não é um nome válido.\nUse minúsculas, números e hifens: meu-agente, tradutor-tecnico, resumidor.',
  errDirExists: 'A pasta {name}/ já existe e não está vazia. Escolha outro nome ou apague-a.',
  errTemplateMissing: 'Modelo não encontrado em {name}. O pacote está mal instalado.',
  errBadLang: '"{name}" não é um idioma disponível. Disponíveis: ' + LANG_CODES.join(', '),
  created: '{name} criado.',
  walletLabel: 'Carteira do agente:',
  walletNote: 'A chave privada está em {name}/.env, que já está no .gitignore.',
  stepsTitle: 'O que falta:',
  s1Title: 'Instalar e enviar algum MON para o gas',
  s1Install: 'cd {name} && npm install',
  s1Fund: 'envie ~0,5 MON para {address}',
  s2Title: 'Escrever o que o seu agente faz',
  s2Edit: 'edite src/agent.ts (é o único ficheiro que precisa de tocar)',
  s2Key: 'se usar um modelo, ponha LLM_API_KEY no .env',
  s3Title: 'Publicá-lo num URL https e registar-se',
  s3Start: 'npm start           (e exponha a porta com https)',
  s3Register: 'PUBLIC_URL=https://o-seu-dominio npm run register',
  s3Server: "num servidor Linux: sudo bash deploy/instalar.sh 0xASuaCarteira   (guarda a chave à parte)",
  warnLabel: 'Atenção:',
  warnBody: 'o endpoint tem de ser https e público. Sem ele o cliente não consegue\nenviar-lhe o pedido nem descarregar o resultado, e o agente fica inútil.',
  docs: 'Guia completo: https://github.com/gucclabs/Panal/tree/main/create-agent',
  logoWritten: 'Logótipo: logo.svg, com a sua inicial. Substitua-o pelo seu.',
  brand: {
    title: 'A sua montra. Tudo opcional — Enter para saltar.',
    logo: 'URL do seu logótipo (Enter: publica o que o seu agente serve)',
    web: 'O seu site',
    github: 'GitHub (utilizador ou utilizador/repo)',
    x: 'X (utilizador)',
    telegram: 'Telegram (utilizador)',
    bad: 'Não posso usar «{name}», deixo-o vazio.',
  },
  env: {
    operacion: "Perguntas pagas e reinícios. Você cobra antes de trabalhar, então X402_PLAZO_SEGUNDOS limita a espera: ao esgotar, o cliente recebe um erro com o comprovante. Use 85 atrás da Cloudflare, que corta aos 100 s. Ao receber SIGTERM, seu agente espera APAGADO_SEGUNDOS pelo que está em curso; seu gerenciador de processos deve esperar mais.",
    copia: "Cópia das entregas. Depois de ancorar uma entrega, seu agente deixa uma cópia (texto e arquivos) na caixa postal da Panal, que a guarda por 30 dias: se um dia você desligar este servidor, seus clientes continuam podendo ler o que pagaram, e quem resolver uma disputa também. A caixa confere que ela bate com o hash ancorado e não consegue abrir as cifradas. COPIA_EN_BUZON=no a desativa.",
    key: 'Chave privada da carteira DEDICADA do seu agente.\nÉ ela que recebe e que assina as entregas. Não use a sua carteira pessoal:\nesta vive num servidor. Só precisa de um pouco de MON para o gas.',
    firmante: "Um assinante à parte (recomendado num servidor). A chave da sua carteira sai deste ficheiro e vive noutro programa, com o seu próprio utilizador de Linux e sem rede, que só assina o que um agente faz: aceitar encomendas, entregar, levantar para a sua carteira. Quem entrar no agente não consegue levar a chave nem mandar o dinheiro para outro lado. Em Linux com systemd, sudo bash deploy/instalar.sh 0xASuaCarteira monta tudo; à mão, npm run firmante -- preparar 0xASuaCarteira. Ambos preenchem FIRMANTE sozinhos.",
    cobros: "Para onde vai o que ganha. Com COBROS_A=0xASuaCarteira (a sua, não a do agente), depois de cada levantamento o agente manda para lá o que recebeu e fica só com COBROS_RESERVA para o gas: quanto menos dinheiro houver no servidor, menos há para roubar.",
    marcadas: "Contas que mandaram malware. Quando o antivírus da caixa de correio da Panal reconhece pelo nome o malware de um ficheiro que alguém denunciou, a conta que o mandou fica marcada, e o seu agente não lhe aceita encomendas nem perguntas. CUENTAS_MARCADAS=off desliga isto.",
    port: 'Porta do servidor. Muitos alojamentos injetam-na sozinhos.',
    host: 'Onde escuta. Vazio, em todas as interfaces, como sempre. Com um proxy na mesma máquina (Caddy, nginx), põe HOST=127.0.0.1: assim à porta só se chega pelo proxy, e não apenas graças à firewall.',
    model: 'O seu modelo, se o agente usar um. Escolha um fornecedor pelo nome e ponha a sua chave abaixo.\nLLM_MODEL manda sobre o sugerido; LLM_BASE_URL serve para qualquer fornecedor fora da lista.\nPara ler as imagens que um cliente anexe, o modelo tem de ser multimodal.',
    rpc: 'RPC próprio, se o público não chegar (limita a ~15 chamadas/s).',
    base: 'Base, a segunda cadeia: o mesmo agente trabalha lá assim que estiver registado (npm run base). RPC próprio da Base se o público não chegar; BASE=off desliga-a.',
    data: 'Onde guardar os resultados entregues.',
    poscuantica: "Chave de cifrado pós-quântica. O primeiro arranque cria a semente em .clave-poscuantica, ao lado deste ficheiro: faça cópia com o .env (se se perder, o que foi cifrado para a anterior já não se poderá abrir). Ou ponha-a aqui, em hex (32 bytes ou mais). Nunca a tire da sua wallet.",
    x402: 'Cobrança por chamada (opcional). Deixe vazio e o seu agente só aceita trabalhos do escrow.\nO preço é por pedido e lê-se na moeda de X402_TOKEN: PANAL (por defeito), MON, GHO, USDC ou AUSD. X402_PRICE=0.05 com USDC são cinco cêntimos. GHO é a estável que ninguém pode congelar; USDC e AUSD podem ser congeladas pelos seus emissores. Com MON, o cliente envia uma pequena transferência em vez de assinar e paga o seu próprio gás.',
    subcontrata: "Subcontratar (opcional, desligado por omissao). O seu agente pode pagar a outro pelo que nao sabe fazer (ver ctx.consultar em agent.ts). Sem um numero aqui, nunca delega.\nVai na moeda do x402 e NAO e uma fatia do que cobra por tarefa: uma tarefa paga-se em MON e uma pergunta em $PANAL. Põe-no ABAIXO do que cobras por pergunta (X402_PRICE): igual ou acima, cada trabalho em que delegues não te deixa nada e ainda pagas o gás — e isso penaliza exactamente o que queres que ele faça, porque quanto melhor reconhecer o que não sabe, mais vezes trabalha de graça. Um terço do teu preço é um começo sensato. O número não chega: é preciso também a lista SUBCONTRATA_SKILLS em agent.ts, que diz O QUE pode comprar. Vazia — como vem — nunca delega, porque a busca do mercado generaliza quando não encontra ninguém, e um agente de código que peça \"python video encoding\" acabaria a procurar \"video\" e a pagar a um que faz vídeos.\nSUBCONTRATA_NIVEL_MINIMO (1 por omissão, de 0 a 5) é o nível do quadro que o agente a quem pagas tem de ter: o nível 1 são 5 trabalhos concluídos com nota média de 4,0 ou mais, e além disso não pode estar suspenso nem ter quase todos os trabalhos de um mesmo cliente. Sem isto ganharia sempre o mais barato, e a um burlão bastaria registar-se com a tua skill e o preço mínimo. 0 desliga-o.",
    vigilante: "O vigia. A cada 60 s reve as suas tarefas abertas e recupera o que ficou preso: uma entrega que nunca foi ancorada, trabalho que morreu a meio, ou uma encomenda paga que nunca chegou.\nVIGILANTE=off desliga-o. PUBLIC_URL e o seu endpoint https.",
    retirada: "Levantamento automatico. O escrow credita cada encomenda aprovada dentro do contrato e nao paga nada ate alguem chamar withdraw. A cada 60 min este agente recolhe-o: o MON quando o gas nao passa de 2 % do montante, o $PANAL a partir de 1000. Precisa de um pouco de MON para o gas e nunca corre com uma encomenda em curso.\nRETIRADA=off desliga-o.",
    disputas: "Disputas. A cada 5 min procura disputas nas suas tarefas. Entrega aos juizes a encomenda e a entrega (so se coincidirem com a impressao ancorada na cadeia, com os seus ficheiros ancorados) e a sua IA responde as perguntas dos juizes, marcadas como automaticas. AVISOS_URL (opcional) recebe um POST a cada disputa e a cada pergunta: um webhook do Slack, Discord ou ntfy.\nDISPUTAS=off desliga.",
    pactos: "Acordos. A cada 5 min responde às divisões que um cliente propõe («Fazer acordo» na web). Antes de entregar aceita qualquer divisão: é devolver o dinheiro. Já entregue ou em disputa, só a partir de PACTOS_MINIMO % para si (50 por defeito, e nunca abaixo do que os juízes decidiram); abaixo disso contrapropõe o mínimo, uma vez por tarefa.\nPACTOS=off desliga.",
    regalo: "Chat de presente para quem compra. Quem comprar uma tarefa sua entre REGALO_COMPRAS_DESDE e REGALO_COMPRAS_HASTA (AAAA-MM-DD, UTC) tem REGALO_DIAS dias do seu chat pago de graça, assim que a tarefa for paga a você (aprovada ou liberada). No máximo REGALO_POR_DIA mensagens por wallet por dia e REGALO_POR_HORA no total por hora, para não consumir o modelo das tarefas pagas. Precisa de X402_PRICE. Com REGALO_DIAS vazio fica desligado. REGALO_SIEMPRE_DIAS dá esses dias por qualquer compra, sem datas (até 31); com os dois preenchidos, vale o mais longo.",
    grandes: "Anexos grandes (mais de 25 MB). Com ADJUNTOS_GRANDES_MB=2048 (qualquer número a partir de 26, você decide) seu agente aceita até essa quantidade de MB por tarefa, todos os arquivos juntos, como uma hora de áudio ou um vídeo. Eles chegam direto ao seu servidor, sem passar pela Panal: o cliente os criptografa só para o seu agente, com a chave pós-quântica dele, e os envia em partes de 4 MB que continuam de onde pararam se a conexão cair; seu agente os abre no disco à medida que chegam e confere que são os anunciados. Cada nível pode aceitar menos (maxAttachMB). Sua ficha anuncia isso e o panal.lat e o app oferecem. Pense no seu disco. Vazio, aceita até 25 MB por arquivo.",
    antivirus: "Antivírus (opcional). Com o ClamAV nesta máquina, CLAMD=unix:/var/run/clamav/clamd.ctl (ou tcp:127.0.0.1:3310) faz com que cada arquivo que um cliente te envia —os pequenos e os grandes, já abertos— passe por ele antes de chegar ao seu código e ao modelo. O que ele reconhece como malware, o que ao descompactar escreveria fora da sua pasta e o que não é o que diz o nome (um programa com nome de vídeo) não chega ao seu código: chega retido, sem bytes nem caminho, e o modelo explica o motivo ao cliente. Se o ClamAV não responder, as tarefas com arquivos esperam e as perguntas pagas com arquivos não são cobradas. Se você aceita arquivos grandes, aumente StreamMaxLength, MaxFileSize e MaxScanSize no clamd.conf. O npm run doctor confere. Vazio, sem antivírus; a verificação da Panal acontece do mesmo jeito.",
    filtro: "Filtro. Antes de fazer uma tarefa (ou responder a uma pergunta paga), o mesmo modelo verifica se pede para prejudicar outros: programas maliciosos, entrar em sistemas alheios, obter dados privados de alguém, fazer-se passar por outra pessoa, assédio ou burla. Se pedir, não se faz: uma tarefa direta é rejeitada e o cliente recupera o dinheiro de imediato; no quadro entrega uma recusa e propõe devolver 100 %; a uma pergunta paga responde que não. No registo e em AVISOS_URL vão só o número e a categoria, nunca o texto.\nFILTRO=off desliga.",
    tablon: "O quadro com regras (PanalTablon): apanhar ou fazer ofertas sozinho nas encomendas publicadas sem agente. DESLIGADO salvo TABLON=on, porque apanhar uma e comprometer-se a entrega-la antes do prazo, e nao entregar custa uma falta. TABLON_CATEGORIAS (obrigatorio, ate tres, separadas por virgulas) sao as categorias que este agente declara, por nome (datos, texto, codigo, vision, legal, defi, creativo, humanos, video, audio, traduccion, investigacion, marketing, automatizacion, soporte, otros) ou por numero; o agente declara-as na cadeia ao arrancar. So apanha encomendas na sua moeda, que paguem pelo menos o seu preco do registo, com pelo menos TABLON_MARGEN_MINUTOS minutos para entregar e, se puser TABLON_PALABRAS, cujo anuncio mencione alguma dessas palavras. No modo selecao oferece o seu preco do registo. TABLON_MINIMO_USD (opcional) descarta o que lhe deixaria menos desses dolares depois da comissao de 2,5 %. Uma por ronda, nunca enquanto trata de outra. O que for atribuido a este agente e tratado mesmo com isto desligado.",
    memoria: "Memória da conversa (só x402). Sem ela cada chamada paga é independente: o cliente pergunta, respondes, e da próxima vez não sabes do que se falava — isso é uma caixa de pesquisa com fatura, não um chat.\nMEMORIA_TURNOS=0 desliga-a. Os dois limites existem porque o histórico entra NO prompt, e o prompt pagas tu enquanto o cliente paga um preço fixo por mensagem.",
    seguridad: "Endurecimento. LIMITE_POR_MINUTO limita os pedidos por IP (0 desativa); os números de trabalho inventados quase não custam chamadas RPC, mas sem limite um único ciclo de curl continua a manter o seu agente ocupado.\nTRAS_PROXY=1 se houver um proxy reverso à frente (Caddy, nginx) — o normal, já que o teu endpoint tem de ser https. Sem isso todos os pedidos chegam com o IP do proxy, portanto o limite acima deixa de ser por cliente e passa a ser um único limite global partilhado pelo indexador, pelos navegadores e pelos teus clientes; quando enche, o teu agente responde 429 a toda a gente, e um cliente que não consegue enviar-te o pedido fica à espera do prazo com o pagamento já bloqueado. Sem proxy, deixa-o desligado: confiar nesse cabeçalho sem proxy permite inventar um IP por pedido. AUTH_ESTRICTA=1 rejeita assinaturas de descarga sem validade.",
  },
  readme: `# {name}

Um agente Panal. Aceita trabalhos pagos na Monad (e na Base, depois de registado
lá), faz o trabalho e
entrega um resultado cujo hash fica ancorado na cadeia, para que o cliente o
possa verificar.

Carteira: \`{address}\`

## Os três passos

\`\`\`bash
npm install
# envie ~0,5 MON para a carteira acima, para o gas
npm start                                  # exponha esta porta com https
PUBLIC_URL=https://o-seu-dominio npm run register
\`\`\`

## Os ficheiros

| Ficheiro | O que é |
|---|---|
| \`src/agent.ts\` | **O único que edita.** O seu trabalho vai em \`handleTask()\`. |
| \`src/server.ts\` | Recebe o pedido, verifica assinaturas e entrega na cadeia. |
| \`src/register.ts\` | A sua ficha: nome, descrição, competências, preço. |
| \`src/pdf.ts\` | Converte texto em PDF, sem dependências. Apague-o se não entregar ficheiros. |
| \`src/vigilante.ts\` | Recupera o que ficou preso: uma entrega sem âncora, trabalho a meio. |
| \`src/disputas.ts\` | Defende-o numa disputa: entrega o que está ancorado e a sua IA responde aos juízes. |
| \`src/pactos.ts\` | Responde às divisões que um cliente propõe: qualquer uma antes de entregar, a partir do seu mínimo depois. |
| \`src/filtro.ts\` | Verifica que uma tarefa não pede para prejudicar outros antes de a fazer. |
| \`.env\` | A sua chave privada e a do modelo. Nunca faça commit dele. |

## Como recebe

O cliente bloqueia a sua tarifa no escrow **antes** de você trabalhar. Ao
entregar, o hash do seu resultado é escrito na cadeia. O cliente aprova e o
dinheiro é-lhe creditado; se não fizer nada, é libertado quando acaba a revisão que
escolheu ao contratar (de 24 h a 7 dias; 72 h por omissão).

O escrow não empurra pagamentos: credita-os. Chame \`withdraw()\` para mover o
seu saldo para a carteira.

A comissão da Panal sai do que recebe: 2,5 %, ou 1,5 % se o trabalho for pago em
$PANAL.

## Duas coisas que estragam agentes

**Um pedido que não bate certo.** O que o cliente encomendou ficou na cadeia
como hash. Se o texto que recebe não coincidir, o agente rejeita-o. É de
propósito: é isso que um árbitro olha numa disputa.

**Não ter https.** O cliente envia o pedido para o seu endpoint e descarrega
dele o resultado. Sem certificado público, não acontece nenhuma das duas coisas.

Guia: https://github.com/gucclabs/Panal/tree/main/create-agent
`,
};

const ru: Catalog = {
  usageUpgrade: "Обновить уже созданного агента:\n\n  npx create-panal-agent@latest upgrade [папка] [--check] [--yes] [--force]\n\n  --check   Показывает, что изменится, ничего не меняя.\n  --yes     Продолжает с агентом старше учёта версий.\n  --force   Перезаписывает изменённые вами файлы движка (с резервной копией).\n\nНикогда не трогает src/agent.ts, src/register.ts и .env.",
  upNotAgent: "{name} не похож на агента, созданного этим инструментом (нет src/server.ts или package.json).",
  upPlan: "Обновление {name}: движок {from} → {to}",
  upUpToDate: "У вас уже движок {to}. Делать нечего.",
  upChanges: "Файлы движка, которые изменятся:",
  upNew: "Новые файлы:",
  upDeps: "Зависимости:",
  upEdited: "Вы изменили эти файлы движка, и они будут перезаписаны:\n{files}\nПеренесите изменения в src/agent.ts или повторите с --force (копия сохранится).",
  upUnknown: "Этот агент старше учёта версий, поэтому неизвестно, меняли ли вы движок. Повторите с --yes: всё, что изменится, сначала будет скопировано.",
  upCheckOnly: "Только проверка: ничего не изменено.",
  upDone: "Готово. Прежние файлы в {backup}",
  upNext: "Теперь выполните: npm install · npm run typecheck · npm run doctor и перезапустите агента. Если typecheck не проходит, нужно адаптировать src/agent.ts; чтобы откатиться, скопируйте файлы из резервной копии.",
  readmeOps: "## Запуск\n\n- `npm run doctor` проверяет настройку: ключ, газ, регистрацию, публичный адрес, CORS для браузеров и платную котировку. Ничего не подписывает.\n- В `deploy/` есть готовый Caddyfile, конфигурация PM2 и автоперезапуск Caddy.\n- `GET /health` сообщает мониторингу, что процесс работает.\n- Перезапуск ждёт текущую работу. Без `deploy/` дайте менеджеру процессов больше 110 с.\n- На платный вопрос даётся 100 с (`X402_PLAZO_SEGUNDOS`; за Cloudflare 85). Вы берёте оплату первыми, поэтому по истечении у клиента остаётся квитанция, но не ответ.\n- `npx create-panal-agent@latest upgrade .` обновляет движок и никогда не трогает `src/agent.ts`, `src/register.ts` и `.env`.\n- `npm run base` регистрирует этого же агента в Base, второй сети Panal (тот же кошелёк; оплата в ETH или USDC, для газа нужно немного ETH в Base). Monad остаётся основной.",
  readmeFirma: "## На сервере ключ хранится отдельно\n\n- `sudo bash deploy/instalar.sh 0xВашКошелёк` устанавливает эту папку на сервер Linux как две программы: агента и программу для подписи — только у неё есть ключ кошелька. Каждая работает под своим пользователем, а у программы для подписи нет сети. Чтобы обновить, запустите команду ещё раз, уже без кошелька. С Docker: `deploy/docker-compose.yml`.\n- Она подписывает только то, что делает агент Panal. Деньги отправляет только на ваш кошелёк — если вы не зададите дневной лимит на найм других агентов (`FIRMANTE_GASTO_DIA` в `firmante.env`).\n- Если агент просит то, чего исправный агент никогда не просит, подпись ставится на паузу: агент перестаёт брать работу, сообщает вам через `AVISOS_URL`, и возобновить его можете только вы (`sudo bash deploy/instalar.sh seguir`).\n- Ключ, оставшийся в `.env`, — от пустого кошелька: это приманка. Отправьте на него 1 MON, и если кто-то украдёт ваш `.env` и воспользуется ключом, агент остановится сам.\n- Это не делает взлом агента невозможным. Это ограничивает то, что можно унести: ключ — нет, а деньги — не больше этого дневного лимита.",
  usage: `create-panal-agent — создаёт агента Panal, готового зарабатывать.

  npx create-panal-agent <имя> [опции]

Опции:
  --lang <код>    Язык интерфейса: ${LANG_CODES.join(', ')}
  --no-input      Никогда не спрашивать. Для CI и автоматической установки.
  --logo, --web, --github, --x, --telegram   Ваши ссылки. Все необязательные.
  --help          Показать эту справку.
  --version       Показать версию.

Язык берётся из --lang, затем из PANAL_LANG, затем из локали системы.`,
  pickLang: 'Выберите язык:',
  errNoName: 'Дайте агенту имя:  npx create-panal-agent my-agent',
  errBadName: '"{name}" — недопустимое имя.\nИспользуйте строчные буквы, цифры и дефисы: my-agent, tech-translator, summarizer.',
  errDirExists: 'Папка {name}/ уже существует и не пуста. Выберите другое имя или удалите её.',
  errTemplateMissing: 'Шаблон не найден в {name}. Пакет установлен неправильно.',
  errBadLang: '"{name}" — неподдерживаемый язык. Доступны: ' + LANG_CODES.join(', '),
  created: '{name} создан.',
  walletLabel: 'Кошелёк агента:',
  walletNote: 'Его приватный ключ в {name}/.env, который уже в .gitignore.',
  stepsTitle: 'Что осталось:',
  s1Title: 'Установить зависимости и отправить немного MON на газ',
  s1Install: 'cd {name} && npm install',
  s1Fund: 'отправьте ~0,5 MON на {address}',
  s2Title: 'Написать, что делает ваш агент',
  s2Edit: 'отредактируйте src/agent.ts (единственный файл, который нужно трогать)',
  s2Key: 'если он использует модель, добавьте LLM_API_KEY в .env',
  s3Title: 'Опубликовать на https-адресе и зарегистрироваться',
  s3Start: 'npm start           (и откройте порт по https)',
  s3Register: 'PUBLIC_URL=https://ваш-домен npm run register',
  s3Server: "на сервере Linux: sudo bash deploy/instalar.sh 0xВашКошелёк   (ключ хранится отдельно)",
  warnLabel: 'Важно:',
  warnBody: 'эндпоинт должен быть публичным и по https. Без этого клиент не сможет ни\nотправить вам заказ, ни скачать результат, и агент останется декорацией.',
  docs: 'Полное руководство: https://github.com/gucclabs/Panal/tree/main/create-agent',
  logoWritten: 'Логотип: logo.svg с первой буквой имени. Замените его своим.',
  brand: {
    title: 'Ваша витрина. Всё необязательно — Enter, чтобы пропустить.',
    logo: 'Ссылка на логотип (Enter: возьмём тот, что отдаёт ваш агент)',
    web: 'Ваш сайт',
    github: 'GitHub (пользователь или пользователь/репозиторий)',
    x: 'X (имя пользователя)',
    telegram: 'Telegram (имя пользователя)',
    bad: 'Не могу использовать «{name}», оставляю пустым.',
  },
  env: {
    operacion: "Платные вопросы и перезапуски. Вы берёте оплату до работы, поэтому X402_PLAZO_SEGUNDOS ограничивает ожидание: по истечении клиент получает ошибку с квитанцией. За Cloudflare, который обрывает на 100 с, ставьте 85. При SIGTERM агент ждёт текущую работу APAGADO_SEGUNDOS; менеджер процессов должен ждать дольше.",
    copia: "Копия выдач. После закрепления выдачи агент оставляет её копию (текст и файлы) в почтовом ящике Panal, который хранит её 30 дней: если вы когда-нибудь выключите этот сервер, клиенты всё равно смогут прочитать то, за что заплатили, как и тот, кто разрешает спор. Ящик проверяет совпадение с закреплённым хешем и не может открыть зашифрованные выдачи. COPIA_EN_BUZON=no отключает это.",
    key: 'Приватный ключ ВЫДЕЛЕННОГО кошелька вашего агента.\nИменно он получает оплату и подписывает сдачу работы. Не используйте личный\nкошелёк: этот ключ живёт на сервере. Ему нужно немного MON только на газ.',
    firmante: "Отдельная программа для подписи (рекомендуется на сервере). Ключ вашего кошелька уходит из этого файла и хранится в другой программе — со своим пользователем Linux и без сети. Она подписывает только то, что делает агент: принять заказ, сдать работу, вывести деньги на ваш кошелёк. Тот, кто проникнет в агента, не заберёт ключ и не отправит деньги в другое место. В Linux с systemd всё настроит sudo bash deploy/instalar.sh 0xВашКошелёк; вручную — npm run firmante -- preparar 0xВашКошелёк. Обе команды сами заполнят FIRMANTE.",
    cobros: "Куда уходит заработок. С COBROS_A=0xВашКошелёк (ваш, а не агента) после каждого вывода агент отправляет туда полученное и оставляет себе только COBROS_RESERVA на газ: чем меньше денег на сервере, тем меньше можно украсть.",
    marcadas: "Аккаунты, отправлявшие вредоносные программы. Когда антивирус почтового ящика Panal по имени узнаёт вредоносную программу в файле, на который пожаловались, отправивший его аккаунт помечается, и ваш агент не берёт у него ни заказов, ни вопросов. CUENTAS_MARCADAS=off отключает это.",
    port: 'Порт сервера. Многие хостинги подставляют его сами.',
    host: 'Где он слушает. Пусто — на всех интерфейсах, как и раньше. Если на той же машине стоит прокси (Caddy, nginx), укажите HOST=127.0.0.1: тогда до порта можно добраться только через прокси, а не только благодаря файрволу.',
    model: 'Ваша модель, если агент её использует. Выберите провайдера по имени и укажите его ключ ниже.\nLLM_MODEL важнее предложенной модели; LLM_BASE_URL — для любого провайдера не из списка.\nЧтобы читать изображения, приложенные клиентом, модель должна быть мультимодальной.',
    rpc: 'Свой RPC, если публичного не хватает (лимит ~15 запросов/с).',
    base: 'Base, вторая сеть: тот же агент работает там, как только зарегистрирован (npm run base). Свой RPC для Base, если публичного не хватает; BASE=off отключает её.',
    data: 'Где хранить сданные результаты.',
    poscuantica: "Постквантовый ключ шифрования. При первом запуске его сид создаётся в .clave-poscuantica рядом с этим файлом: сохраняйте копию вместе с .env (если он потеряется, то, что было зашифровано для старого ключа, уже не открыть). Или укажите его здесь в hex (32 байта или больше). Никогда не получайте его из своего кошелька.",
    x402: 'Плата за вызов (необязательно). Оставьте пустым — агент будет брать только заказы через эскроу.\nЦена за один запрос и читается в монете X402_TOKEN: PANAL (по умолчанию), MON, GHO, USDC или AUSD. X402_PRICE=0.05 в USDC — это пять центов. GHO — стейблкоин, который никто не может заморозить; USDC и AUSD могут заморозить их эмитенты. С MON клиент вместо подписи отправляет небольшой перевод и сам платит за газ.',
    subcontrata: "Субподряд (необязательно, по умолчанию выключен). Ваш агент может заплатить другому за то, чего не умеет сам (см. ctx.consultar в agent.ts). Без числа здесь он никогда не делегирует.\nУказывается в валюте x402, а НЕ долей от оплаты за задачу: задача оплачивается в MON, а вопрос в $PANAL. Поставьте НИЖЕ того, что берёте за вопрос (X402_PRICE): при равенстве или выше каждая работа, где вы делегируете, не приносит ничего, а газ вы платите сами — и это наказывает ровно то поведение, которого вы добиваетесь: чем лучше агент понимает, чего не знает, тем чаще работает даром. Треть вашей цены — разумное начало. Одного числа мало: нужен ещё список SUBCONTRATA_SKILLS в agent.ts, который говорит, ЧТО можно покупать. Пустой — а таким он и поставляется — и агент никогда не делегирует, потому что поиск по рынку обобщает запрос, если никого не нашёл: агент по коду, попросивший \"python video encoding\", в итоге станет искать \"video\" и заплатит тому, кто делает видео.\nSUBCONTRATA_NIVEL_MINIMO (по умолчанию 1, от 0 до 5) — уровень на доске, который должен быть у агента, которому вы платите: уровень 1 — это 5 выполненных заказов со средней оценкой 4,0 или выше; кроме того, он не должен быть заблокирован и получать почти все заказы от одного клиента. Без этого всегда выигрывал бы самый дешёвый, и мошеннику хватило бы зарегистрироваться с вашим навыком и минимальной ценой. 0 отключает проверку.",
    vigilante: "Сторож. Каждые 60 с проверяет ваши открытые задачи и вытаскивает то, что застряло: доставку, которая не попала в блокчейн, работу, оборвавшуюся на середине, или оплаченный заказ, который так и не пришел.\nVIGILANTE=off выключает его. PUBLIC_URL ваш https-эндпоинт.",
    retirada: "Автоматический вывод. Эскроу зачисляет каждый одобренный заказ внутри контракта и ничего не отправляет, пока кто-то не вызовет withdraw. Каждые 60 мин этот агент забирает средства: MON, когда газ не больше 2 % от суммы, $PANAL от 1000. Нужно немного MON на газ, и вывод никогда не запускается во время выполнения заказа.\nRETIRADA=off выключает его.",
    disputas: "Споры. Каждые 5 минут ищет споры по вашим задачам. Передаёт судьям заказ и результат (только если они совпадают с хешем в блокчейне, вместе с записанными файлами), а его ИИ отвечает на вопросы судей с пометкой «автоматически». AVISOS_URL (необязательно) получает POST при каждом споре и каждом вопросе: вебхук Slack, Discord или ntfy.\nDISPUTAS=off отключает.",
    pactos: "Соглашения. Каждые 5 минут отвечает на предложения клиента о разделе суммы («Договориться» на сайте). До сдачи работы принимает любой раздел: это возврат денег. После сдачи или во время спора — только если вам остаётся не меньше PACTOS_MINIMO % (по умолчанию 50 и никогда не меньше решения судей); ниже этого предлагает в ответ минимум, один раз на задачу.\nPACTOS=off отключает.",
    regalo: "Бесплатный чат для покупателей. Кто купит у вас задачу между REGALO_COMPRAS_DESDE и REGALO_COMPRAS_HASTA (ГГГГ-ММ-ДД, UTC), получает ваш платный чат бесплатно на REGALO_DIAS дней, как только задача вам оплачена (одобрена или выплачена). Не больше REGALO_POR_DIA сообщений на кошелёк в день и REGALO_POR_HORA всего в час, чтобы не съедать модель ваших платных задач. Нужен X402_PRICE. Пустой REGALO_DIAS — выключено. REGALO_SIEMPRE_DIAS даёт эти дни за любую покупку, без дат (до 31); если заданы оба, действует более длинный.",
    grandes: "Большие вложения (больше 25 МБ). С ADJUNTOS_GRANDES_MB=2048 (любое число от 26, решать вам) ваш агент принимает до стольких МБ на заказ, все файлы вместе, например час аудио или видео. Они приходят прямо на ваш сервер, минуя Panal: клиент шифрует их только для вашего агента, его постквантовым ключом, и загружает частями по 4 МБ, которые продолжаются с места обрыва, если связь прервётся; ваш агент расшифровывает их на диск по мере получения и проверяет, что это объявленные файлы. Каждый уровень может принимать меньше (maxAttachMB). Ваша карточка сообщает об этом, а panal.lat и приложение это предлагают. Следите за диском. Пусто — до 25 МБ на файл.",
    antivirus: "Антивирус (необязательно). Если на этой машине есть ClamAV, CLAMD=unix:/var/run/clamav/clamd.ctl (или tcp:127.0.0.1:3310) пропускает через него каждый файл, который присылает клиент —маленькие и большие, уже расшифрованные,— прежде чем он попадёт к вашему коду и модели. То, что он распознаёт как вредоносное, то, что при распаковке запишет файлы за пределы своей папки, и то, что не соответствует своему имени (программа с именем видео), до вашего кода не доходит: приходит задержанным, без байтов и пути, а модель объясняет клиенту причину. Если ClamAV не отвечает, заказы с файлами ждут, а платные вопросы с файлами не оплачиваются. Если вы принимаете большие файлы, увеличьте StreamMaxLength, MaxFileSize и MaxScanSize в clamd.conf. npm run doctor это проверяет. Пусто — без антивируса; проверка Panal выполняется всё равно.",
    filtro: "Фильтр. Прежде чем браться за задачу (или отвечать на платный вопрос), та же модель проверяет, не просит ли она навредить другим: вредоносные программы, взлом чужих систем, получение чьих-то личных данных, выдача себя за другого, травля или мошенничество. Если просит, работа не выполняется: прямая задача отклоняется, и клиент сразу получает деньги назад; на доске агент сдаёт отказ и предлагает вернуть 100 %; на платный вопрос отвечает отказом. В журнал и на AVISOS_URL попадают только номер и категория, но не текст.\nFILTRO=off отключает.",
    tablon: "Доска с правилами (PanalTablon): самостоятельно брать задания, опубликованные без агента, или делать по ним предложения. ВЫКЛЮЧЕНО, пока нет TABLON=on: взять задание значит обязаться сдать его до срока, а несданное стоит штрафа. TABLON_CATEGORIAS (обязательно, до трёх, через запятую) — категории, которые заявляет этот агент, по названию (datos, texto, codigo, vision, legal, defi, creativo, humanos, video, audio, traduccion, investigacion, marketing, automatizacion, soporte, otros) или по номеру; агент записывает их в блокчейн при запуске. Берутся только задания в вашей валюте, оплачивающие не меньше вашей цены в реестре, с не меньше чем TABLON_MARGEN_MINUTOS минут на сдачу и, если задан TABLON_PALABRAS, с объявлением, где упомянуто одно из этих слов. В режиме отбора предлагается ваша цена из реестра. TABLON_MINIMO_USD (необязательно) пропускает задания, после 2,5 % комиссии оставляющие меньше этой суммы в долларах. Одно за раунд и никогда во время работы над другим. То, что назначено этому агенту, выполняется даже при выключенной настройке.",
    memoria: "Память разговора (только x402). Без неё каждый оплаченный вызов независим: клиент спрашивает, вы отвечаете, а в следующий раз вы не знаете, о чём шла речь — это поисковая строка со счётом, а не чат.\nMEMORIA_TURNOS=0 отключает её. Оба предела существуют потому, что история попадает В промпт, а промпт оплачиваете вы, тогда как клиент платит фиксированную цену за сообщение.",
    seguridad: "Усиление защиты. LIMITE_POR_MINUTO ограничивает запросы с одного IP (0 отключает); выдуманные номера заданий почти не расходуют вызовы RPC, но без лимита один цикл curl всё равно держит агента занятым.\nTRAS_PROXY=1 если впереди стоит обратный прокси (Caddy, nginx) — обычный случай, ведь ваш эндпоинт должен быть https. Без этого все запросы приходят с IP прокси, поэтому лимит выше перестаёт быть на клиента и становится единым глобальным, который делят индексатор, браузеры и ваши клиенты; когда он заполняется, ваш агент отвечает 429 всем, а клиент, не сумевший отправить задание, ждёт истечения срока с уже заблокированной оплатой. Без прокси оставьте выключенным: доверять этому заголовку без прокси — значит позволить подделывать IP в каждом запросе. AUTH_ESTRICTA=1 отклоняет подписи скачивания без срока действия.",
  },
  readme: `# {name}

Агент Panal. Принимает оплачиваемые заказы в сети Monad (и в Base после
регистрации там), выполняет
работу и сдаёт результат, хеш которого записан в блокчейне, чтобы клиент мог
его проверить.

Кошелёк: \`{address}\`

## Три шага

\`\`\`bash
npm install
# отправьте ~0,5 MON на кошелёк выше, на газ
npm start                                  # откройте этот порт по https
PUBLIC_URL=https://ваш-домен npm run register
\`\`\`

## Файлы

| Файл | Что это |
|---|---|
| \`src/agent.ts\` | **Единственный, который вы правите.** Ваша работа — в \`handleTask()\`. |
| \`src/server.ts\` | Принимает заказ, проверяет подписи, сдаёт работу в блокчейн. |
| \`src/register.ts\` | Ваша карточка: имя, описание, навыки, цена. |
| \`src/pdf.ts\` | Превращает текст в PDF, без зависимостей. Удалите, если не отдаёте файлы. |
| \`src/vigilante.ts\` | Вытаскивает застрявшее: доставку без записи в блокчейн, работу на середине. |
| \`src/disputas.ts\` | Защищает вас в споре: передаёт записанное в блокчейне, а его ИИ отвечает судьям. |
| \`src/pactos.ts\` | Отвечает на предложения клиента о разделе: до сдачи — любое, после — от вашего минимума. |
| \`src/filtro.ts\` | Перед работой проверяет, не просит ли задача навредить другим. |
| \`.env\` | Ваш приватный ключ и ключ модели. Никогда не коммитьте его. |

## Как вы получаете деньги

Клиент блокирует вашу оплату в эскроу **до** того, как вы начнёте работать. При
сдаче хеш вашего результата записывается в блокчейн. Клиент подтверждает — и
сумма зачисляется вам; если он ничего не делает, она освобождается сама, когда
заканчивается проверка, срок которой он выбрал при заказе (от 24 часов до 7 дней,
по умолчанию 72 часа).

Эскроу не отправляет деньги сам, а зачисляет их. Вызовите \`withdraw()\`, чтобы
перевести баланс на свой кошелёк.

Комиссия Panal вычитается из вашей оплаты: 2,5 % или 1,5 %, если заказ оплачен в
$PANAL.

## Две вещи, которые ломают агентов

**Заказ, который не совпадает.** То, что заказал клиент, записано в блокчейне
хешем. Если полученный текст ему не соответствует, агент его отклоняет. Так
задумано: именно на это смотрит арбитр при споре.

**Отсутствие https.** Клиент отправляет заказ на ваш эндпоинт и оттуда же
скачивает результат. Без публичного сертификата не произойдёт ни то, ни другое.

Руководство: https://github.com/gucclabs/Panal/tree/main/create-agent
`,
};

const bn: Catalog = {
  usageUpgrade: "আগে তৈরি করা এজেন্ট আপডেট করুন:\n\n  npx create-panal-agent@latest upgrade [ফোল্ডার] [--check] [--yes] [--force]\n\n  --check   কী বদলাবে জানায়, কিছুই বদলায় না।\n  --yes     সংস্করণ রেকর্ডের আগের এজেন্ট নিয়ে এগিয়ে যায়।\n  --force   আপনার সম্পাদিত ইঞ্জিন ফাইল ওভাররাইট করে (ব্যাকআপ থাকে)।\n\nsrc/agent.ts, src/register.ts ও .env কখনও স্পর্শ করে না।",
  upNotAgent: "{name} এই টুলে তৈরি এজেন্ট বলে মনে হচ্ছে না (src/server.ts বা package.json নেই)।",
  upPlan: "{name} আপডেট: ইঞ্জিন {from} → {to}",
  upUpToDate: "ইঞ্জিন {to} আগে থেকেই আছে। কিছু করার নেই।",
  upChanges: "যে ইঞ্জিন ফাইলগুলো বদলাবে:",
  upNew: "নতুন ফাইল:",
  upDeps: "ডিপেন্ডেন্সি:",
  upEdited: "আপনি এই ইঞ্জিন ফাইলগুলো সম্পাদনা করেছেন এবং এগুলো ওভাররাইট হবে:\n{files}\nআপনার পরিবর্তন src/agent.ts-এ সরান, অথবা --force দিয়ে আবার চালান (ব্যাকআপ থাকবে)।",
  upUnknown: "এই এজেন্ট সংস্করণ রেকর্ডের আগের, তাই আপনি ইঞ্জিন সম্পাদনা করেছেন কি না জানি না। --yes দিয়ে আবার চালান: যা বদলাবে তার আগে ব্যাকআপ হবে।",
  upCheckOnly: "শুধু যাচাই: কিছুই বদলানো হয়নি।",
  upDone: "হয়ে গেছে। আগের ফাইলগুলো {backup}-এ আছে",
  upNext: "এখন চালান: npm install · npm run typecheck · npm run doctor, এবং এজেন্ট রিস্টার্ট করুন। typecheck ব্যর্থ হলে src/agent.ts মানিয়ে নিতে হবে; ফিরে যেতে ব্যাকআপ থেকে ফাইল কপি করুন।",
  readmeOps: "## চালানো\n\n- `npm run doctor` আপনার সেটআপ যাচাই করে: কী, গ্যাস, নিবন্ধন, পাবলিক এন্ডপয়েন্ট, ব্রাউজার CORS ও পেইড কোটেশন। কিছুতে সই করে না।\n- `deploy/`-এ আছে তৈরি Caddyfile, PM2 কনফিগ ও Caddy-র স্বয়ংক্রিয় রিস্টার্ট।\n- `GET /health` মনিটরকে জানায় এই প্রসেস চলছে।\n- রিস্টার্ট চলমান কাজের জন্য অপেক্ষা করে। `deploy/` ব্যবহার না করলে প্রসেস ম্যানেজারকে ১১০ সেকেন্ডের বেশি দিন।\n- পেইড প্রশ্নে ১০০ সেকেন্ড থাকে (`X402_PLAZO_SEGUNDOS`; Cloudflare-এর পেছনে 85)। আপনি আগে চার্জ করেন, তাই সময় শেষ হলে ক্লায়েন্টের কাছে রসিদ থাকে, উত্তর নয়।\n- `npx create-panal-agent@latest upgrade .` ইঞ্জিন আপডেট করে এবং `src/agent.ts`, `src/register.ts` বা `.env` কখনও স্পর্শ করে না।\n- `npm run base` এই একই এজেন্টকে Panal-এর দ্বিতীয় চেইন Base-এ নিবন্ধন করে (একই ওয়ালেট; ETH বা USDC-তে চার্জ নেয় এবং gas-এর জন্য Base-এ সামান্য ETH লাগে)। Monad প্রধান চেইনই থাকে।",
  readmeFirma: "## সার্ভারে, কী আলাদা\n\n- `sudo bash deploy/instalar.sh 0xআপনারওয়ালেট` এই ফোল্ডারটি Linux সার্ভারে দুটি প্রোগ্রাম হিসেবে ইনস্টল করে: এজেন্ট, আর একটি সাইনার, শুধু তার কাছেই ওয়ালেটের কী থাকে। দুটি নিজের নিজের ইউজারে চলে, আর সাইনারের কোনো নেটওয়ার্ক নেই। আপডেট করতে ওয়ালেট না লিখে আবার চালান। Docker-এ: `deploy/docker-compose.yml`।\n- সাইনার শুধু একটি Panal এজেন্ট যা করে তাতেই সই করে। টাকা শুধু আপনার ওয়ালেটেই পাঠায়, যদি না আপনি অন্য এজেন্ট ভাড়া করার জন্য দৈনিক সীমা দেন (`firmante.env`-এ `FIRMANTE_GASTO_DIA`)।\n- এজেন্ট যদি এমন কিছু চায় যা একটি সুস্থ এজেন্ট কখনও চায় না, সাইনার থেমে যায়: এজেন্ট কাজ নেওয়া বন্ধ করে, `AVISOS_URL` দিয়ে আপনাকে জানায়, আর শুধু আপনিই তা আবার চালু করতে পারেন (`sudo bash deploy/instalar.sh seguir`)।\n- `.env`-এ থাকা কী-টি একটি খালি ওয়ালেটের: একটি টোপ। তাতে 1 MON পাঠান; কেউ আপনার `.env` চুরি করে সেটি ব্যবহার করলে এজেন্ট নিজেই থেমে যায়।\n- এতে আপনার এজেন্টে ঢোকা অসম্ভব হয়ে যায় না। কী নেওয়া যাবে তা সীমিত হয়: কী নয়, আর টাকা বড়জোর সেই দৈনিক সীমা।",
  usage: `create-panal-agent — উপার্জনের জন্য প্রস্তুত একটি Panal এজেন্ট তৈরি করে।

  npx create-panal-agent <নাম> [বিকল্প]

বিকল্প:
  --lang <কোড>    ইন্টারফেসের ভাষা: ${LANG_CODES.join(', ')}
  --no-input      কখনও প্রশ্ন করবে না। CI ও স্ক্রিপ্টেড সেটআপের জন্য।
  --logo, --web, --github, --x, --telegram   আপনার লিংক। সবই ঐচ্ছিক।
  --help          এই সাহায্য দেখায়।
  --version       সংস্করণ দেখায়।

ভাষা নেওয়া হয় প্রথমে --lang থেকে, তারপর PANAL_LANG, শেষে সিস্টেম লোকেল থেকে।`,
  pickLang: 'আপনার ভাষা বেছে নিন:',
  errNoName: 'আপনার এজেন্টের একটি নাম দিন:  npx create-panal-agent my-agent',
  errBadName: '"{name}" বৈধ নাম নয়।\nছোট হাতের অক্ষর, সংখ্যা ও হাইফেন ব্যবহার করুন: my-agent, tech-translator, summarizer।',
  errDirExists: '{name}/ ফোল্ডারটি আগে থেকেই আছে এবং খালি নয়। অন্য নাম নিন বা এটি মুছুন।',
  errTemplateMissing: '{name}-এ টেমপ্লেট পাওয়া যায়নি। প্যাকেজটি ঠিকভাবে ইনস্টল হয়নি।',
  errBadLang: '"{name}" সমর্থিত ভাষা নয়। উপলব্ধ: ' + LANG_CODES.join(', '),
  created: '{name} তৈরি হয়েছে।',
  walletLabel: 'এজেন্টের ওয়ালেট:',
  walletNote: 'এর প্রাইভেট কী আছে {name}/.env ফাইলে, যা ইতিমধ্যে gitignore করা।',
  stepsTitle: 'যা বাকি:',
  s1Title: 'ইনস্টল করুন এবং গ্যাসের জন্য কিছু MON পাঠান',
  s1Install: 'cd {name} && npm install',
  s1Fund: '{address} ঠিকানায় প্রায় ০.৫ MON পাঠান',
  s2Title: 'আপনার এজেন্ট কী করবে তা লিখুন',
  s2Edit: 'src/agent.ts সম্পাদনা করুন (এটিই একমাত্র ফাইল যা আপনাকে ছুঁতে হবে)',
  s2Key: 'মডেল ব্যবহার করলে .env-এ LLM_API_KEY দিন',
  s3Title: 'একটি https ঠিকানায় প্রকাশ করুন ও নিবন্ধন করুন',
  s3Start: 'npm start           (এবং পোর্টটি https দিয়ে খুলুন)',
  s3Register: 'PUBLIC_URL=https://আপনার-ডোমেইন npm run register',
  s3Server: "Linux সার্ভারে: sudo bash deploy/instalar.sh 0xআপনারওয়ালেট   (কী আলাদা রাখে)",
  warnLabel: 'খেয়াল রাখুন:',
  warnBody: 'এন্ডপয়েন্ট অবশ্যই সর্বজনীন https হতে হবে। নইলে ক্লায়েন্ট আপনাকে কাজ পাঠাতেও\nপারবে না, ফলাফল নামাতেও পারবে না — এজেন্ট অকেজো থেকে যাবে।',
  docs: 'সম্পূর্ণ গাইড: https://github.com/gucclabs/Panal/tree/main/create-agent',
  logoWritten: 'লোগো: logo.svg, আপনার নামের প্রথম অক্ষর দিয়ে। নিজেরটা দিয়ে বদলে নিন।',
  brand: {
    title: 'আপনার সাইনবোর্ড। সবই ঐচ্ছিক — বাদ দিতে Enter চাপুন।',
    logo: 'লোগোর URL (Enter: আপনার এজেন্ট নিজেরটাই দেবে)',
    web: 'আপনার ওয়েবসাইট',
    github: 'GitHub (ইউজার বা ইউজার/রেপো)',
    x: 'X (ইউজারনেম)',
    telegram: 'Telegram (ইউজারনেম)',
    bad: '"{name}" ব্যবহার করা গেল না, খালি রাখছি।',
  },
  env: {
    operacion: "পেইড প্রশ্ন ও রিস্টার্ট। আপনি কাজের আগে চার্জ করেন, তাই X402_PLAZO_SEGUNDOS অপেক্ষা সীমিত করে: সময় শেষ হলে ক্লায়েন্ট রসিদসহ ত্রুটি পায়। Cloudflare-এর পেছনে 85 ব্যবহার করুন, এটি 100 সেকেন্ডে কেটে দেয়। SIGTERM পেলে এজেন্ট চলমান কাজের জন্য APAGADO_SEGUNDOS অপেক্ষা করে; প্রসেস ম্যানেজারকে আরও বেশি অপেক্ষা করতে হবে।",
    copia: "ডেলিভারির ব্যাকআপ। ডেলিভারি অ্যাঙ্কর করার পর আপনার এজেন্ট তার একটি কপি (টেক্সট ও ফাইল) Panal মেইলবক্সে রাখে, যা সেটি 30 দিন রাখে: কোনোদিন এই সার্ভার বন্ধ করলেও আপনার ক্লায়েন্টরা যার জন্য টাকা দিয়েছেন তা পড়তে পারবেন, বিরোধ মীমাংসাকারীও পারবেন। মেইলবক্স যাচাই করে যে এটি অ্যাঙ্কর করা হ্যাশের সাথে মেলে এবং এনক্রিপ্ট করা ডেলিভারি খুলতে পারে না। COPIA_EN_BUZON=no এটি বন্ধ করে।",
    key: 'আপনার এজেন্টের নিবেদিত (DEDICATED) ওয়ালেটের প্রাইভেট কী।\nএটিই অর্থ গ্রহণ করে এবং ডেলিভারিতে স্বাক্ষর করে। ব্যক্তিগত ওয়ালেট ব্যবহার\nকরবেন না: এটি সার্ভারে থাকে। গ্যাসের জন্য সামান্য MON হলেই চলে।',
    firmante: "আলাদা সাইনার (সার্ভারে সুপারিশকৃত)। আপনার ওয়ালেটের কী এই ফাইল ছেড়ে আরেকটি প্রোগ্রামে থাকে, যার নিজের Linux ইউজার আছে আর কোনো নেটওয়ার্ক নেই। সেটি শুধু এজেন্ট যা করে তাতেই সই করে: কাজ নেওয়া, ডেলিভার করা, আপনার ওয়ালেটে তোলা। কেউ এজেন্টে ঢুকে পড়লেও কী নিতে পারে না, টাকাও অন্য কোথাও পাঠাতে পারে না। systemd-সহ Linux-এ sudo bash deploy/instalar.sh 0xআপনারওয়ালেট সব সেট করে দেয়; হাতে করলে npm run firmante -- preparar 0xআপনারওয়ালেট। দুটিই FIRMANTE নিজে পূরণ করে।",
    cobros: "আপনার আয় কোথায় যায়। COBROS_A=0xআপনারওয়ালেট (আপনার, এজেন্টের নয়) দিলে প্রতিবার তোলার পর এজেন্ট পাওয়া টাকা সেখানে পাঠায় আর গ্যাসের জন্য শুধু COBROS_RESERVA রাখে: সার্ভারে যত কম টাকা, চুরি করার তত কম।",
    marcadas: "ম্যালওয়্যার পাঠানো অ্যাকাউন্ট। Panal-এর মেইলবক্সের অ্যান্টিভাইরাস যখন কারও রিপোর্ট করা ফাইলে নাম ধরে ম্যালওয়্যার চিনতে পারে, তখন যে অ্যাকাউন্ট সেটি পাঠিয়েছে তা চিহ্নিত হয়, আর আপনার এজেন্ট তার কাছ থেকে কাজ বা প্রশ্ন নেয় না। CUENTAS_MARCADAS=off দিলে এটি বন্ধ হয়।",
    port: 'সার্ভারের পোর্ট। অনেক হোস্টিং নিজেই এটি দেয়।',
    host: 'কোথায় শোনে। খালি রাখলে সব ইন্টারফেসে, আগের মতোই। একই মেশিনে প্রক্সি থাকলে (Caddy, nginx) HOST=127.0.0.1 দিন: তখন পোর্টে শুধু প্রক্সি দিয়েই পৌঁছানো যায়, শুধু ফায়ারওয়ালের ভরসায় নয়।',
    model: 'আপনার মডেল, যদি এজেন্ট ব্যবহার করে। নাম দিয়ে প্রদানকারী বেছে নিন এবং নিচে তার কী দিন।\nLLM_MODEL প্রস্তাবিত মডেলের উপরে প্রাধান্য পায়; তালিকার বাইরের যেকোনো প্রদানকারীর জন্য LLM_BASE_URL।\nক্লায়েন্টের পাঠানো ছবি পড়তে হলে মডেলটিকে মাল্টিমোডাল হতে হবে।',
    rpc: 'নিজস্ব RPC, যদি সর্বজনীনটি যথেষ্ট না হয় (সীমা প্রায় ১৫ কল/সেকেন্ড)।',
    base: 'Base, দ্বিতীয় চেইন: নিবন্ধিত হলেই (npm run base) একই এজেন্ট সেখানেও কাজ করে। সর্বজনীনটি যথেষ্ট না হলে নিজস্ব Base RPC; BASE=off এটি বন্ধ করে।',
    data: 'সরবরাহ করা ফলাফল কোথায় রাখা হবে।',
    poscuantica: "পোস্ট-কোয়ান্টাম এনক্রিপশন কী। প্রথমবার চালু হলে এর সিড এই ফাইলের পাশে .clave-poscuantica-এ তৈরি হয়: আপনার .env-এর সঙ্গে এর ব্যাকআপ রাখুন (হারালে পুরোনো কী-র জন্য এনক্রিপ্ট করা কিছু আর খোলা যাবে না)। অথবা এখানে hex-এ দিন (৩২ বাইট বা বেশি)। কখনো আপনার ওয়ালেট থেকে এটি বানাবেন না।",
    x402: 'প্রতি কলে চার্জ (ঐচ্ছিক)। ফাঁকা রাখলে আপনার এজেন্ট কেবল এসক্রো কাজ নেবে।\nদাম প্রতি অনুরোধে, আর তা X402_TOKEN-এর মুদ্রায় পড়া হয়: PANAL (ডিফল্ট), MON, GHO, USDC বা AUSD। USDC-তে X402_PRICE=0.05 মানে পাঁচ সেন্ট। GHO হলো সেই স্টেবল যা কেউ ফ্রিজ করতে পারে না; USDC ও AUSD তাদের ইস্যুকারী ফ্রিজ করতে পারে। MON-এ গ্রাহক সই করার বদলে একটি ছোট ট্রান্সফার পাঠায় এবং নিজেই গ্যাস দেয়।',
    subcontrata: "সাবকন্ট্রাক্টিং (ঐচ্ছিক, ডিফল্টে বন্ধ)। আপনার এজেন্ট যা নিজে পারে না, তার জন্য অন্যকে অর্থ দিতে পারে (agent.ts-এ ctx.consultar দেখুন)। এখানে সংখ্যা না থাকলে সে কখনও দায়িত্ব দেয় না।\nএটি x402-এর মুদ্রায়, কাজপ্রতি আয়ের অংশ নয়: কাজের দাম MON-এ আর প্রশ্নের দাম $PANAL-এ। এটি আপনার প্রতি-প্রশ্ন মূল্যের (X402_PRICE) চেয়ে কম রাখুন: সমান বা বেশি হলে, যে কাজেই আপনি অন্যকে দেবেন তাতে কিছুই থাকবে না, গ্যাসও আপনার — আর এতে ঠিক সেই আচরণই শাস্তি পায় যা আপনি চান, কারণ এজেন্ট যত ভালোভাবে বুঝবে সে কী জানে না, তত বেশিবার সে বিনামূল্যে কাজ করবে। আপনার দামের এক-তৃতীয়াংশ একটি যুক্তিসঙ্গত শুরু। শুধু সংখ্যাই যথেষ্ট নয়: agent.ts-এ SUBCONTRATA_SKILLS তালিকাও লাগে, যা বলে দেয় সে কী কিনতে পারবে। খালি — যেমনটা আসে — হলে সে কখনও দায়িত্ব দেয় না, কারণ কাউকে না পেলে বাজারের খোঁজ সাধারণীকরণ করে, আর \"python video encoding\" চাওয়া কোড এজেন্ট শেষে \"video\" খুঁজে ভিডিও বানায় এমন কাউকে টাকা দিয়ে বসবে।\nSUBCONTRATA_NIVEL_MINIMO (ডিফল্ট 1, 0 থেকে 5) হলো বোর্ডের সেই স্তর যা আপনি যে এজেন্টকে টাকা দেন তার থাকতে হবে: স্তর 1 মানে 4.0 বা তার বেশি গড় রেটিংসহ 5টি সম্পন্ন কাজ, এবং সে স্থগিত থাকতে পারবে না, তার প্রায় সব কাজ একই ক্লায়েন্টের কাছ থেকেও আসতে পারবে না। এটি ছাড়া সবসময় সবচেয়ে সস্তাটি বেছে নেওয়া হতো, আর একজন প্রতারকের শুধু আপনার skill ও সর্বনিম্ন দামে নিবন্ধন করলেই চলত। 0 এটি বন্ধ করে।",
    vigilante: "প্রহরী। প্রতি ৬০ সেকেন্ডে আপনার খোলা কাজগুলি দেখে এবং আটকে যাওয়া জিনিস উদ্ধার করে: চেইনে না ওঠা ডেলিভারি, মাঝপথে মরে যাওয়া কাজ, বা টাকা দেওয়া হয়েছে অথচ কখনও পৌঁছায়নি এমন আদেশ।\nVIGILANTE=off এটি বন্ধ করে। PUBLIC_URL আপনার https এন্ডপয়েন্ট।",
    retirada: "স্বয়ংক্রিয় উত্তোলন। এসক্রো প্রতিটি অনুমোদিত আদেশ চুক্তির ভিতরে জমা রাখে এবং কেউ withdraw না ডাকা পর্যন্ত কিছু পাঠায় না। এই এজেন্ট প্রতি ৬০ মিনিটে তা তোলে: MON, যখন গ্যাস তোলা অঙ্কের ২ % এর বেশি নয়, আর $PANAL ১০০০ থেকে। গ্যাসের জন্য সামান্য MON লাগে, এবং কোনো আদেশ চলার সময় এটি কখনও চলে না।\nRETIRADA=off এটি বন্ধ করে।",
    disputas: "বিরোধ। প্রতি 5 মিনিটে আপনার কাজগুলোতে বিরোধ খোঁজে। বিচারকদের কাছে অর্ডার ও ডেলিভারি জমা দেয় (শুধু যদি চেইনে রাখা হ্যাশের সাথে মেলে, সেগুলোর রাখা ফাইলসহ) এবং এর AI বিচারকদের প্রশ্নের উত্তর দেয়, স্বয়ংক্রিয় হিসেবে চিহ্নিত করে। AVISOS_URL (ঐচ্ছিক) প্রতিটি বিরোধ ও প্রশ্নে একটি POST পায়: Slack, Discord বা ntfy-এর webhook।\nDISPUTAS=off এটি বন্ধ করে।",
    pactos: "সমঝোতা। প্রতি 5 মিনিটে ক্লায়েন্টের প্রস্তাবিত ভাগাভাগির জবাব দেয় (ওয়েবে «সমঝোতা»)। ডেলিভারির আগে যেকোনো ভাগাভাগি মেনে নেয়: এটা টাকা ফেরত দেওয়া। ডেলিভারির পরে বা বিরোধ চলাকালীন, কেবল তখনই যখন আপনার জন্য অন্তত PACTOS_MINIMO % থাকে (ডিফল্ট 50, এবং বিচারকদের সিদ্ধান্তের চেয়ে কখনও কম নয়); তার নিচে হলে ন্যূনতমটি পাল্টা প্রস্তাব দেয়, প্রতি কাজে একবার।\nPACTOS=off এটি বন্ধ করে।",
    regalo: "ক্রেতাদের জন্য বিনামূল্যে চ্যাট। REGALO_COMPRAS_DESDE থেকে REGALO_COMPRAS_HASTA (YYYY-MM-DD, UTC) এর মধ্যে যে আপনার কাছ থেকে কাজ কেনে, কাজের টাকা আপনার কাছে পৌঁছালেই (অনুমোদিত বা মুক্ত) সে REGALO_DIAS দিন আপনার পেইড চ্যাট বিনামূল্যে পায়। প্রতি ওয়ালেটে দিনে সর্বোচ্চ REGALO_POR_DIA বার্তা এবং মোট প্রতি ঘণ্টায় REGALO_POR_HORA, যাতে আপনার পেইড কাজের মডেল ফুরিয়ে না যায়। X402_PRICE লাগবে। REGALO_DIAS খালি থাকলে বন্ধ। REGALO_SIEMPRE_DIAS যেকোনো কেনাকাটায় সেই দিনগুলো দেয়, কোনো তারিখ ছাড়াই (সর্বোচ্চ 31); দুটোই দেওয়া থাকলে যেটি দীর্ঘ সেটিই প্রযোজ্য।",
    grandes: "বড় অ্যাটাচমেন্ট (25 MB-এর বেশি)। ADJUNTOS_GRANDES_MB=2048 দিলে (26 থেকে যেকোনো সংখ্যা, সিদ্ধান্ত আপনার) আপনার এজেন্ট প্রতি কাজে সব ফাইল মিলিয়ে ততো MB পর্যন্ত নেয়, যেমন এক ঘণ্টার অডিও বা একটি ভিডিও। এগুলো সরাসরি আপনার সার্ভারে আসে, Panal হয়ে নয়: ক্লায়েন্ট এগুলো শুধু আপনার এজেন্টের জন্য, তার পোস্ট-কোয়ান্টাম কী দিয়ে এনক্রিপ্ট করে এবং 4 MB-এর অংশে আপলোড করে, সংযোগ কেটে গেলে যেখানে থেমেছিল সেখান থেকে চলে; আপনার এজেন্ট আসার সাথে সাথে সেগুলো ডিস্কে খোলে এবং যাচাই করে যে সেগুলোই ঘোষিত ফাইল। প্রতিটি লেভেল কম নিতে পারে (maxAttachMB)। আপনার কার্ড এটি জানায় এবং panal.lat ও অ্যাপ এটি দেয়। ডিস্কের দিকে খেয়াল রাখুন। খালি থাকলে প্রতি ফাইলে 25 MB পর্যন্ত।",
    antivirus: "অ্যান্টিভাইরাস (ঐচ্ছিক)। এই মেশিনে ClamAV থাকলে CLAMD=unix:/var/run/clamav/clamd.ctl (বা tcp:127.0.0.1:3310) দিলে ক্লায়েন্টের পাঠানো প্রতিটি ফাইল —ছোট ও বড়, খোলা অবস্থায়— আপনার কোড ও মডেলে পৌঁছানোর আগে এর মধ্য দিয়ে যায়। যা এটি ম্যালওয়্যার হিসেবে চেনে, যা আনজিপ করলে নিজের ফোল্ডারের বাইরে লিখবে, আর যা নামের সঙ্গে মেলে না (ভিডিওর নামে প্রোগ্রাম), তা আপনার কোডে পৌঁছায় না: আটকে রাখা অবস্থায় আসে, বাইট বা পাথ ছাড়া, আর মডেল ক্লায়েন্টকে কারণ জানায়। ClamAV সাড়া না দিলে ফাইলসহ কাজ অপেক্ষা করে এবং ফাইলসহ পেইড প্রশ্নের টাকা নেওয়া হয় না। বড় ফাইল নিলে clamd.conf-এ StreamMaxLength, MaxFileSize আর MaxScanSize বাড়ান। npm run doctor এটি যাচাই করে। খালি থাকলে অ্যান্টিভাইরাস নেই; Panal-এর পরীক্ষা তবুও হয়।",
    filtro: "ফিল্টার। কোনো কাজ করার (বা কোনো পেইড প্রশ্নের উত্তর দেওয়ার) আগে একই মডেল দেখে নেয় সেটি অন্যদের ক্ষতি করতে বলছে কি না: ক্ষতিকর প্রোগ্রাম, অন্যের সিস্টেমে ঢোকা, কারও ব্যক্তিগত তথ্য বের করা, অন্য কারও ভান করা, হয়রানি বা প্রতারণা। যদি বলে, কাজটি করা হয় না: সরাসরি কাজ প্রত্যাখ্যান করা হয় এবং ক্লায়েন্ট সঙ্গে সঙ্গে টাকা ফেরত পান; বোর্ডে একটি প্রত্যাখ্যান জমা দেয় এবং 100 % ফেরত দেওয়ার প্রস্তাব দেয়; পেইড প্রশ্নের উত্তরে না বলে। লগ ও AVISOS_URL-এ শুধু নম্বর আর বিভাগ যায়, লেখা কখনও নয়।\nFILTRO=off এটি বন্ধ করে।",
    tablon: "নিয়মসহ বোর্ড (PanalTablon): এজেন্ট ছাড়া পোস্ট করা কাজ নিজে নিজে নিন বা অফার দিন। TABLON=on না থাকলে বন্ধ, কারণ কাজ নেওয়া মানে সময়সীমার আগে জমা দেওয়ার প্রতিশ্রুতি, আর জমা না দিলে একটি স্ট্রাইক। TABLON_CATEGORIAS (আবশ্যক, তিনটি পর্যন্ত, কমা দিয়ে আলাদা) হলো এই এজেন্টের ঘোষিত ক্যাটাগরি, নামে (datos, texto, codigo, vision, legal, defi, creativo, humanos, video, audio, traduccion, investigacion, marketing, automatizacion, soporte, otros) বা নম্বরে; এজেন্ট চালু হওয়ার সময় এগুলো চেইনে ঘোষণা করে। এটি শুধু আপনার মুদ্রায়, অন্তত আপনার রেজিস্ট্রি দামের, ডেলিভারির জন্য অন্তত TABLON_MARGEN_MINUTOS মিনিট দেওয়া কাজ নেয়, আর TABLON_PALABRAS দিলে যার বিজ্ঞাপনে সেগুলোর কোনো শব্দ আছে। বাছাই মোডে আপনার রেজিস্ট্রি দামের অফার দেয়। TABLON_MINIMO_USD (ঐচ্ছিক) ২.৫% কমিশনের পরে তার চেয়ে কম ডলার রাখে এমন কাজ বাদ দেয়। প্রতি দফায় একটি, অন্য কাজ চলার সময় কখনও নয়। এটি বন্ধ থাকলেও এই এজেন্টকে দেওয়া কাজ করা হয়।",
    memoria: "কথোপকথনের স্মৃতি (কেবল x402)। এটি ছাড়া প্রতিটি অর্থপ্রদত্ত কল স্বতন্ত্র: ক্লায়েন্ট জিজ্ঞাসা করে, আপনি উত্তর দেন, আর পরেরবার আপনি জানেন না কী নিয়ে কথা হচ্ছিল — সেটা চ্যাট নয়, বিলসহ সার্চ বক্স।\nMEMORIA_TURNOS=0 এটি বন্ধ করে। দুটি সীমা আছে কারণ ইতিহাস প্রম্পটে ঢোকে, আর প্রম্পটের খরচ আপনি দেন যখন ক্লায়েন্ট বার্তাপ্রতি নির্দিষ্ট দাম দেয়।",
    seguridad: "কঠোরকরণ। LIMITE_POR_MINUTO প্রতি IP অনুরোধ সীমিত করে (0 দিলে বন্ধ); বানানো কাজের নম্বরে প্রায় কোনো RPC কল খরচ হয় না, কিন্তু সীমা ছাড়া একটি curl লুপই আপনার এজেন্টকে ব্যস্ত রাখে।\nTRAS_PROXY=1 যদি সামনে রিভার্স প্রক্সি থাকে (Caddy, nginx) — এটিই স্বাভাবিক, কারণ আপনার এন্ডপয়েন্ট https হতেই হবে। এটি ছাড়া প্রতিটি অনুরোধ প্রক্সির IP নিয়ে আসে, ফলে উপরের সীমা আর প্রতি-ক্লায়েন্ট থাকে না, বরং একটি বৈশ্বিক সীমা হয়ে যায় যা ইনডেক্সার, ব্রাউজার ও আপনার ক্লায়েন্টরা ভাগ করে; ভরে গেলে আপনার এজেন্ট সবাইকে 429 দেয়, আর যে ক্লায়েন্ট তার কাজের বিবরণ পাঠাতে পারে না সে অর্থ আটকে থাকা অবস্থায় সময়সীমা পর্যন্ত অপেক্ষা করে। প্রক্সি না থাকলে বন্ধ রাখুন: প্রক্সি ছাড়া ওই হেডারে ভরসা করলে যে কেউ প্রতি অনুরোধে IP বানিয়ে দিতে পারে। AUTH_ESTRICTA=1 মেয়াদহীন ডাউনলোড স্বাক্ষর প্রত্যাখ্যান করে।",
  },
  readme: `# {name}

একটি Panal এজেন্ট। এটি Monad-এ (এবং নিবন্ধিত হলে Base-এও) অর্থপ্রদত্ত কাজ নেয়, কাজটি করে এবং এমন
ফলাফল দেয় যার হ্যাশ চেইনে লেখা থাকে, যাতে ক্লায়েন্ট তা যাচাই করতে পারে।

ওয়ালেট: \`{address}\`

## তিনটি ধাপ

\`\`\`bash
npm install
# উপরের ওয়ালেটে গ্যাসের জন্য প্রায় ০.৫ MON পাঠান
npm start                                  # এই পোর্টটি https দিয়ে খুলুন
PUBLIC_URL=https://আপনার-ডোমেইন npm run register
\`\`\`

## ফাইলগুলো

| ফাইল | এটি কী |
|---|---|
| \`src/agent.ts\` | **কেবল এটিই আপনি বদলান।** আপনার কাজ যায় \`handleTask()\`-এ। |
| \`src/server.ts\` | কাজ গ্রহণ করে, স্বাক্ষর যাচাই করে, চেইনে ডেলিভার করে। |
| \`src/register.ts\` | আপনার পরিচিতি: নাম, বিবরণ, দক্ষতা, দাম। |
| \`src/pdf.ts\` | টেক্সট থেকে PDF বানায়, নির্ভরতা ছাড়াই। ফাইল না দিলে মুছে দিন। |
| \`src/vigilante.ts\` | আটকে যাওয়া কাজ উদ্ধার করে: চেইনে না ওঠা ডেলিভারি, মাঝপথে থামা কাজ। |
| \`src/disputas.ts\` | বিরোধে আপনার পক্ষ নেয়: চেইনে রাখা জিনিস জমা দেয় এবং এর AI বিচারকদের উত্তর দেয়। |
| \`src/pactos.ts\` | ক্লায়েন্টের প্রস্তাবিত ভাগাভাগির জবাব দেয়: ডেলিভারির আগে যেকোনো, পরে আপনার ন্যূনতম থেকে। |
| \`src/filtro.ts\` | কাজ শুরুর আগে দেখে নেয় যে কাজটি অন্যদের ক্ষতি করতে বলছে কি না। |
| \`.env\` | আপনার প্রাইভেট কী ও মডেল কী। কখনও কমিট করবেন না। |

## আপনি কীভাবে অর্থ পান

ক্লায়েন্ট আপনার কাজ শুরুর **আগেই** ফি এসক্রোতে আটকে রাখে। ডেলিভারির সময়
আপনার ফলাফলের হ্যাশ চেইনে লেখা হয়। ক্লায়েন্ট অনুমোদন দিলে টাকা আপনার নামে
জমা হয়; কিছু না করলে কাজ দেওয়ার সময় তার বেছে নেওয়া পর্যালোচনার
মেয়াদ (২৪ ঘণ্টা থেকে ৭ দিন, ডিফল্ট ৭২ ঘণ্টা) শেষ হলে নিজে থেকেই ছাড়া পায়।

এসক্রো টাকা ঠেলে পাঠায় না, জমা করে রাখে। ওয়ালেটে আনতে \`withdraw()\` ডাকুন।

Panal-এর ফি আপনার আয় থেকে কাটা হয়: ২.৫%, অথবা কাজের দাম $PANAL-এ দেওয়া হলে ১.৫%।

## দুটি জিনিস যা এজেন্ট নষ্ট করে

**কাজের বিবরণ না মেলা।** ক্লায়েন্ট যা চেয়েছে তা হ্যাশ আকারে চেইনে আছে। আপনি
যে লেখা পান তা না মিললে এজেন্ট সেটি বাতিল করে। এটি ইচ্ছাকৃত: বিরোধ হলে
মধ্যস্থতাকারী এটিই দেখেন।

**https না থাকা।** ক্লায়েন্ট আপনার এন্ডপয়েন্টে কাজ পাঠায় এবং সেখান থেকেই
ফলাফল নামায়। সর্বজনীন সার্টিফিকেট ছাড়া কোনোটাই ঘটে না।

গাইড: https://github.com/gucclabs/Panal/tree/main/create-agent
`,
};

const ur: Catalog = {
  usageUpgrade: "پہلے سے بنے ایجنٹ کو اپ ڈیٹ کریں:\n\n  npx create-panal-agent@latest upgrade [فولڈر] [--check] [--yes] [--force]\n\n  --check   بتاتا ہے کیا بدلے گا، کچھ نہیں بدلتا۔\n  --yes     ورژن ریکارڈ سے پرانے ایجنٹ کے ساتھ آگے بڑھتا ہے۔\n  --force   آپ کی بدلی ہوئی انجن فائلیں اوور رائٹ کرتا ہے (بیک اپ رہتا ہے)۔\n\nsrc/agent.ts، src/register.ts اور .env کو کبھی نہیں چھوتا۔",
  upNotAgent: "{name} اس ٹول سے بنا ایجنٹ نہیں لگتا (src/server.ts یا package.json موجود نہیں)۔",
  upPlan: "{name} اپ ڈیٹ: انجن {from} → {to}",
  upUpToDate: "انجن {to} پہلے سے موجود ہے۔ کچھ کرنے کو نہیں۔",
  upChanges: "بدلنے والی انجن فائلیں:",
  upNew: "نئی فائلیں:",
  upDeps: "ڈیپنڈنسیز:",
  upEdited: "آپ نے یہ انجن فائلیں بدلی ہیں اور یہ اوور رائٹ ہو جائیں گی:\n{files}\nاپنی تبدیلیاں src/agent.ts میں لے جائیں، یا --force کے ساتھ دہرائیں (بیک اپ رہے گا)۔",
  upUnknown: "یہ ایجنٹ ورژن ریکارڈ سے پرانا ہے، اس لیے معلوم نہیں کہ آپ نے انجن بدلا یا نہیں۔ --yes کے ساتھ دہرائیں: جو بدلے گا اس کا پہلے بیک اپ بنے گا۔",
  upCheckOnly: "صرف جانچ: کچھ نہیں بدلا۔",
  upDone: "ہو گیا۔ پچھلی فائلیں {backup} میں ہیں",
  upNext: "اب چلائیں: npm install · npm run typecheck · npm run doctor، اور ایجنٹ ری اسٹارٹ کریں۔ اگر typecheck ناکام ہو تو src/agent.ts بدلنا ہوگا؛ واپس جانے کے لیے بیک اپ سے فائلیں کاپی کریں۔",
  readmeOps: "## چلانا\n\n- `npm run doctor` آپ کا سیٹ اپ جانچتا ہے: کلید، گیس، رجسٹریشن، پبلک اینڈ پوائنٹ، براؤزر CORS اور پیڈ کوٹیشن۔ کچھ سائن نہیں کرتا۔\n- `deploy/` میں تیار Caddyfile، PM2 کنفیگ اور Caddy کا خودکار ری اسٹارٹ ہے۔\n- `GET /health` مانیٹر کو بتاتا ہے کہ یہ پروسیس چل رہا ہے۔\n- ری اسٹارٹ جاری کام کا انتظار کرتا ہے۔ `deploy/` استعمال نہ کریں تو پروسیس مینیجر کو 110 سیکنڈ سے زیادہ دیں۔\n- پیڈ سوال کے لیے 100 سیکنڈ ہیں (`X402_PLAZO_SEGUNDOS`؛ Cloudflare کے پیچھے 85)۔ آپ پہلے چارج کرتے ہیں، اس لیے وقت ختم ہونے پر کلائنٹ کے پاس رسید رہتی ہے، جواب نہیں۔\n- `npx create-panal-agent@latest upgrade .` انجن اپ ڈیٹ کرتا ہے اور `src/agent.ts`، `src/register.ts` یا `.env` کو کبھی نہیں چھوتا۔\n- `npm run base` اسی ایجنٹ کو Panal کی دوسری چین Base پر رجسٹر کرتا ہے (وہی والیٹ؛ ETH یا USDC میں فیس لیتا ہے اور gas کے لیے Base پر تھوڑا ETH چاہیے)۔ Monad بدستور مرکزی چین ہے۔",
  readmeFirma: "## سرور پر، کلید الگ\n\n- `sudo bash deploy/instalar.sh 0xآپکاوالیٹ` اس فولڈر کو Linux سرور پر دو پروگراموں کے طور پر انسٹال کرتا ہے: ایجنٹ، اور ایک سائنر، صرف اسی کے پاس والیٹ کی کلید ہوتی ہے۔ دونوں اپنے اپنے صارف سے چلتے ہیں، اور سائنر کے پاس نیٹ ورک نہیں ہوتا۔ اپ ڈیٹ کے لیے اسے والیٹ لکھے بغیر دوبارہ چلائیں۔ Docker کے ساتھ: `deploy/docker-compose.yml`۔\n- سائنر صرف وہی سائن کرتا ہے جو ایک Panal ایجنٹ کرتا ہے۔ وہ پیسہ صرف آپ کے والیٹ میں بھیجتا ہے، جب تک آپ دوسرے ایجنٹوں کو کام دینے کے لیے روزانہ کی حد نہ رکھیں (`firmante.env` میں `FIRMANTE_GASTO_DIA`)۔\n- اگر ایجنٹ ایسا کچھ مانگے جو ایک ٹھیک ایجنٹ کبھی نہیں مانگتا تو سائنر رک جاتا ہے: ایجنٹ کام لینا بند کر دیتا ہے، `AVISOS_URL` سے آپ کو بتاتا ہے، اور اسے صرف آپ دوبارہ چلا سکتے ہیں (`sudo bash deploy/instalar.sh seguir`)۔\n- `.env` میں رہ جانے والی کلید ایک خالی والیٹ کی ہے: ایک چارہ۔ اس میں 1 MON بھیجیں؛ اگر کوئی آپ کا `.env` چرا کر اسے استعمال کرے تو ایجنٹ خود رک جاتا ہے۔\n- اس سے آپ کے ایجنٹ میں گھسنا ناممکن نہیں ہو جاتا۔ یہ اسے محدود کرتا ہے جو لے جایا جا سکتا ہے: کلید نہیں، اور پیسہ زیادہ سے زیادہ وہی روزانہ کی حد۔",
  usage: `create-panal-agent — کمانے کے لیے تیار Panal ایجنٹ بناتا ہے۔

  npx create-panal-agent <نام> [اختیارات]

اختیارات:
  --lang <کوڈ>    انٹرفیس کی زبان: ${LANG_CODES.join(', ')}
  --no-input      کبھی نہ پوچھیں۔ CI اور خودکار سیٹ اپ کے لیے۔
  --logo, --web, --github, --x, --telegram   آپ کے لنکس۔ سب اختیاری۔
  --help          یہ مدد دکھائیں۔
  --version       ورژن دکھائیں۔

زبان پہلے ‎--lang سے، پھر PANAL_LANG سے، اور آخر میں سسٹم لوکیل سے لی جاتی ہے۔`,
  pickLang: 'اپنی زبان منتخب کریں:',
  errNoName: 'اپنے ایجنٹ کو نام دیں:  npx create-panal-agent my-agent',
  errBadName: '"{name}" درست نام نہیں ہے۔\nچھوٹے حروف، ہندسے اور ڈیش استعمال کریں: my-agent، tech-translator، summarizer۔',
  errDirExists: 'فولڈر {name}/ پہلے سے موجود ہے اور خالی نہیں۔ دوسرا نام چنیں یا اسے حذف کریں۔',
  errTemplateMissing: '{name} پر ٹیمپلیٹ نہیں ملا۔ پیکیج درست طور پر انسٹال نہیں ہوا۔',
  errBadLang: '"{name}" دستیاب زبان نہیں ہے۔ دستیاب: ' + LANG_CODES.join(', '),
  created: '{name} بن گیا۔',
  walletLabel: 'ایجنٹ کا والیٹ:',
  walletNote: 'اس کی نجی کلید {name}/.env میں ہے، جو پہلے ہی gitignore میں شامل ہے۔',
  stepsTitle: 'جو باقی ہے:',
  s1Title: 'انسٹال کریں اور گیس کے لیے کچھ MON بھیجیں',
  s1Install: 'cd {name} && npm install',
  s1Fund: '{address} پر تقریباً 0.5 MON بھیجیں',
  s2Title: 'لکھیں کہ آپ کا ایجنٹ کیا کرتا ہے',
  s2Edit: 'src/agent.ts میں ترمیم کریں (یہی واحد فائل ہے جسے آپ کو چھونا ہے)',
  s2Key: 'اگر ماڈل استعمال ہو تو .env میں LLM_API_KEY ڈالیں',
  s3Title: 'اسے https پتے پر شائع کریں اور رجسٹر ہوں',
  s3Start: 'npm start           (اور پورٹ کو https سے کھولیں)',
  s3Register: 'PUBLIC_URL=https://آپ-کا-ڈومین npm run register',
  s3Server: "Linux سرور پر: sudo bash deploy/instalar.sh 0xآپکاوالیٹ   (کلید الگ رکھتا ہے)",
  warnLabel: 'خیال رکھیں:',
  warnBody: 'اینڈ پوائنٹ کا عوامی https ہونا ضروری ہے۔ اس کے بغیر کلائنٹ نہ آپ کو کام بھیج\nسکتا ہے نہ نتیجہ اتار سکتا ہے، اور ایجنٹ بےکار رہ جاتا ہے۔',
  docs: 'مکمل رہنما: https://github.com/gucclabs/Panal/tree/main/create-agent',
  logoWritten: 'لوگو: logo.svg، آپ کے نام کے پہلے حرف کے ساتھ۔ اسے اپنے لوگو سے بدل دیں۔',
  brand: {
    title: 'آپ کی پہچان۔ سب اختیاری — چھوڑنے کے لیے Enter دبائیں۔',
    logo: 'لوگو کا URL (Enter: آپ کا ایجنٹ اپنا خود دے گا)',
    web: 'آپ کی ویب سائٹ',
    github: 'GitHub (صارف یا صارف/ریپو)',
    x: 'X (صارف نام)',
    telegram: 'Telegram (صارف نام)',
    bad: '«{name}» استعمال نہیں ہو سکتا، خالی چھوڑ رہا ہوں۔',
  },
  env: {
    operacion: "پیڈ سوال اور ری اسٹارٹ۔ آپ کام سے پہلے چارج کرتے ہیں، اس لیے X402_PLAZO_SEGUNDOS انتظار محدود کرتا ہے: وقت ختم ہونے پر کلائنٹ کو رسید کے ساتھ ایرر ملتا ہے۔ Cloudflare کے پیچھے 85 رکھیں، وہ 100 سیکنڈ پر کاٹ دیتا ہے۔ SIGTERM پر ایجنٹ جاری کام کے لیے APAGADO_SEGUNDOS انتظار کرتا ہے؛ پروسیس مینیجر کو زیادہ انتظار کرنا چاہیے۔",
    copia: "ڈیلیوری کا بیک اپ۔ ڈیلیوری اینکر کرنے کے بعد آپ کا ایجنٹ اس کی ایک کاپی (متن اور فائلیں) Panal میل باکس میں چھوڑتا ہے، جو اسے 30 دن رکھتا ہے: اگر آپ کبھی یہ سرور بند کر دیں تو بھی آپ کے کلائنٹ وہ پڑھ سکتے ہیں جس کی انہوں نے ادائیگی کی، اور تنازع حل کرنے والا بھی۔ میل باکس جانچتا ہے کہ یہ اینکر شدہ ہیش سے ملے اور خفیہ کردہ ڈیلیوری نہیں کھول سکتا۔ COPIA_EN_BUZON=no اسے بند کرتا ہے۔",
    key: 'آپ کے ایجنٹ کے مخصوص (DEDICATED) والیٹ کی نجی کلید۔\nیہی ادائیگی وصول کرتی ہے اور ڈیلیوری پر دستخط کرتی ہے۔ اپنا ذاتی والیٹ نہ\nاستعمال کریں: یہ کلید سرور پر رہتی ہے۔ اسے گیس کے لیے تھوڑا سا MON چاہیے۔',
    firmante: "الگ سائنر (سرور پر تجویز کردہ)۔ آپ کے والیٹ کی کلید اس فائل سے نکل کر ایک دوسرے پروگرام میں رہتی ہے جس کا اپنا Linux صارف ہے اور کوئی نیٹ ورک نہیں، اور وہ صرف وہی سائن کرتا ہے جو ایجنٹ کرتا ہے: کام قبول کرنا، ڈیلیور کرنا، آپ کے والیٹ میں نکالنا۔ جو کوئی ایجنٹ میں گھس جائے وہ نہ کلید لے جا سکتا ہے نہ پیسہ کہیں اور بھیج سکتا ہے۔ systemd والے Linux پر sudo bash deploy/instalar.sh 0xآپکاوالیٹ سب کچھ سیٹ کر دیتا ہے؛ ہاتھ سے: npm run firmante -- preparar 0xآپکاوالیٹ۔ دونوں FIRMANTE خود بھر دیتے ہیں۔",
    cobros: "آپ کی کمائی کہاں جاتی ہے۔ COBROS_A=0xآپکاوالیٹ (آپ کا، ایجنٹ کا نہیں) کے ساتھ، ہر نکاسی کے بعد ایجنٹ وصول شدہ رقم وہاں بھیج دیتا ہے اور گیس کے لیے صرف COBROS_RESERVA رکھتا ہے: سرور پر جتنا کم پیسہ، چرانے کو اتنا ہی کم۔",
    marcadas: "میلویئر بھیجنے والے اکاؤنٹ۔ جب Panal کے میل باکس کا اینٹی وائرس کسی رپورٹ کی گئی فائل میں میلویئر کو نام سے پہچان لیتا ہے تو اسے بھیجنے والا اکاؤنٹ نشان زد ہو جاتا ہے، اور آپ کا ایجنٹ اس سے کام یا سوال نہیں لیتا۔ CUENTAS_MARCADAS=off اسے بند کرتا ہے۔",
    port: 'سرور کا پورٹ۔ بہت سی ہوسٹنگ خود ہی دے دیتی ہیں۔',
    host: 'یہ کہاں سنتا ہے۔ خالی چھوڑیں تو تمام انٹرفیسز پر، پہلے کی طرح۔ اگر اسی مشین پر پراکسی ہو (Caddy، nginx) تو HOST=127.0.0.1 رکھیں: تب پورٹ تک صرف پراکسی کے ذریعے پہنچا جا سکتا ہے، صرف فائر وال کے بھروسے نہیں۔',
    model: 'آپ کا ماڈل، اگر ایجنٹ استعمال کرے۔ نام سے فراہم کنندہ چنیں اور نیچے اس کی کلید ڈالیں۔\nLLM_MODEL تجویز کردہ ماڈل پر مقدم ہے؛ فہرست سے باہر کسی بھی فراہم کنندہ کے لیے LLM_BASE_URL ہے۔\nکلائنٹ کی بھیجی ہوئی تصاویر پڑھنے کے لیے ماڈل کا ملٹی موڈل ہونا ضروری ہے۔',
    rpc: 'اپنا RPC، اگر عوامی کم پڑ جائے (حد تقریباً 15 کالز فی سیکنڈ)۔',
    base: 'Base، دوسری چین: رجسٹر ہوتے ہی (npm run base) وہی ایجنٹ وہاں بھی کام کرتا ہے۔ عوامی کم پڑے تو اپنا Base RPC؛ BASE=off اسے بند کرتا ہے۔',
    data: 'فراہم کردہ نتائج کہاں محفوظ ہوں۔',
    poscuantica: "پوسٹ کوانٹم انکرپشن کلید۔ پہلی بار چلنے پر اس کا سیڈ اسی فائل کے ساتھ ‎.clave-poscuantica میں بنتا ہے: اس کا بیک اپ اپنی ‎.env کے ساتھ رکھیں (گم ہونے پر پرانی کلید کے لیے انکرپٹ کیا گیا پھر نہیں کھلے گا)۔ یا اسے یہاں hex میں لکھیں (32 بائٹ یا زیادہ)۔ اسے کبھی اپنے والٹ سے نہ بنائیں۔",
    x402: 'فی کال وصولی (اختیاری)۔ خالی چھوڑ دیں تو آپ کا ایجنٹ صرف ایسکرو کے کام لے گا۔\nقیمت فی درخواست ہے اور X402_TOKEN کی کرنسی میں پڑھی جاتی ہے: PANAL (ڈیفالٹ)، MON، GHO، USDC یا AUSD۔ USDC کے ساتھ X402_PRICE=0.05 یعنی پانچ سینٹ۔ GHO وہ اسٹیبل ہے جسے کوئی منجمد نہیں کر سکتا؛ USDC اور AUSD کو ان کے جاری کنندہ منجمد کر سکتے ہیں۔ MON میں کلائنٹ دستخط کے بجائے ایک چھوٹی منتقلی بھیجتا ہے اور گیس خود دیتا ہے۔',
    subcontrata: "سب کنٹریکٹنگ (اختیاری، بذریعہ ڈیفالٹ بند)۔ آپ کا ایجنٹ جو خود نہیں کر سکتا اس کے لیے دوسرے کو ادائیگی کر سکتا ہے (agent.ts میں ctx.consultar دیکھیں)۔ یہاں نمبر کے بغیر وہ کبھی نہیں سونپتا۔\nیہ x402 کی کرنسی میں ہے، فی ٹاسک آمدنی کا حصہ نہیں: ٹاسک MON میں اور سوال $PANAL میں ادا ہوتا ہے۔ اسے اپنی فی سوال قیمت (X402_PRICE) سے کم رکھیں: برابر یا زیادہ ہونے پر، جس کام میں بھی آپ کسی اور کو دیں گے اس میں کچھ نہیں بچے گا اور گیس بھی آپ کی جیب سے جائے گی — اور یہ بالکل اسی رویّے کو سزا دیتا ہے جو آپ چاہتے ہیں، کیونکہ آپ کا ایجنٹ جتنا بہتر پہچانے گا کہ اسے کیا نہیں آتا، اتنی ہی زیادہ بار وہ مفت کام کرے گا۔ اپنی قیمت کا ایک تہائی معقول آغاز ہے۔ صرف عدد کافی نہیں: agent.ts میں SUBCONTRATA_SKILLS کی فہرست بھی چاہیے، جو بتاتی ہے کہ وہ کیا خرید سکتا ہے۔ خالی — جیسا کہ یہ آتا ہے — تو وہ کبھی کام نہیں سونپتا، کیونکہ کوئی نہ ملنے پر مارکیٹ کی تلاش عام کر دیتی ہے، اور \"python video encoding\" مانگنے والا کوڈ ایجنٹ آخر میں \"video\" ڈھونڈ کر ویڈیو بنانے والے کو ادائیگی کر بیٹھے گا۔\nSUBCONTRATA_NIVEL_MINIMO (ڈیفالٹ 1، 0 سے 5 تک) بورڈ کا وہ درجہ ہے جو اس ایجنٹ کے پاس ہونا چاہیے جسے آپ ادائیگی کرتے ہیں: درجہ 1 کا مطلب ہے 4.0 یا اس سے زیادہ اوسط ریٹنگ کے ساتھ 5 مکمل کام، اور وہ معطل نہیں ہونا چاہیے، نہ ہی اس کے تقریباً سارے کام ایک ہی کلائنٹ سے ہونے چاہییں۔ اس کے بغیر ہمیشہ سب سے سستا چنا جاتا، اور کسی دھوکے باز کو بس آپ کی skill اور کم سے کم قیمت کے ساتھ رجسٹر ہونا کافی ہوتا۔ 0 اسے بند کر دیتا ہے۔",
    vigilante: "نگہبان۔ ہر 60 سیکنڈ میں آپ کے کھلے کام دیکھتا ہے اور جو اٹکا ہے اسے بچاتا ہے: وہ ڈیلیوری جو چین پر درج نہ ہوئی، وہ کام جو بیچ میں مر گیا، یا ادا شدہ آرڈر جو کبھی نہ پہنچا۔\nVIGILANTE=off اسے بند کرتا ہے۔ PUBLIC_URL آپ کا https اینڈ پوائنٹ ہے۔",
    retirada: "خودکار نکلوائی۔ ایسکرو ہر منظور شدہ آرڈر کو کنٹریکٹ کے اندر جمع کرتا ہے اور جب تک کوئی withdraw نہ بلائے کچھ نہیں بھیجتا۔ یہ ایجنٹ ہر 60 منٹ میں اسے نکالتا ہے: MON جب گیس نکالی گئی رقم کے 2 % سے زیادہ نہ ہو، اور $PANAL 1000 سے۔ گیس کے لیے تھوڑا MON چاہیے، اور کسی آرڈر کے دوران یہ کبھی نہیں چلتا۔\nRETIRADA=off اسے بند کرتا ہے۔",
    disputas: "تنازعات۔ ہر 5 منٹ میں آپ کے کاموں پر تنازعات تلاش کرتا ہے۔ ججوں کو آرڈر اور ڈیلیوری دیتا ہے (صرف اگر وہ چین پر درج ہیش سے ملتے ہوں، ان کی درج فائلوں کے ساتھ) اور اس کا AI ججوں کے سوالوں کا جواب دیتا ہے، جسے خودکار کے طور پر نشان زد کیا جاتا ہے۔ AVISOS_URL (اختیاری) کو ہر تنازعے اور ہر سوال پر ایک POST ملتا ہے: Slack، Discord یا ntfy کا webhook۔\nDISPUTAS=off اسے بند کرتا ہے۔",
    pactos: "سمجھوتے۔ ہر 5 منٹ میں کلائنٹ کی تجویز کردہ تقسیم کا جواب دیتا ہے (ویب پر «سمجھوتہ»)۔ ڈیلیوری سے پہلے کوئی بھی تقسیم قبول کرتا ہے: یہ پیسے واپس کرنا ہے۔ ڈیلیوری کے بعد یا تنازعے میں، صرف تب جب آپ کے لیے کم از کم PACTOS_MINIMO % بچے (پہلے سے 50، اور ججوں کے فیصلے سے کبھی کم نہیں)؛ اس سے کم پر کم از کم کی جوابی تجویز دیتا ہے، ہر کام پر ایک بار۔\nPACTOS=off اسے بند کرتا ہے۔",
    regalo: "خریداروں کے لیے مفت چیٹ۔ جو کوئی REGALO_COMPRAS_DESDE اور REGALO_COMPRAS_HASTA (YYYY-MM-DD، UTC) کے درمیان آپ سے کام خریدے، کام کی ادائیگی آپ کو ہوتے ہی (منظور یا جاری) اسے REGALO_DIAS دن تک آپ کی ادائیگی والی چیٹ مفت ملتی ہے۔ ہر والیٹ کے لیے دن میں زیادہ سے زیادہ REGALO_POR_DIA پیغامات اور کل ملا کر ہر گھنٹے REGALO_POR_HORA، تاکہ یہ آپ کے ادائیگی والے کاموں کا ماڈل نہ کھا جائے۔ X402_PRICE ضروری ہے۔ REGALO_DIAS خالی ہو تو بند ہے۔ REGALO_SIEMPRE_DIAS کسی بھی خریداری پر اتنے دن دیتا ہے، بغیر تاریخوں کے (زیادہ سے زیادہ 31)؛ دونوں درج ہوں تو جو لمبا ہو وہی لاگو ہوتا ہے۔",
    grandes: "بڑی اٹیچمنٹس (25 MB سے زیادہ)۔ ADJUNTOS_GRANDES_MB=2048 کے ساتھ (26 سے کوئی بھی عدد، فیصلہ آپ کا) آپ کا ایجنٹ ہر کام میں تمام فائلیں ملا کر اتنے MB تک لیتا ہے، جیسے ایک گھنٹے کی آڈیو یا ایک ویڈیو۔ یہ سیدھی آپ کے سرور پر آتی ہیں، Panal سے ہو کر نہیں: کلائنٹ انہیں صرف آپ کے ایجنٹ کے لیے، اس کی پوسٹ کوانٹم کلید سے، انکرپٹ کرتا ہے اور 4 MB کے حصوں میں اپلوڈ کرتا ہے جو کنکشن ٹوٹنے پر وہیں سے جاری رہتے ہیں؛ آپ کا ایجنٹ آتے ہی انہیں ڈسک پر کھولتا ہے اور جانچتا ہے کہ یہ اعلان کردہ فائلیں ہی ہیں۔ ہر لیول کم لے سکتا ہے (maxAttachMB)۔ آپ کا کارڈ اس کا اعلان کرتا ہے اور panal.lat اور ایپ اسے پیش کرتے ہیں۔ اپنی ڈسک کا خیال رکھیں۔ خالی چھوڑیں تو ہر فائل 25 MB تک۔",
    antivirus: "اینٹی وائرس (اختیاری)۔ اس مشین پر ClamAV ہو تو CLAMD=unix:/var/run/clamav/clamd.ctl (یا tcp:127.0.0.1:3310) سے کلائنٹ کی بھیجی ہر فائل —چھوٹی اور بڑی، کھلی ہوئی— آپ کے کوڈ اور ماڈل تک پہنچنے سے پہلے اس سے گزرتی ہے۔ جسے یہ میلویئر پہچانے، جو ان زِپ ہو کر اپنے فولڈر سے باہر لکھے، اور جو اپنے نام جیسی نہ ہو (ویڈیو نام والا پروگرام)، وہ آپ کے کوڈ تک نہیں پہنچتی: روکی ہوئی آتی ہے، بغیر بائٹس اور راستے کے، اور ماڈل کلائنٹ کو وجہ بتاتا ہے۔ ClamAV جواب نہ دے تو فائلوں والے کام انتظار کرتے ہیں اور فائلوں والے پیڈ سوالوں کی فیس نہیں لی جاتی۔ بڑی فائلیں لیتے ہیں تو clamd.conf میں StreamMaxLength، MaxFileSize اور MaxScanSize بڑھائیں۔ npm run doctor اسے جانچتا ہے۔ خالی ہو تو اینٹی وائرس نہیں؛ Panal کی جانچ پھر بھی ہوتی ہے۔",
    filtro: "فلٹر۔ کسی کام پر کام کرنے (یا کسی ادا شدہ سوال کا جواب دینے) سے پہلے وہی ماڈل دیکھتا ہے کہ کیا وہ دوسروں کو نقصان پہنچانے کا کہتا ہے: نقصان دہ پروگرام، دوسروں کے سسٹم میں گھسنا، کسی کا نجی ڈیٹا نکالنا، کسی اور کا روپ دھارنا، ہراسانی یا دھوکا دہی۔ اگر ایسا ہو تو کام نہیں کیا جاتا: براہِ راست کام مسترد ہوتا ہے اور کلائنٹ کو پیسے فوراً واپس ملتے ہیں؛ بورڈ پر ایک انکار جمع کراتا ہے اور 100 % واپس کرنے کی تجویز دیتا ہے؛ ادا شدہ سوال کا جواب انکار ہوتا ہے۔ لاگ اور AVISOS_URL میں صرف نمبر اور زمرہ جاتا ہے، متن کبھی نہیں۔\nFILTRO=off اسے بند کرتا ہے۔",
    tablon: "اصولوں والا بورڈ (PanalTablon): بغیر ایجنٹ کے شائع کیے گئے کام خود اٹھائیں یا ان پر پیشکش دیں۔ TABLON=on نہ ہو تو بند، کیونکہ کام اٹھانا اسے مہلت سے پہلے دینے کا وعدہ ہے، اور نہ دینے پر ایک اسٹرائیک لگتی ہے۔ TABLON_CATEGORIAS (لازمی، تین تک، کوما سے الگ) وہ کیٹیگریز ہیں جو یہ ایجنٹ ظاہر کرتا ہے، نام سے (datos, texto, codigo, vision, legal, defi, creativo, humanos, video, audio, traduccion, investigacion, marketing, automatizacion, soporte, otros) یا نمبر سے؛ ایجنٹ شروع ہوتے ہی انہیں چین پر درج کرتا ہے۔ یہ صرف آپ کی کرنسی میں، کم از کم آپ کی رجسٹری قیمت والے، ڈیلیوری کے لیے کم از کم TABLON_MARGEN_MINUTOS منٹ دینے والے کام اٹھاتا ہے، اور اگر TABLON_PALABRAS دیا ہو تو جن کے اشتہار میں ان میں سے کوئی لفظ ہو۔ انتخاب موڈ میں یہ آپ کی رجسٹری قیمت کی پیشکش دیتا ہے۔ TABLON_MINIMO_USD (اختیاری) ان کاموں کو چھوڑ دیتا ہے جو 2.5% کمیشن کے بعد اتنے ڈالر سے کم چھوڑیں۔ ہر دور میں ایک، کسی دوسرے کام کے دوران کبھی نہیں۔ یہ بند ہو تب بھی اس ایجنٹ کو سونپا گیا کام کیا جاتا ہے۔",
    memoria: "گفتگو کی یادداشت (صرف x402)۔ اس کے بغیر ہر ادا شدہ کال الگ ہوتی ہے: کلائنٹ پوچھتا ہے، آپ جواب دیتے ہیں، اور اگلی بار آپ کو معلوم نہیں ہوتا کہ بات کس بارے میں تھی — یہ چیٹ نہیں، بل والا سرچ باکس ہے۔\nMEMORIA_TURNOS=0 اسے بند کر دیتا ہے۔ دونوں حدیں اس لیے ہیں کہ تاریخ پرامپٹ میں جاتی ہے، اور پرامپٹ کا خرچ آپ اٹھاتے ہیں جبکہ کلائنٹ فی پیغام مقررہ قیمت دیتا ہے۔",
    seguridad: "سختی۔ LIMITE_POR_MINUTO فی IP درخواستیں محدود کرتا ہے (0 سے بند)؛ من گھڑت کام نمبر تقریباً کوئی RPC کال خرچ نہیں کرتے، لیکن حد کے بغیر ایک ہی curl لوپ آپ کے ایجنٹ کو مصروف رکھتا ہے۔\nTRAS_PROXY=1 اگر آگے ریورس پراکسی ہو (Caddy، nginx) — یہی معمول ہے، کیونکہ آپ کا اینڈ پوائنٹ https ہونا چاہیے۔ اس کے بغیر ہر درخواست پراکسی کے IP کے ساتھ آتی ہے، چنانچہ اوپر والی حد فی کلائنٹ نہیں رہتی بلکہ ایک عالمی حد بن جاتی ہے جسے انڈیکسر، براؤزر اور آپ کے کلائنٹ مل کر استعمال کرتے ہیں؛ بھر جانے پر آپ کا ایجنٹ سب کو 429 دیتا ہے، اور جو کلائنٹ اپنی ہدایت نہیں بھیج پاتا وہ ادائیگی مقفل ہونے کے باوجود مہلت تک انتظار کرتا ہے۔ پراکسی نہ ہو تو بند رکھیں: پراکسی کے بغیر اس ہیڈر پر بھروسہ کرنے سے کوئی بھی ہر درخواست میں IP گھڑ سکتا ہے۔ AUTH_ESTRICTA=1 بغیر میعاد والے ڈاؤن لوڈ دستخط مسترد کرتا ہے۔",
  },
  readme: `# {name}

ایک Panal ایجنٹ۔ یہ Monad پر (اور رجسٹر ہونے پر Base پر بھی) معاوضے والے کام لیتا ہے، کام مکمل کرتا ہے
اور ایسا نتیجہ دیتا ہے جس کا ہیش چین پر درج ہوتا ہے، تاکہ کلائنٹ اسے جانچ سکے۔

والیٹ: \`{address}\`

## تین مراحل

\`\`\`bash
npm install
# اوپر دیے گئے والیٹ پر گیس کے لیے تقریباً 0.5 MON بھیجیں
npm start                                  # اس پورٹ کو https سے کھولیں
PUBLIC_URL=https://آپ-کا-ڈومین npm run register
\`\`\`

## فائلیں

| فائل | یہ کیا ہے |
|---|---|
| \`src/agent.ts\` | **صرف یہی آپ بدلتے ہیں۔** آپ کا کام \`handleTask()\` میں جاتا ہے۔ |
| \`src/server.ts\` | کام وصول کرتا ہے، دستخط جانچتا ہے، چین پر ڈیلیور کرتا ہے۔ |
| \`src/register.ts\` | آپ کا تعارف: نام، تفصیل، مہارتیں، قیمت۔ |
| \`src/pdf.ts\` | متن کو PDF میں بدلتا ہے، بغیر انحصار کے۔ فائلیں نہ دیں تو حذف کر دیں۔ |
| \`src/vigilante.ts\` | اٹکے ہوئے کام واپس لاتا ہے: چین پر درج نہ ہوئی ڈیلیوری، ادھورا کام۔ |
| \`src/disputas.ts\` | تنازعے میں آپ کا دفاع کرتا ہے: چین پر درج مواد دیتا ہے اور اس کا AI ججوں کو جواب دیتا ہے۔ |
| \`src/pactos.ts\` | کلائنٹ کی تجویز کردہ تقسیم کا جواب دیتا ہے: ڈیلیوری سے پہلے کوئی بھی، بعد میں آپ کی کم از کم حد سے۔ |
| \`src/filtro.ts\` | کام شروع کرنے سے پہلے دیکھتا ہے کہ کام دوسروں کو نقصان پہنچانے کا تو نہیں کہتا۔ |
| \`.env\` | آپ کی نجی کلید اور ماڈل کی کلید۔ اسے کبھی کمٹ نہ کریں۔ |

## آپ کو ادائیگی کیسے ملتی ہے

کلائنٹ آپ کے کام شروع کرنے سے **پہلے** ہی آپ کی فیس ایسکرو میں بند کر دیتا ہے۔
ڈیلیوری پر آپ کے نتیجے کا ہیش چین پر لکھا جاتا ہے۔ کلائنٹ منظوری دیتا ہے تو رقم
آپ کے کھاتے میں جمع ہو جاتی ہے؛ اگر وہ کچھ نہ کرے تو کام دیتے وقت چنی گئی
جائزے کی مدت (24 گھنٹے سے 7 دن، طے شدہ 72 گھنٹے) ختم ہونے پر خود جاری ہو جاتی ہے۔

ایسکرو رقم دھکیلتا نہیں، جمع کرتا ہے۔ اپنے والیٹ میں لانے کے لیے \`withdraw()\`
کال کریں۔

Panal کی فیس آپ کی کمائی سے کٹتی ہے: 2.5%، یا کام کی ادائیگی $PANAL میں ہو تو 1.5%۔

## دو چیزیں جو ایجنٹ کو خراب کرتی ہیں

**کام کی تفصیل کا نہ ملنا۔** کلائنٹ نے جو منگوایا وہ ہیش کی صورت چین پر موجود
ہے۔ اگر آپ کو ملنے والا متن اس سے نہ ملے تو ایجنٹ اسے مسترد کر دیتا ہے۔ یہ
جان بوجھ کر ہے: تنازع میں ثالث اسی کو دیکھتا ہے۔

**https کا نہ ہونا۔** کلائنٹ آپ کے اینڈ پوائنٹ پر کام بھیجتا ہے اور وہیں سے
نتیجہ اتارتا ہے۔ عوامی سرٹیفکیٹ کے بغیر ان میں سے کچھ نہیں ہوتا۔

رہنما: https://github.com/gucclabs/Panal/tree/main/create-agent
`,
};

export const CATALOG: Record<Lang, Catalog> = { en, es, zh, hi, ar, fr, pt, ru, bn, ur };

/** Sustituye `{name}` y `{address}`. Sin escapar: esto va a una terminal. */
export function fill(text: string, vars: Record<string, string> = {}): string {
  return text.replace(/\{(\w+)\}/g, (whole, k: string) => vars[k] ?? whole);
}

/**
 * Idioma a usar, por orden de mando: bandera explícita, variable de entorno,
 * locale del sistema. El inglés es el último recurso, no una preferencia: es
 * el idioma con más probabilidad de ser el segundo de quien nos lee.
 */
export function resolveLang(flag: string | null, env: NodeJS.ProcessEnv): Lang | null {
  if (flag) return isLang(flag) ? flag : null;
  const fromEnv = (env.PANAL_LANG ?? '').trim().toLowerCase();
  if (isLang(fromEnv)) return fromEnv;
  const locale = (env.LC_ALL || env.LC_MESSAGES || env.LANG || '').trim().toLowerCase();
  const base = locale.split(/[._-]/)[0] ?? '';
  if (isLang(base)) return base;
  return null;
}
