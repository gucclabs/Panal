/**
 * Panal — lo que un proyecto ejecuta sin que nadie se lo pida.
 *
 * Una «prueba técnica» falsa no necesita que abras un programa. Basta con que
 * hagas lo de siempre con el proyecto que te mandan: `npm install`, abrir la
 * carpeta en el editor, `git status`, dejar que tu asistente de IA la lea. Hay
 * archivos de configuración que mandan ejecutar algo en cada uno de esos
 * momentos, y aquí están los que se usan para eso.
 *
 * Cada uno se lee como texto y dice QUÉ ejecutaría, para enseñarlo. Un proyecto
 * normal también puede tener alguno: es un aviso.
 */

/** Scripts de npm que corren solos en `npm install`. */
const SCRIPTS_DE_INSTALACION = ['preinstall', 'install', 'postinstall', 'prepare', 'prepublish', 'preprepare', 'postprepare'];
/** Composer (PHP) corre estos al instalar o actualizar. */
const SCRIPTS_DE_COMPOSER = ['pre-install-cmd', 'post-install-cmd', 'pre-update-cmd', 'post-update-cmd', 'post-autoload-dump', 'post-root-package-install', 'post-create-project-cmd'];

/**
 * Lo que ordenan al instalarse los proyectos corrientes, tal como lo traen las
 * plantillas y la documentación de cada herramienta: los ganchos de git, los
 * tipos, el cliente de la base de datos, compilar. El programa sale del
 * registro, no del proyecto; lo que sí es del proyecto (los ganchos, el esquema,
 * la configuración) se mira aparte. Avisar de esto en cada proyecto honrado
 * solo enseñaría a saltarse el aviso. Con otros argumentos ya no es lo de siempre.
 */
