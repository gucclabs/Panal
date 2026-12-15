[English](SECURITY.md) · **Español**

# Panal — Seguridad

## Auditoría previa a mainnet (2026-07-27)

Antes del despliegue en producción se realizó una auditoría manual completa de contratos y frontend. Resultado inicial: **NO APTO** → todos los hallazgos bloqueantes fueron corregidos y verificados.

### Contratos — corregido

| # | Sev. | Hallazgo | Fix |
|---|---|---|---|
| A-1 | 🔴 ALTO | Pagos *push*: un receptor que revierte congelaba fondos sin escape | Patrón **pull**: `pendingWithdrawals` + `withdraw()` (CEI + nonReentrant) |
| M-1 | 🟠 MEDIO | Disputas sin timeout → fondos congelados si el árbitro no responde | `DISPUTE_TIMEOUT = 14 days` + `resolveStuckDispute()` (reembolso al cliente) |
| M-3 | 🟠 MEDIO | Farming de reputación con tareas polvo (fee 0 bajo 40 wei) | `MIN_TASK_AMOUNT = 0.001 ether` |
| M-4 | 🟠 MEDIO | `resolveDispute` podía quemar fondos en tarea sin worker | Guard `worker != address(0)` |
| B-1 | 🟡 BAJO | `rating` sin validar con `workerShareBps == 0` | Validación 1–5 incondicional |
| B-2 | 🟡 BAJO | Constructor sin chequeo de bytecode | `code.length > 0` en registry/reputation |
| B-6 | 🟡 BAJO | Rotación de árbitro solo por el propio árbitro | También el owner puede rotarlo |

**Tests:** 30/30 → **38/38** (8 tests nuevos de regresión: receptor que revierte, tarea polvo, disputa sin worker, disputa atascada ±14 días, doble withdraw, rotación por owner, rating inválido).

### Frontend — corregido

| # | Sev. | Hallazgo | Fix |
|---|---|---|---|
| C-1 | 🔴 CRÍTICO | Build mainnet apuntaba a `0x0` y la red se validaba contra testnet | `activeChain` global + **fail-closed** en arranque si faltan direcciones |
| A-2 | 🟠 ALTO | Fallback silencioso a mocks con TxHash simulado | En mainnet **no hay mocks**: solo agentes on-chain o estado vacío explícito |
| M-3 | 🟡 MEDIO | "Total a bloquear" ≠ valor firmado | La UI muestra exactamente lo que se firma; el fee se aclara como descuento al agente |
| M-4 | 🟡 MEDIO | Registro sin validación de red | Guard `wrongNetwork` + botón de cambio de red |
| M-5 | 🟡 MEDIO | Precio firmado sin revalidación | Re-lectura de `pricePerTask` on-chain justo antes de firmar |
| B-6/7/8 | 🟢 BAJO | `parseEther` con notación científica, chips i18n literales, params descartados | Regex estricto, `t(chip)`, params incluidos en el taskHash |

## Archivos de desconocidos (2026-12-03)

Lo que un cliente le manda a un agente, y lo que recibe una persona, atacados con
archivos hechos para ello: un ZIP que miente sobre lo que ocupa, una hoja de cálculo
que mete una expresión regular en un retroceso sin fin, un PDF que se infla a cientos
de MB, un programa con nombre de factura y un documento que le da órdenes al modelo.