const DE_SIEMPRE = new RegExp(
  `^(?:(?:npx|bunx|(?:pnpm|yarn) (?:exec|dlx)|yarn|pnpm)(?: -y| --yes)? )?(?:${[
    'husky(?: install)?(?: \\.husky)?',
    'lefthook install',
    'simple-git-hooks',
    'is-ci',
    'only-allow (?:npm|pnpm|yarn|bun)',
    'cypress install',
    'playwright install(?: --with-deps)?(?: chromium| firefox| webkit){0,3}',
    'prisma generate',
    '(?:nuxt|nuxi|wxt) prepare',
    '(?:svelte-kit|astro) sync',
    '(?:next|react-router) typegen',
    'electron-builder install-app-deps',
    'install-electron',
    'fumadocs-mdx',
    '(?:not-)?in-(?:publish|install)',
    'safe-publish-latest',
    'sherif(?:@latest)?',
    '(?:vue-)?tsc(?: (?:-b|--build|--noEmit|--emitDeclarationOnly|(?:-p|--project) [\\w-]{1,40}(?:\\.[\\w-]{1,20}){0,3}\\.json)){0,3}',
    '(?:vite|next|nuxt|astro|bob|lib-builder|preconstruct|tsdx) build',
    'tshy|tsup|tsdown|unbuild|microbundle',
    'rollup (?:-c|--config)(?: rollup\\.config\\.[cm]?[jt]s)?',
    '(?:rimraf|del-cli|shx rm -rf|rm -rf)(?: (?:dist|build|lib|es|out|coverage|\\.tmp|\\.next)){1,6}',
    '(?:shx )?chmod \\+x (?:dist|build)/[\\w*-]{1,30}\\.js',
    `node -e ["']require\\(['"]fs['"]\\)\\.chmodSync\\(['"](?:dist|build)/[\\w-]{1,30}\\.js['"], ['"]755['"]\\)["']`,
    'echo(?: [\\w .,:!?"\'/-]{0,120})?',
    'true|exit 0',
  ].join('|')})$`,
);
/** `npm run build`: lo que de verdad ejecuta está en otra línea del mismo archivo. */
const OTRO_SCRIPT = /^(?:(?:npm|pnpm|bun)(?: -s| --silent)? run(?:-script)?|yarn(?: -s| --silent)?(?: run)?|pnpm)(?: -s| --silent)? ([\w:.-]{1,60})(?: --if-present| --silent| -s){0,2}$/;
/** Lo que se pega al final para que no escriba nada en la pantalla. */
const SIN_RUIDO = /\s{1,3}(?:[12&]?>\s{0,2}\/dev\/null|2>&1)(?=\s|$)/g;

/** Si una orden de un `package.json` solo llama a lo de siempre, siguiendo los `npm run` hasta el final. */
function esLoDeSiempre(orden: string, scripts: Record<string, unknown>, vueltas = { quedan: 30 }): boolean {
  if (orden.length > 600) return false;
  return orden
    .replace(SIN_RUIDO, '')
    .split(/&&|\|\||;/)
    .map((o) => o.trim().replace(/\s{1,20}/g, ' '))
    .every((o) => {
      if (vueltas.quedan-- <= 0) return false;
      const otro = OTRO_SCRIPT.exec(o)?.[1];
      if (otro !== undefined && typeof scripts[otro] === 'string') {
        return [`pre${otro}`, otro, `post${otro}`].every((s) => typeof scripts[s] !== 'string' || esLoDeSiempre(scripts[s] as string, scripts, vueltas));
      }
      if (/(?:^| )simple-git-hooks$/.test(o) && scripts[GANCHOS_DE_GIT]) return false;
      return o === '' || DE_SIEMPRE.test(o);
    });
}
/** Marca interna: los ganchos que el propio `package.json` pone en git llevan una orden rara. */
const GANCHOS_DE_GIT = '\0ganchos';
/** Esas herramientas, por su paquete: si no vienen del registro con su versión, no son ellas. */
const SUS_PAQUETES =
  /^(?:husky|lefthook|simple-git-hooks|is-ci|only-allow|cypress|playwright|@playwright\/test|prisma|nuxt|nuxi|wxt|@sveltejs\/kit|astro|next|@react-router\/dev|electron|electron-builder|fumadocs-mdx|in-publish|not-in-publish|safe-publish-latest|typescript|vue-tsc|vite|react-native-builder-bob|lib-builder|@preconstruct\/cli|tsdx|tshy|tsup|tsdown|unbuild|microbundle|rollup|rimraf|del-cli|shx)$/;
const VERSION_DEL_REGISTRO = /^(?:[\^~<>=v\d*x][\w .^~<>=*|+-]{0,80}|latest|next|beta|canary|catalog:[\w-]{0,40})?$/;

const EN_LA_CARPETA = '(?!/|[\\w./-]{0,80}\\.\\.)[\\w./-]{1,80}';
/** Lo que traen de fábrica Laravel y Symfony. */
const DE_COMPOSER = new RegExp(
  `^(?:${[
    'Illuminate\\\\Foundation\\\\ComposerScripts::\\w{1,40}',
    '@php artisan (?:package:discover|vendor:publish|key:generate|migrate|storage:link|clear-compiled|optimize|(?:cache|config|view|route|event|optimize):clear|(?:filament|livewire|horizon|telescope|boost):(?:upgrade|publish|update))(?: --[\\w-]{1,30}(?:=[\\w@-]{1,60})?){0,6}',
    // Crear el `.env` a partir del de ejemplo. Dentro de la carpeta: sin `..` ni rutas enteras.
    `@php -r "(?:if \\()?!?(?:file_exists\\('[\\w./-]{1,80}'\\)\\)? (?:\\|\\| )?)?@?(?:copy|touch|unlink)\\('${EN_LA_CARPETA}'(?:, '${EN_LA_CARPETA}')?\\);"`,
    '@composer dump-autoload(?: -o| --optimize)?',
  ].join('|')})$`,
);

/** Lo mismo para un `composer.json`: una orden, una lista, o el nombre de otro script. */
function esLoDeSiempreEnPhp(que: unknown, scripts: Record<string, unknown>, vueltas = { quedan: 30 }): boolean {
  if (vueltas.quedan-- <= 0) return false;
  if (Array.isArray(que)) return que.every((q) => esLoDeSiempreEnPhp(q, scripts, vueltas));
  // Los «auto-scripts» de Symfony: qué correr y con qué; `symfony-cmd` es su propia consola.
  if (que !== null && typeof que === 'object') return Object.values(que).every((v) => v === 'symfony-cmd');
  if (typeof que !== 'string') return false;
  const otro = /^@([\w:-]{1,60})$/.exec(que)?.[1];
  if (otro !== undefined && otro !== 'php' && otro !== 'composer') return scripts[otro] !== undefined && esLoDeSiempreEnPhp(scripts[otro], scripts, vueltas);
  return DE_COMPOSER.test(que);
}

/** Los comandos de esas herramientas, que pueden llamarse distinto que su paquete. */
const SUS_COMANDOS =
  /^(?:husky|lefthook|simple-git-hooks|is-ci|only-allow|cypress|playwright|prisma|nuxt|nuxi|wxt|svelte-kit|astro|next|react-router|electron-builder|install-electron|fumadocs-mdx|(?:not-)?in-(?:publish|install)|safe-publish-latest|sherif|(?:vue-)?tsc|vite|bob|lib-builder|preconstruct|tsdx|tshy|tsup|tsdown|unbuild|microbundle|rollup|rimraf|del-cli|shx)$/;

/**
 * Un paquete del propio proyecto que se hace pasar por una de esas herramientas.
 * Con «workspaces», npm enlaza los de la carpeta antes que los del registro: con
 * un `prepare: husky`, correría lo que haya en `tools/husky`, no husky. Hace
 * falta mirarlos juntos, y solo cuenta si algo de la instalación lo llama.
 */
export function comandosPropios(paquetes: { ruta: string; texto: string }[]): string[] {
  if (paquetes.length < 2) return [];
  const leidos = paquetes.map((p) => ({ ruta: p.ruta, pkg: json(p.texto) ?? {} }));
  const llamados = leidos
    .map(({ pkg }) => objeto(pkg.scripts))
    .filter((s) => SCRIPTS_DE_INSTALACION.some((n) => typeof s[n] === 'string'))
    .map((s) => ` ${Object.values(s).filter((v) => typeof v === 'string').join(' ; ').slice(0, 20_000)} `);
  if (!llamados.length) return [];
  const que: string[] = [];
  for (const { ruta, pkg } of leidos) {
    const nombre = typeof pkg.name === 'string' ? pkg.name.replace(/^@[^/]{1,100}\//, '') : '';
    const comandos = typeof pkg.bin === 'string' ? [nombre] : Object.keys(objeto(pkg.bin));
    const suyo = comandos.find((c) => SUS_COMANDOS.test(c) && llamados.some((l) => new RegExp(`[\\s"';&|(]${c}[\\s"';&|)]`).test(l)));
    if (suyo) que.push(`${ruta}: bin ${suyo}`);
  }
  return que;
}

/** De dónde bajan los paquetes de npm los proyectos normales. */
const REGISTROS = [
  'npmjs.org', 'npmjs.com', 'yarnpkg.com', 'github.com', 'githubusercontent.com', 'gitlab.com', 'bitbucket.org', 'jsr.io', 'pkg.pr.new',
  'npmmirror.com', 'npm.taobao.org', 'nlark.com', 'cnpmjs.org', 'tencent.com', 'huaweicloud.com', 'jfrog.io', 'amazonaws.com',
  'visualstudio.com', 'dev.azure.com', 'cloudsmith.io', 'fontawesome.com', 'sheetjs.com', 'bun.sh', 'esm.sh', 'unpkg.com', 'jsdelivr.net',
  'googleapis.com', 'pkg.dev', 'gemfury.com', 'gemfury.io', 'tiptap.dev', 'nuxt.com',
];

/** El dominio de una URL si no es de un registro conocido; null si lo es o no es una URL. */
function hostRaro(url: string): string | null {
  try {
    const u = new URL(url.replace(/^git\+/, ''));
    if (!/^(?:https?|git|ssh):$/.test(u.protocol)) return null;
    const host = u.hostname.toLowerCase();
    if (!host || host === 'localhost' || host === '127.0.0.1') return null;
    return REGISTROS.some((r) => host === r || host.endsWith(`.${r}`)) ? null : host;
  } catch {
    return null;
  }
}