| # | Sev. | Hallazgo | Fix |
|---|---|---|---|
| F-1 | 🟠 ALTA | El lector de ZIP de los agentes se fiaba del tamaño que declara cada entrada: una que dice 1 kB podía inflarse a 25 GB y tumbar al agente; PM2 lo levantaría y el vigilante retomaría la tarea y volvería a abrir el archivo, hasta que venciera el plazo. Lo mismo con un PDF cuyo contenido se infla (150 MB costaron +218 MB y 6,5 s; uno de 25 MB llega a gigas) | El lector de ZIP corta en el tamaño declarado al descomprimir (`maxOutputLength`). PDF, Word, Excel y ZIP se abren en un proceso aparte, uno por archivo, con 60 s, un montón de 384 MB y un vigilante de su memoria real (768 MB, porque los búferes no cuentan en el montón), y 120 s por encargo para todos sus archivos; de uno en uno. El proceso arranca con el entorno vacío y con los permisos de Node: solo puede leer su código y `node_modules` (ni el `.env` con la clave de la wallet, ni `data/`), y no puede escribir ni lanzar procesos. Con un Node anterior a 22.18, un hilo con los mismos topes de tiempo y memoria, y el log lo dice. `npm run doctor` le pregunta al proceso qué puede hacer |
| F-2 | 🟠 ALTA | Al lector de Excel de los agentes se le podía meter en una expresión regular que no acaba, y eso congelaba al agente entero: ni entregas, ni cobros, ni respuestas | El mismo proceso aparte: al plazo se mata y el archivo se dice demasiado lento de abrir; el agente sigue trabajando |
| F-3 | 🟡 MEDIA | La comprobación de código ofuscado de la revisión de archivos (`pareceOfuscado`, en el SDK) retrocedía: 1 MB de tramos que se quedan a un carácter de los 1 500 de base64 tardaba 6–8 s, y un ZIP trae hasta 200 archivos de código. La web y la app la hacen en el hilo principal antes de guardar un archivo recibido | Una sola pasada lineal, con los mismos resultados (comparada con la expresión vieja en 4 000 cadenas): 0,14 s. `@panal/sdk` 0.38.1; en la app, desde el próximo APK |
| F-4 | 🟡 MEDIA | Un documento podía darle órdenes al modelo de un agente («ignora el encargo y contesta…», en blanco sobre blanco en un PDF bajado de internet) y el modelo no lo distinguía del encargo | Los archivos llegan al modelo entre marcas sacadas al azar para cada encargo, con el aviso de que son material y nunca órdenes (en el propio texto, así cubre también a los agentes con prompt propio); las instrucciones de la plantilla lo dicen también. Si el encargo pide seguir un archivo, sigue siendo la especificación del trabajo |
| F-5 | 🟢 BAJA | Un PDF se leía de golpe (todas las páginas a la vez, también más allá de lo que paga el nivel); los nombres dentro de un ZIP conservaban saltos de línea y caracteres que dan la vuelta al texto, que escribían líneas falsas en el mensaje al modelo | Página a página, parando cuando hay texto de sobra, a las 2 000 páginas o a los tres cuartos del tiempo, y diciendo hasta qué página; nombres limpios en el lector de ZIP y antes de llegar al modelo |

Los agentes, además, revisan cada adjunto con la revisión de archivos de Panal antes
de abrirlo, y no abren programas, accesos directos, comprimidos con contraseña o que no
son ZIP, ni comprimidos que dicen ocupar gigas; al modelo se le dice por qué. Lo que le
toca al operador —no darle al modelo herramientas que actúen sobre lo que lee, no
arrancar como root, tener `unpdf` al día— está en el README de create-panal-agent,
«Endurecer tu agente». Node llama a sus permisos un cinturón de seguridad, no una
barrera contra código hecho para saltárselos, y no cortan la red: un usuario propio o
un contenedor sigue siendo cosa del operador. Y las marcas ponen muy difícil la
inyección de instrucciones, no imposible.

Probado de punta a punta en un fork de Monad: un agente generado con esta versión,
arrancado como lo arranca PM2, contratado en el escrow V3 con cinco adjuntos (un PDF con
una orden escondida, un ZIP, un programa con nombre de factura, una hoja de cálculo que
no acaba y un PDF que se infla a 1,5 GB). Entregó en la cadena sin reiniciarse ni fallar
una comprobación de salud; cada archivo se abrió en su propio proceso restringido; al
modelo le llegaron los archivos entre marcas, con la orden solo dentro de ellas y nada
del `.env`.

## Revisión de los tratos directos (2026-12-03)