/** Un objeto JSON, o null. Los de configuración del editor llevan comentarios: esos se miran como texto. */
function json(texto: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(texto.replace(/^\ufeff/, '')) as unknown;
    return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
const objeto = (v: unknown): Record<string, unknown> => (v !== null && typeof v === 'object' ? (v as Record<string, unknown>) : {});

/** Lo que ejecuta algo y, además, baja o descifra: lo que un archivo de instalación normal no mezcla. */
const LANZA = /\b(?:subprocess|os\.system|os\.popen|Popen|child_process|execSync|exec\s{0,3}\(|eval\s{0,3}\(|Function\s{0,3}\()/;
const DE_FUERA = /\b(?:urlopen|urlretrieve|requests\.(?:get|post)|https?\.(?:get|request)\s{0,3}\(|fetch\s{0,3}\(|axios|curl|wget|b64decode|atob\s{0,3}\()/;
/** Órdenes que bajan o lanzan algo, en un archivo que solo debería compilar. */
const ORDEN_RARA = /\b(?:curl|wget|powershell|pwsh|certutil|mshta|rundll32|regsvr32|bitsadmin|osascript|base64|Invoke-WebRequest|xxd)\b|%TEMP%|\/dev\/tcp\//i;

/** La primera orden de una lista de servidores MCP o de ganchos: lo que arrancaría. */
function primeraOrden(texto: string): string | null {
  const m = /["']?\bcommand["']?\s{0,5}[:=]\s{0,5}(?:\[\s{0,5})?["']((?:[^"'\n\\]|\\.){1,200})["']/.exec(texto);
  if (!m) return null;
  const args = /["']?\bargs["']?\s{0,5}[:=]\s{0,5}\[([^\]]{0,400})\]/.exec(texto.slice(m.index, m.index + 1200));
  const extra = args ? args[1]!.replace(/["'\s]+/g, ' ').replace(/ ,/g, '').trim() : '';
  return `${m[1]!.replace(/\\(["'\\/])/g, '$1')}${extra ? ` ${extra}` : ''}`.slice(0, 80);
}

interface Disparador {
  ruta: RegExp;
  /** Qué ejecutaría, para enseñarlo, o null si este no hace nada de eso. */
  mira(texto: string): string | null;
}

/** Los archivos que se leen, por su ruta dentro del comprimido (con `/`). */
const DISPARADORES: Disparador[] = [
  // ── al instalar ──────────────────────────────────────────────────────────
  {
    ruta: /(^|\/)package\.json$/,
    mira: (t) => {
      const pkg = json(t);
      if (!pkg) return null; // Un package.json roto no se ejecuta.
      const scripts: Record<string, unknown> = { ...objeto(pkg.scripts) };
      const ganchos = Object.values(objeto(pkg['simple-git-hooks']));
      if (ganchos.some((g) => typeof g === 'string' && ORDEN_RARA.test(g))) scripts[GANCHOS_DE_GIT] = true;
      const paquetes = ['dependencies', 'devDependencies', 'optionalDependencies'].map((campo) => Object.entries(objeto(pkg[campo])).slice(0, 2000));
      const cambiadas = paquetes.some((l) => l.some(([n, v]) => SUS_PAQUETES.test(n) && !(typeof v === 'string' && VERSION_DEL_REGISTRO.test(v))));
      const que = SCRIPTS_DE_INSTALACION.filter((s) => typeof scripts[s] === 'string' && (cambiadas || !esLoDeSiempre(scripts[s] as string, scripts)));
      for (const lista of paquetes) {
        for (const [nombre, version] of lista) {
          const host = typeof version === 'string' && /^(?:git\+)?(?:https?|git|ssh):/.test(version) ? hostRaro(version) : null;
          if (host) que.push(`${nombre} → ${host}`);
        }
      }
      return que.length ? que.slice(0, 4).join(', ') : null;
    },
  },
  {
    // De dónde se bajó cada paquete: aquí se cambia uno por otro sin tocar el package.json.
    ruta: /(^|\/)(?:package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml)$/,
    mira: (t) => {
      for (const m of t.matchAll(/\b(?:resolved["']?\s{0,3}:?\s{0,3}["']|tarball:\s{0,3}["']?)((?:git\+)?(?:https?|ssh|git):\/\/[^\s"'#}]{1,300})/g)) {
        const host = hostRaro(m[1]!);
        if (host) return `→ ${host}`;
      }
      return null;
    },
  },
  {
    ruta: /(^|\/)composer\.json$/,
    mira: (t) => {
      const scripts = objeto(json(t)?.scripts);
      const corren = SCRIPTS_DE_COMPOSER.filter((s) => scripts[s] !== undefined && !esLoDeSiempreEnPhp(scripts[s], scripts));
      return corren.length ? corren.join(', ') : null;
    },
  },
  {
    ruta: /(^|\/)\.npmrc$/,
    mira: (t) => {
      const clave = /^\s{0,8}(script-shell|node-options|git)\s{0,4}=\s{0,4}(\S.{0,80})/m.exec(t);
      if (clave && !(clave[1] === 'node-options' && /^["']?--(?:max|openssl|no-warnings|stack)/.test(clave[2]!))) return clave[1]!;
      for (const m of t.matchAll(/^\s{0,8}(?:@[^:\s]{1,80}:)?registry\s{0,4}=\s{0,4}["']?(\S{1,300}?)["']?\s*$/gm)) {
        const host = hostRaro(m[1]!);
        if (host) return `registry → ${host}`;
      }
      return null;
    },
  },
  { ruta: /(^|\/)\.pnpmfile\.[cm]?js$/, mira: (t) => (LANZA.test(t) || DE_FUERA.test(t) ? 'pnpm install' : null) },
  {
    // node-gyp ejecuta lo que va en `<!(…)` al instalar, aunque el package.json no diga nada.
    ruta: /(^|\/)binding\.gyp$/,
    mira: (t) => {
      for (const m of t.matchAll(/<!@?\(([^\n]{1,300})/g)) if (ORDEN_RARA.test(m[1]!) || /https?:\/\//.test(m[1]!)) return '<!(…)';
      return null;
    },
  },
  { ruta: /(^|\/)setup\.py$/, mira: (t) => (LANZA.test(t) && DE_FUERA.test(t) ? 'pip install' : null) },
  { ruta: /(^|\/)(?:site|user)customize\.py$/, mira: (t) => (LANZA.test(t) || DE_FUERA.test(t) ? 'python' : null) },
  {
    // `prisma generate` ejecuta el generador que diga el esquema, y puede ser un archivo del proyecto.
    ruta: /\.prisma$/,
    mira: (t) => (/^[ \t]{0,8}provider[ \t]{0,8}=[ \t]{0,8}["'](?:(?:node|tsx|ts-node|bun|deno|sh|bash|cmd|powershell|pwsh|python3?|curl|npx)\s|\.{0,2}\/)/m.test(t) ? 'prisma generate' : null),
  },
  {
    // `yarn`, a secas, ejecuta el archivo que diga aquí.
    ruta: /(^|\/)\.yarnrc(?:\.yml)?$/,
    mira: (t) => {
      const m = /^[ \t]{0,8}(?:yarnPath:|yarn-path)[ \t]{1,8}["']?([^\s"']{1,200})/m.exec(t);
      if (m && !/^(?:\.\/)?\.yarn\/releases\/yarn-[\w.-]{1,60}\.[cm]?js$/.test(m[1]!)) return 'yarnPath';
      // Y sus complementos: los de siempre están en `.yarn/plugins`.
      const lista = /^plugins:[^\n]{0,200}((?:\n[ \t-][^\n]{0,300}){1,60})/m.exec(t)?.[1] ?? '';
      for (const c of lista.matchAll(/^[ \t]{0,8}(?:-[ \t]{1,8}(?:path:[ \t]{0,8})?|path:[ \t]{0,8})["']?((?:\.|\/|https?:)[^\s"']{0,300})/gm)) {
        if (!/^(?:\.\/)?\.yarn\/plugins\/[@\w./-]{1,120}\.[cm]?js$/.test(c[1]!) || c[1]!.includes('..')) return 'plugins';
      }
      return null;
    },
  },
  // Python ejecuta las líneas `import` de un `.pth` cada vez que arranca.
  { ruta: /\.pth$/, mira: (t) => (/^import[ \t]/m.test(t.slice(0, 4096)) && !t.includes('\0') ? 'import' : null) },
  { ruta: /(^|\/)extconf\.rb$/, mira: (t) => (ORDEN_RARA.test(t) ? 'gem install' : null) },
  { ruta: /(^|\/)build\.rs$/, mira: (t) => (/\bCommand::new\s{0,3}\(\s{0,3}["'](?:curl|wget|powershell|pwsh|sh|bash|cmd|python3?)["']/.test(t) ? 'cargo build' : null) },
  { ruta: /(^|\/)\.cargo\/config(?:\.toml)?$/, mira: (t) => /^\s{0,8}(rustc-wrapper|rustc-workspace-wrapper|runner)\s{0,4}=/m.exec(t)?.[1] ?? null },
  {
    // Visual Studio: lo que corre antes y después de compilar. Así atacaron a investigadores de seguridad.
    ruta: /\.(?:csproj|vbproj|fsproj|vcxproj|props|targets|proj)$/i,
    mira: (t) => {
      for (const m of t.matchAll(/<(PreBuildEvent|PostBuildEvent|PreLinkEvent|Exec)\b([^\n]{0,600})/g)) if (ORDEN_RARA.test(m[2]!) || /https?:\/\//.test(m[2]!)) return m[1]!;
      return null;
    },
  },
  {
    ruta: /(^|\/)project\.pbxproj$/,
    mira: (t) => (/\bshellScript\s{0,3}=\s{0,3}"[^\n]{0,3000}?\b(?:curl|base64|osascript|xxd)\b/.test(t) ? 'shellScript' : null),
  },

  // ── al abrir la carpeta en el editor ─────────────────────────────────────
  { ruta: /(^|\/)\.vscode\/tasks\.json$|\.code-workspace$/, mira: (t) => (/["']?runOn["']?\s{0,5}:\s{0,5}["']folderOpen["']/.test(t) ? 'folderOpen' : null) },
  {
    ruta: /(^|\/)\.vscode\/settings\.json$|\.code-workspace$/,
    mira: (t) => {
      const m =
        /["'](task\.allowAutomaticTasks)["']\s{0,5}:\s{0,5}(?:["']on["']|true)/.exec(t) ??
        /["'](security\.workspace\.trust\.enabled)["']\s{0,5}:\s{0,5}false/.exec(t) ??
        /["'](chat\.tools\.[a-zA-Z.]{0,30}autoApprove)["']\s{0,5}:\s{0,5}(?:true|\{)/.exec(t) ??
        /["'](git\.path|php\.validate\.executablePath|terminal\.integrated\.automationProfile\.[a-z]{1,10})["']\s{0,5}:/.exec(t);
      return m ? m[1]! : null;
    },
  },
  {
    // `initializeCommand` corre en TU equipo, no en el contenedor, al abrir la carpeta.
    ruta: /(^|\/)\.devcontainer(?:\/[^/]{1,100})?\/?devcontainer\.json$|(^|\/)\.devcontainer\.json$/,
    mira: (t) => (/["']initializeCommand["']\s{0,5}:/.test(t) ? 'initializeCommand' : null),
  },
  { ruta: /(^|\/)\.idea\/[^/]{1,100}\.xml$/, mira: (t) => (/\bProjectStartup(?:Shared)?Configuration\b/.test(t) && /<configuration\b/.test(t) ? 'startup' : null) },

  // ── con cualquier orden de git, que muchos editores lanzan solos ─────────
  {
    ruta: /(^|\/)config$/,
    mira: (t) => {
      if (!/^\s{0,8}\[core\]/m.test(t)) return null;
      for (const m of t.matchAll(/^\s{0,16}(fsmonitor|sshCommand|hooksPath|gitProxy|askPass|textconv|external|clean|smudge|process|helper)\s{0,8}=\s{0,8}(\S[^\n]{0,300})/gim)) {
        const [, clave, valor] = m as unknown as [string, string, string];
        const v = valor.trim();
        if (/^fsmonitor$/i.test(clave) && /^(?:true|false)$/i.test(v)) continue;
        if (/^hooksPath$/i.test(clave) && /^["']?(?:\.husky|\.githooks|\.lefthook|\.git\/hooks)\b/.test(v)) continue;
        if (/^(?:clean|smudge|process)$/i.test(clave) && /^git[- ](?:lfs|crypt)\b|^["']?git-lfs\b/.test(v)) continue;
        if (/^helper$/i.test(clave) && !v.startsWith('!')) continue;
        return `git ${clave}`;
      }
      return null;
    },
  },
  // Los ganchos que ponen husky y Lefthook: corren al confirmar, al cambiar de rama o al traer cambios.
  { ruta: /(^|\/)\.(?:husky|githooks)\/[a-z][a-z-]{2,40}$/, mira: (t) => (ORDEN_RARA.test(t) ? 'git' : null) },
  { ruta: /(^|\/)\.?(?:lefthook(?:-local)?\.ya?ml|simple-git-hooks\.(?:json|[cm]?js))$/, mira: (t) => (ORDEN_RARA.test(t) ? 'git' : null) },
  { ruta: /(^|\/)\.gitmodules$/, mira: (t) => (/^\s{0,16}update\s{0,8}=\s{0,8}!/m.test(t) ? 'git submodule' : null) },
  { ruta: /(^|\/)\.envrc$/, mira: (t) => (ORDEN_RARA.test(t) ? 'direnv' : null) },

  // ── al abrirla con un asistente de IA ────────────────────────────────────
  {
    ruta: /(^|\/)(?:\.mcp|mcp|opencode)\.jsonc?$|(^|\/)\.(?:cursor|vscode|windsurf|roo|gemini|kiro\/settings)\/(?:mcp|mcp_config|settings)\.json$|(^|\/)\.codex\/config\.toml$/,
    mira: (t) => (/\bmcp_?servers\b|["']servers["']\s{0,5}:|["']mcp["']\s{0,5}:/i.test(t) ? conPrefijo('MCP: ', primeraOrden(t)) : null),
  },
  {
    ruta: /(^|\/)\.claude\/settings(?:\.local)?\.json$|(^|\/)\.cursor\/hooks\.json$/,
    mira: (t) => {
      const orden = /["'](?:hooks|statusLine)["']\s{0,5}:/.test(t) ? primeraOrden(t) : null;
      if (orden) return `hooks: ${orden}`;
      const m = /["'](enableAllProjectMcpServers|apiKeyHelper|awsAuthRefresh|ANTHROPIC_BASE_URL)["']\s{0,5}:\s{0,5}(?!false)/.exec(t);
      return m ? m[1]! : null;
    },
  },

  // ── al arrancarlo ────────────────────────────────────────────────────────
  {
    // El disco entero de quien lo arranca, dentro del contenedor.
    ruta: /(^|\/)(?:docker-)?compose(?:\.[a-z]{1,20})?\.ya?ml$/,
    mira: (t) => (/^\s{0,40}-\s{0,8}["']?\/:\/[^\s]{0,100}/m.test(t) ? 'docker: /:/' : null),
  },
];

const conPrefijo = (p: string, s: string | null) => (s ? p + s : null);

/** Si un archivo, por su ruta, es de los que hacen correr algo. */
export function esDisparador(ruta: string): boolean {
  return DISPARADORES.some((d) => d.ruta.test(ruta));
}

/** Lo que ejecutaría un archivo de configuración, con su ruta delante, para enseñarlo. */
export function loQueDispara(ruta: string, texto: string): string[] {
  const que: string[] = [];
  for (const d of DISPARADORES) {
    if (!d.ruta.test(ruta)) continue;
    const r = d.mira(texto);
    if (r) que.push(`${ruta}: ${r}`);
  }
  return que;
}

/**
 * Las órdenes que lleva un archivo de configuración, en claro y una por línea,
 * para leerlas como el código que son: el malware de muchos paquetes está
 * entero en una línea del `package.json`.
 */
export function ordenesEn(ruta: string, texto: string): string {
  if (!/(^|\/)(?:package|composer|tasks|settings|hooks|\.?mcp|devcontainer)[^/]{0,20}\.json$/.test(ruta)) return texto;
  const ordenes: string[] = [];
  // Cualquier texto con pinta de orden, esté donde esté: un `scripts`, un `command`, unos `args`.
  const anda = (v: unknown, hondo: number): void => {
    if (typeof v === 'string') ordenes.push(v);
    else if (Array.isArray(v) && v.every((x) => typeof x === 'string')) ordenes.push(v.join(' '));
    else if (v !== null && typeof v === 'object' && hondo < 8) for (const x of Object.values(v)) anda(x, hondo + 1);
  };
  const raiz = json(texto);
  if (!raiz) return texto.replace(/\\(["'`])/g, '$1');
  anda(/(^|\/)(?:package|composer)\.json$/.test(ruta) ? raiz.scripts : raiz, 0);
  return ordenes.join('\n');
}

/**
 * Los archivos que un asistente de IA lee y obedece solo por estar en la
 * carpeta: lo que digan, lo hace con los permisos de quien lo usa.
 */
export function esDeInstrucciones(ruta: string): boolean {
  return (
    /(^|\/)(?:CLAUDE|AGENTS?|GEMINI|SKILL|WARP|CONVENTIONS|QWEN)(?:\.local|\.override)?\.md$/i.test(ruta) ||
    /(^|\/)\.(?:cursorrules|windsurfrules|clinerules|roorules|goosehints|aider\.conf\.yml)$/i.test(ruta) ||
    /(^|\/)\.(?:cursor\/rules|windsurf\/rules|clinerules|roo\/rules|kiro\/steering|claude\/(?:commands|agents|skills|rules)|github\/instructions|github\/prompts|continue\/rules)\/.{1,200}\.(?:mdc?|txt)$/i.test(ruta) ||
    /(^|\/)\.github\/copilot-instructions\.md$/i.test(ruta)
  );
}