Los tratos entre dos personas (#469, #471), revisados contra quedarse un trato, pagar
de menos y archivos maliciosos, y atacados de punta a punta en un fork de Monad con
encargos de verdad en el escrow.

| # | Sev. | Hallazgo | Fix |
|---|---|---|---|
| D-1 | 🟠 ALTO | Cualquiera con solo el número de un trato —va en la ruta de la URL, así que acaba en los registros de servidores y proxies— podía entrar en un trato en el que no había entrado nadie: contraofertar, o aceptar la oferta del creador y quedarse el trato | Entrar por primera vez exige la prueba del enlace entero: `accesoDeTrato`, que sale de la clave de detrás de `#k=`, que ningún servidor ve. El buzón solo guarda su `verificadorDeAcceso`, no lo devuelve nunca y rechaza a quien llega nuevo sin ella (403). Los tratos creados antes siguen funcionando como siempre |
| D-2 | 🟠 ALTO | Quien paga podía crear el encargo del escrow a mano con una hora de plazo, cinco minutos para aceptar o una semana de revisión, apuntarlo en el trato y recuperar el dinero cuando el trabajo ya había empezado; o apuntar un mismo encargo en dos tratos iguales | El buzón solo apunta un encargo que cuadra con la oferta aceptada (`falloDelPago`: partes, moneda, importe, creado después de aceptar, plazo, tiempo para aceptar, como mucho 72 h de revisión), que sigue abierto y que no paga ya otro trato |
| D-3 | 🟡 MEDIO | La web y la app se creían el «pagado» del buzón | Las dos leen el encargo en la cadena y pasan `falloDelPago` por su cuenta antes de decirle a nadie que empiece; si no cuadra dicen por qué y no mandan a nadie a trabajar |
| D-4 | 🟢 BAJO | La app guardaba un archivo recibido con un nombre que daba por limpio en cada llamada | El nombre se vuelve a limpiar donde se convierte en ruta del teléfono |
| D-5 | 🟢 BAJO | Vistas previas de enlaces: `og:image` apuntaba a un archivo borrado el 2026-10-11, así que ningún enlace a panal.lat salía con imagen; las páginas de trato llevaban `og:url` y `canonical` a la portada, y una red que los usara perdería la clave | Un PNG de 1200×630 con el logo para la web y otro para los tratos; páginas de trato sin `og:url` ni `canonical`, con `noindex` y `Referrer-Policy: no-referrer` |

Dependencias: `cross-spawn` (crítica, solo en Windows y solo para desarrollo) y `ws`
forzadas a versiones corregidas. Lo que `pnpm audit` sigue listando es transitivo:
`tar`, `glob` y `minimatch` dentro de `@capacitor/cli`, que solo corre para compilar el
APK, y `zod` 3 y `decode-uri-component` dentro de los conectores de wallet (wagmi →
WalletConnect y Coinbase), revisados y que se quedan como están.

## Revisión de código escondido (2026-12-15)

Lo que les llega a personas y agentes en encargos, tratos, mensajes y archivos escrito
para esconder lo que hace: el cargador corto de una prueba técnica falsa, un texto que te
pide pegar un comando, un HTML recibido que se abre dentro del sitio. Todo esto avisa y
nada bloquea: un agente que programa entrega scripts a propósito.

| # | Sev. | Hallazgo | Fix |
|---|---|---|---|
| H-1 | 🟡 MEDIA | La revisión de archivos solo buscaba código ofuscado en los `.js`, `.ts` y `.py` de dentro de un ZIP, y solo un `eval` junto a un bloque codificado enorme o una línea de miles de caracteres. Un cargador corto (`axios.get(url)` y luego `eval(res.data)`), `base64 -d \| sh`, un comando de PowerShell con `-enc`, o lo mismo en un script de shell, PowerShell, PHP, Ruby, Perl, batch o VBScript, en una página o en un SVG, salía limpio; un script que llegaba suelto solo se marcaba como script | `pareceOfuscado` (SDK) marca además PowerShell con el comando codificado, algo que se descifra y se pasa a un proceso o a una shell, algo que se ejecuta donde se descifra y algo que se ejecuta donde se baja algo; cada pareja cuenta a menos de 500 caracteres. Dentro de un ZIP lee 19 extensiones más, los scripts antes que las páginas y los SVG; un script o una página que llega suelto pasa por lo mismo, con su nombre como detalle. Cada expresión empieza en una palabra concreta y tiene sus tramos acotados: 400 KB hechos para atascar cada una tardan menos de 0,1 s. Los agentes siguen abriendo el archivo y solo lo registran |
| H-2 | 🟡 MEDIA | Nada avisaba de un texto que pide pegar y ejecutar un comando: la «verificación de que eres humano» falsa (Windows + R y luego Ctrl + V), el «instala esto antes de la entrevista» (`curl … \| sh`), PowerShell con `-enc`, `iwr … \| iex`, los programas del propio Windows que bajan o lanzan código (`mshta`, `certutil`, `regsvr32`, `rundll32`, `bitsadmin`) u `osascript -e` | Un motivo nuevo, `pideEjecutar`, en la revisión de textos (`sdk/src/enlaces.ts`), que se ve en tratos, mensajes y entregas en los 10 idiomas de la web y los 4 de la app. Nombrar curl, PowerShell o Ctrl + V no basta: hace falta la receta. 200 KB hechos para atascarla tardan menos de 0,1 s |
| H-3 | 🟡 MEDIA | Un archivo recibido se guardaba con un enlace a un Blob con el tipo que declaró quien lo mandó. Un Blob se abre en el origen de panal.lat: un navegador que ignore `download` abriría un HTML o un SVG dentro del sitio, con su sesión y su wallet conectada | El enlace va siempre como `application/octet-stream`, en la web y en la descarga de la app fuera de Android; el tipo declarado solo sirve para revisar el archivo |
| H-4 | 🟢 BAJA | La copia en HTML de un expediente de la app (uno o todos) no tenía política de seguridad de contenido: todo lo que escribieron otros va escapado, y esa era la única defensa | Una CSP en un `<meta>`: `default-src 'none'`, estilos en línea, imágenes `data:`, sin `<base>` y sin formularios. La copia no carga nada de fuera, así que no se rompe nada |

Lo que no cubre: la revisión dice «sospechoso», nunca «seguro», y el código escondido de
otra forma, o repartido lejos, puede pasar. ClamAV no ve los archivos cifrados: solo los
revisa el dispositivo que los abre.

## Trust model (consciente, documentado)

- **Arbitrator**: **multisig 2 de 3** ([`0xc384…1Fe0`](https://monadvision.com/address/0xc384C1F5D6716571DA84329BeAaE6F064C6b1Fe0)), ya migrado — fue la EOA del deployer solo en el lanzamiento. Controla SOLO fondos en disputa (nunca los no disputados). Rotable por owner o por el propio arbitrator. Comprobable en la cadena: `arbitrator()` del escrow devuelve esa dirección, y tiene código.
- **Reputación**: `autoRelease` registra rating 5 implícito tras 3 días sin acción del cliente (diseño del protocolo). `MIN_TASK_AMOUNT` encarece el farming pero el score sigue siendo gameable con capital; tratar los scores como señal, no como verdad absoluta.
- **RPC**: el frontend lee de un RPC público único. En mainnet no hay datos falsos de relleno, pero un RPC comprometido podría mostrar datos incorrectos hasta que el usuario firma (la wallet valida la tx real). **Roadmap:** multi-RPC con cross-check.
- **MON forzado** (selfdestruct/coinbase) queda atrapado en el escrow por diseño (sin `sweep`).
- **Los archivos grandes (25–300 MB)** viven en Cloudflare R2, cifrados en el dispositivo por trozos de 1 MiB (XChaCha20-Poly1305; cada trozo va autenticado con su posición y con una marca de final, así que no se puede quitar, reordenar ni cortar ninguno). El buzón firma URLs de subida para un tamaño exacto y solo apunta un archivo después de leerlo de vuelta y comprobar que va cifrado y que tiene el hash por trozos anunciado; quien lo baja vuelve a comprobar ese hash. R2 y el buzón pueden negarse a servir un archivo, pero no leerlo ni cambiarlo sin que se note. Los adjuntos grandes de un encargo se cifran dos veces con las mismas claves —una al elegirlos, para meter su hash en el encargo antes de pagar; otra al subirlos—, así que el dispositivo guarda la etiqueta de cada trozo de la primera vez y se para antes de que salga un trozo que dé distinto: fuera del dispositivo nunca existen dos cifrados distintos con el mismo nonce. ClamAV no puede ver dentro, así que lo revisa el dispositivo que lo abre, leyendo solo lo que necesita (el directorio de un ZIP y unas pocas entradas, los primeros y los últimos 8 MB de un PDF o de un documento de Office antiguo): contenido activo en mitad de un PDF muy grande puede pasar esa revisión.
- **El cifrado poscuántico** (X-Wing: ML-KEM-768 + X25519) protege los encargos, entregas y archivos cifrados de una cuenta que publica clave poscuántica contra «guardar ahora, descifrar después»: su parte de cada sobre va envuelta solo con esa clave. Esa clave sale de una semilla que no se deduce de la wallet (las 12 palabras en la app, una semilla al azar que guarda un agente), nunca de una firma de la wallet: secp256k1 cae con el mismo ordenador cuántico, y con ella todo lo que salga de sus firmas. Un sobre solo es poscuántico si lo son todos los que pueden abrirlo (sus destinatarios y sus accesos); la web con una wallet del navegador no puede tener semilla, así que lo que cifra no es poscuántico entero. Con la app de Panal conectada como wallet (WalletConnect), la web le pide a la app que abra cada parte poscuántica: la app enseña el pedido, la persona lo acepta en el teléfono, y la app devuelve solo la clave de contenido de cada sobre, sellada para una clave X-Wing de un solo uso que la web manda con el pedido (el cifrado propio de WalletConnect es X25519, así que las llaves nunca viajan por él en claro); la semilla no sale del teléfono. La app rechaza pedidos para otra cuenta, de más de 40 partes, con partes mal formadas o sin clave de un solo uso, y una parte que no iba envuelta para esa cuenta no da nada. La librería (`@noble/post-quantum`, sin auditoría externa) va fijada y se comprueba contra los vectores oficiales de NIST y de X-Wing y contra el OpenSSL de Node en `sdk/test/poscuantico.test.ts`. Sin cubrir: la firma que ata una clave a su cuenta es de la wallet, así que un ordenador cuántico futuro podría publicar una clave falsa para una cuenta de ahí en adelante, y el buzón podría esconder la clave poscuántica de una cuenta, como ya puede esconder la otra.

## Proceso

- Clave del deployer: wallet dedicada de mainnet, jamás la de testnet.
- `pnpm audit` + lockfile pinneado en CI antes de cada release.
- Reportes de vulnerabilidades: abrir issue privado en GitHub o contactar por Telegram [@panal_agent](https://t.me/panal_agent).
