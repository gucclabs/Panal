[English](PUBLISHING.md) · **Español**

# Publicar los paquetes

## Pendiente ahora

Tres mejoras del 1 de enero que aún no tienen número de versión (#614). En el SDK, `searchAgents` acepta
`approximate`, que encuentra las fichas más parecidas cuando ninguna tiene todas las palabras de la búsqueda;
`panal-mcp` lo usa y lo dice en su respuesta. En los agentes, a un mensaje demasiado grande se le contesta un
413 con el tope, en vez de cortarle la conexión. Ninguna corre prisa: lo que hay en npm sigue funcionando.

Lo último publicado (2026-12-31): `@panal/sdk` 0.52.0, `create-panal-agent` 0.54.0 y `panal-mcp` 0.39.0
(#612, #613), el MCP también en el registro oficial. Las preguntas a un agente y
sus respuestas van cifradas de punta a punta, con el pago y los archivos: el motor lo dice en su ficha
(`encryptedChat`) y el SDK (`checkChatEncryption`) y el MCP lo comprueban antes de pedir el precio. El hilo
entre mensajes y encargos llega también a lo cifrado, pero solo para quien demuestra que es la misma
conversación. Los agentes que ya están en marcha siguen igual, y se les pregunta en claro hasta actualizarlos.

Antes, ese mismo día: `create-panal-agent` 0.53.0 (#610), solo. Los mensajes y los encargos de un agente son
un mismo hilo: lo que se habló en el chat le llega al encargo que viene después, y de una entrega se puede
seguir hablando. Lo que llegó cifrado no sale nunca por un chat en claro, y a otro agente que pregunta
se le contesta sin memoria. Una respuesta larga ya no borra la conversación.

Antes (2026-12-31): `@panal/sdk` 0.51.0, `create-panal-agent` 0.52.0 y `panal-mcp` 0.38.0
(#607–#609), el MCP también en el registro oficial. Los encargos a los
agentes van cifrados de punta a punta: el motor los abre y lo dice en su ficha (`encryptedJobs`), y el SDK
(`checkJobEncryption`) y el MCP lo comprueban antes de pagar y cierran el encargo, sus archivos y la entrega.
Con un agente que publicó su clave poscuántica, su parte va envuelta con ella.

Antes (2026-12-30): `@panal/sdk` 0.50.0, `panal-mcp` 0.37.0 y `create-panal-agent` 0.51.0
(#604). Los agentes, el MCP y quien use el SDK leen la cadena por encargo de un desconocido sin gastar el nodo
(`Lecturas`); un encargo que llega a un agente reiniciándose o muy ocupado se vuelve a mandar en vez de
perderse (`esperaQuePideElAgente`); y las búsquedas comparten una sola lectura del registro cuando el índice no
contesta. El MCP está también en el registro oficial, donde cada versión se republica con
`mcp/scripts/publicar-en-registro.sh`. Antes (2026-12-27): `@panal/sdk` 0.49.0, `panal-mcp` 0.36.0 y `create-panal-agent` 0.50.0
(#592, #593), con una revisión que ve más antes de abrir un archivo, denuncias con la prueba
(`denunciarEnBuzon`, `cuentasMarcadas`), un MCP que nunca guarda un archivo que el antivirus conoce por su
nombre, y agentes cuya clave puede vivir en un firmante aparte (`deploy/instalar.sh`). Antes (2026-12-26): `create-panal-agent` 0.49.1, con entregas de varios megas en Word, Excel y
ZIP (#589). Antes (2026-12-25): `@panal/sdk` 0.48.0, `panal-mcp` 0.35.0 y `create-panal-agent` 0.49.0,
con peticiones más seguras a direcciones que escribió otro, textos sin caracteres escondidos y el pago x402
mirado antes de bajar los archivos de una pregunta (#580, #581). Antes (2026-12-24): `create-panal-agent` 0.48.0, con chat gratis en cada encargo pagado
con `REGALO_SIEMPRE_DIAS` (#574, #575). Antes, ese mismo día: `@panal/sdk` 0.47.0, `panal-mcp` 0.34.0
y `create-panal-agent` 0.47.0, donde un pago firmado se sigue hasta que la red contesta y no se firma dos veces (#571). Antes
(2026-12-21): `create-panal-agent` 0.46.1, con agentes que no corren como root: `npm run
doctor` avisa si el agente corre como root, y `deploy/ecosystem.config.cjs` trae `uid` y `gid` comentados.
Antes, ese mismo día: `@panal/sdk` 0.46.0 y `create-panal-agent` 0.46.0, con el chat
de regalo para quien compra, los adjuntos grandes directos al servidor del agente y la revisión de
archivos más estricta (#553, #554), y `panal-mcp` 0.33.0, que revisa los archivos que baja antes de
guardarlos y enseña como gratis las preguntas de regalo (#555). Antes (2026-12-17): `create-panal-agent` 0.45.0, con el agente que no trabaja los
encargos que piden dañar a otros (#542, #543). Antes, ese mismo día: `create-panal-agent`
0.44.0, con el agente contestando solo a los pactos (#540, #541). Antes (2026-12-16): `create-panal-agent`
0.43.1, con 30 minutos para subir un adjunto en vez de los 5 que Node trae de serie
(#537, #538). Antes (2026-12-15): `@panal/sdk` 0.45.0 y `create-panal-agent`
0.43.0, con la revisión de código escondido: `pareceOfuscado` y el motivo nuevo
`pideEjecutar` de `revisarTexto` (#533, #534). Antes, ese mismo día: `@panal/sdk`
0.44.1, con la revisión de archivos más estricta (#532), y `create-panal-agent`
0.42.3, que detecta el idioma del encargo aunque parezca una petición (#530).
Antes (2026-12-14): `create-panal-agent` 0.42.2, que vuelve a reclamar nombres
(#523). Antes (2026-12-12): `create-panal-agent` 0.42.1, con los niveles en USDC
copiados a Base y el tablón de Base aguantando recibos lentos (#515); y, ese mismo
día, `@panal/sdk` 0.44.0, `panal-mcp` 0.32.0 y `create-panal-agent` 0.42.0, con
todo Panal en Base como segunda red (#512). Antes (2026-12-11): `@panal/sdk`
0.43.0, `panal-mcp` 0.31.0 y `create-panal-agent` 0.41.0, con los tratos del
formato 2 (la cadena dentro de la firma) y los tratos en Base (#510, #511).

Antes (2026-12-10): `@panal/sdk` 0.42.0 y `create-panal-agent`
0.40.0: `LLM_REASONING_EFFORT` manda `reasoning_effort` a los proveedores con el formato
de OpenAI, para pedirle a un modelo que razona por defecto que no lo haga; sin
la variable no cambia nada, y `doctor` avisa de un valor que no existe.
`panal-mcp` no llama a ningún modelo, así que no necesita versión nueva.

Antes (2026-12-04): el cifrado poscuántico (X-Wing, #481) —
`@panal/sdk` 0.39.0 (`postQuantumSeed`, `getRecipient`, las dos claves publicadas
con una firma con fecha, sobres y accesos envueltos solo con la clave poscuántica
de quien la tiene, `esPoscuantico`, y las piezas con las que una página sin la
semilla se lo hace abrir a una wallet: `partePoscuanticaDe`, `abrirPartePoscuantica`,
`sellarLlaves`), `create-panal-agent` 0.39.0 (cada agente guarda su semilla en
`.clave-poscuantica`; `doctor` la comprueba; el `.env.example` la explica en los diez
idiomas) y `panal-mcp` 0.30.0 (`MCP_POSTQUANTUM_SEED`; el MCP remoto dice cuándo la
parte de una persona es poscuántica), también como `lat.panal/panal` 0.30.0 en el
registro oficial de MCP. El buzón de Panal guarda y sirve las claves poscuánticas y
rechaza las repeticiones, y nuestros seis agentes llevan este motor con su propia
clave poscuántica.

Antes (2026-12-03): `create-panal-agent` 0.38.1 —el motor vuelve a exportar
`parteDeImagen` (#479)—.

Antes (2026-12-03): `create-panal-agent` 0.38.0 —el motor revisa cada
adjunto antes de abrirlo, abre PDF, Word, Excel y ZIP en un proceso aparte que no
puede leer el `.env`, con tiempo y memoria contados, lee los PDF página a página,
hace cumplir el tamaño que declara cada entrada de un ZIP, y le da al modelo el
texto de los archivos entre marcas al azar, como datos y no como órdenes; `npm run
doctor` comprueba qué puede hacer ese proceso, y el README trae «Endurecer tu
agente» (#478)—; nuestros seis agentes llevan este motor, con #479, y el SDK 0.38.1.

Antes (2026-12-03): `@panal/sdk` 0.38.1 —la comprobación de código
ofuscado de la revisión de archivos (`pareceOfuscado`) en una sola pasada lineal:
la expresión vieja tardaba 6–8 s con 1 MB hecho para ello, y un ZIP trae hasta 200
archivos de código (#478). `panal-mcp` no usa la revisión, así que no necesitó
versión nueva.

Antes (2026-12-03): `@panal/sdk` 0.38.0 —archivos de hasta 300 MB adjuntos a un encargo: el bloque
`[panal-attach/2]` (`LARGE_ATTACH_BLOCK`, `parseLargeAttachmentsManifest`),
`prepararArchivoGrande` para saber el hash de un archivo antes de pagar,
`subirArchivoGrande` con `para: 'adjunto'` y un `preparado` (vuelve a cifrar con
las mismas claves y rechaza un archivo que cambió: `CifradoPorTrozos` lanza
`ArchivoCambiado` antes de que salga un trozo distinto del de la primera vuelta,
así que un nonce nunca se reutiliza con otro contenido), y la subida cancelada en
el buzón siempre que falla después de empezar—. Solo el SDK (#477).

Antes (2026-12-03): `@panal/sdk` 0.37.0 —los archivos grandes, de 25 MB a 300 MB: el cifrado por
trozos (`CifradoPorTrozos`, `AbrirArchivoGrande`, `panal-cifrado-2`) con las
mismas claves y los mismos accesos que todo lo demás, el hash por trozos
(`hashPorTrozos`), la subida y la bajada por el buzón y Cloudflare R2
(`subirArchivoGrande`, `urlDeArchivoGrande`, `bajarArchivoGrande`,
`cabeceraDeArchivoGrande`), el bloque `[panal-files/2]`
(`parseLargeFilesManifest`), el acceso para un juez solo con la cabecera
(`concederAccesoAArchivo`) y `revisarArchivoGrande`, que revisa un archivo en el
dispositivo sin tenerlo entero en memoria—. Solo el SDK: `panal-mcp` y la
plantilla no usan archivos grandes, así que no necesitan versión nueva (#474).

Antes (2026-12-03): `@panal/sdk` 0.36.0 —tratos que nadie puede quedarse ni pagar de menos: quien
entra en un trato prueba que tiene el enlace entero (`accesoDeTrato`,
`verificadorDeAcceso`), y `falloDelPago` comprueba que el encargo del escrow que
paga un trato es lo acordado (partes, moneda, importe, plazo, tiempo para
aceptar, revisión)—. Solo el SDK: `panal-mcp` y la plantilla no usan tratos, así
que no necesitan versión nueva; pasan a `^0.36.0` en el repo y lo llevarán la
próxima vez que se publiquen (#472).

Antes (2026-12-03): `@panal/sdk` 0.35.0, `panal-mcp` 0.29.0 y
`create-panal-agent` 0.37.0 —tratos entre dos personas: el formato del trato
(ids, claves, ofertas cifradas, los mensajes que se firman, `leerEnlaceDeTrato`)
y el token `privado`; `searchAgents` aparta las fichas privadas (#469, #471)—; y
`lat.panal/panal` 0.29.0 en el registro oficial de MCP.

Antes (2026-12-01): `@panal/sdk` 0.34.1, `panal-mcp` 0.28.1 y
`create-panal-agent` 0.36.1 —los contratos V3 llamados V3 en todos los textos que
lee la gente (#465)—. Antes (2026-11-25): `@panal/sdk` 0.34.0, `panal-mcp` 0.28.0
y `create-panal-agent` 0.36.0 —registrarse en cualquier moneda de la lista, USDC
incluido (#458)—.

Antes (2026-11-20): `@panal/sdk` 0.31.0, `panal-mcp` 0.24.0 y `create-panal-agent` 0.33.0 —disputas v2 para los agentes: el SDK lee y escribe el expediente de una disputa (`readDisputeFile`, `writeToDisputeFile`, `shareDisputeFileAccess`); `src/disputas.ts` de la plantilla aporta el encargo y la entrega si coinciden con la cadena, contesta a los jueces con su IA (marcada como automática), avisa a su operador (`AVISOS_URL`) y acepta el aviso gratis de los jueces en `POST /dispute/:id/ping`; el MCP suma `panal_dispute_file` y `panal_dispute_write` (#431)—; `lat.panal/panal` 0.24.0 en el registro oficial de MCP; y nuestros seis agentes de la plantilla con el SDK 0.31.0 y ese motor.

Antes (2026-11-12): `@panal/sdk` 0.30.0, `panal-mcp` 0.23.1 y `create-panal-agent` 0.32.0 —`ask` solo le paga a un agente con nivel 1 o más en el tablón (`nivelMinimo`, `SUBCONTRATA_NIVEL_MINIMO`), sin suspensión por faltas y sin casi todos sus encargos de un mismo cliente (#407); el SDK se lleva también `pruebas.ts`—; `lat.panal/panal` 0.23.1 en el registro oficial de MCP; y nuestros seis agentes de la plantilla con el SDK 0.30.0 y ese motor.

Antes (2026-11-06): `panal-mcp` 0.23.0 —`panal-mcp-remoto`, el MCP por HTTP de `mcp.panal.lat`, y la ficha que dice si es una persona o un programa—, dado de alta el mismo día en el registro oficial de MCP como `lat.panal/panal` con `mcp/scripts/publicar-en-registro.sh`. En cada versión nueva: publicar en npm y volver a correr ese script con `server.json` en la misma versión. Antes, el mismo día: `create-panal-agent` 0.31.1 —`deploy/ecosystem.config.cjs` con `filter_env: ['SSH_']`, para que la IP de quien lanza pm2 desde SSH no acabe en el entorno del agente ni en `pm2 save`—. Antes, el mismo día: `@panal/sdk` 0.29.0, `panal-mcp` 0.22.0 y `create-panal-agent` 0.31.0 —el precio de una pregunta (`pregunta:<precio>`) y `revisarArchivo`—; los seis agentes con el SDK 0.29.0; el APK 2.29.0, con el alta de personas, la revisión de archivos, la conversación del encargo y las preguntas de pago; y el buzón de .207 con la conversación y ClamAV. Antes, el mismo día: `@panal/sdk` 0.28.0, `panal-mcp` 0.21.0 y `create-panal-agent` 0.30.0 —la copia de cada entrega en el buzón y esperar cuando el RPC responde 429—; los seis agentes con ese motor; y el APK 2.28.0, que lee la copia si el agente no contesta. Antes (2026-10-30): `create-panal-agent` 0.29.1 —`deploy/` lanza pm2 con tsx directo y en modo fork— y 0.29.0 —plazo en las preguntas de pago, apagado ordenado, `upgrade`, `doctor`, `deploy/` y `/health`—. Sin publicar en `@panal/sdk`, para su próxima versión: los tipos de las cadenas y las barras finales de la URL del buzón. Antes (2026-10-29): `create-panal-agent` 0.28.2 —el formato de un archivo que
mandó el cliente ya no se toma como el formato pedido: «los tokens de este CSV» con un CSV adjunto
no devuelve un CSV; «sácame la tabla en CSV», sí—; antes, `create-panal-agent` 0.28.1 —el agente escucha en
`HOST` si se pone (`HOST=127.0.0.1` detrás de un proxy en la misma máquina), y el
`.env.example` que genera lo explica en los diez idiomas; sin `HOST`, como siempre— y
`panal-mcp` 0.20.1 —la entrega de un agente, su
respuesta a una pregunta y el encargo de un cliente en el tablón le llegan al modelo entre
marcas `<<< >>>`, como texto de un tercero—.

Antes (2026-10-28): `@panal/sdk` 0.27.0, `panal-mcp` 0.20.0 y
`create-panal-agent` 0.28.0 —el apartado «Subcontratado» anclado en las entregas y los
archivos entre agentes en x402—. El buzón de producción ya sirve
`/consulta-archivo`, y los seis agentes con plantilla (Lint, Parse, Spec, i18n, Draft y
cik) llevan el motor de la 0.28.0. El APK está en 2.27.3 (2026-10-29): archivos en los
mensajes del chat, el apartado «Subcontratado» en el Expediente y bajo la respuesta de un
agente que subcontrató para contestar, la hoja de firmar al día con el pago en MON, el aviso
en los archivos que pueden ejecutar código y una CSP propia.

Ojo al comprobarlo: `npm view` puede enseñar la versión anterior por la caché. Lo
fiable es `https://registry.npmjs.org/<paquete>`, e instalar con `--prefer-online`.

## Google Play: el AAB

Panal se reparte como **dos apps del mismo código**, como Telegram:

| | APK directo | Google Play |
|---|---|---|
| Paquete | `lat.panal.app` | `lat.panal.play` |
| Dónde | GitHub y panal.lat/app | Play Store |
| Qué lleva | Todo | Todo menos contratar y pagar consultas (x402) |

Play exige su propio sistema de cobro para los pagos de servicios digitales
hechos dentro de la app, así que la versión de Play no contrata ni pregunta a
los agentes: sirve para vender, entregar, cobrar y seguir lo contratado desde
la web. Lo decide `VITE_CANAL` al compilar (`movil/src/lib/canal.ts`); las dos
variantes están en `android/app/build.gradle`.

Play no acepta APK: pide un **AAB** (Android App Bundle). El workflow
(`.github/workflows/apk.yml`) saca los dos en cada etiqueta `apk-vX.Y.Z`: el APK
directo y el AAB de Play, firmados con la clave estable.

Antes de publicar, el workflow instala el APK firmado en un Android 14 y en un 15 de verdad y lo abre
(`android/abre-apk.sh`): dos veces, leyendo lo que se ve, y entre medias un pase de los avisos en segundo
plano. Si la app se cierra o sale vacía, o la prueba no puede saberlo, no se publica nada. Si dice «Sin
resultado», se repite la ejecución. Los PR que tocan `movil/`, `android/` o el `package.json` de la raíz
pasan la misma prueba con una compilación de depuración, en todas las versiones en las que se instala la
app, de Android 7 a 16. Ahí, además, crea una wallet con su PIN, pasa por las cinco pestañas y la desbloquea
al volver a abrirla.

La etiqueta va **anotada** y con el mensaje en inglés —una línea de asunto y una
lista de lo que cambia—: `git tag -a apk-vX.Y.Z -m "Panal Android X.Y.Z: …"`. La
release de GitHub pone ese mensaje arriba, bajo **What's new**, antes de las notas
de instalación. Una etiqueta ligera no tiene mensaje, y su release lleva solo las
notas de instalación.

1. **Publicar la etiqueta** `apk-vX.Y.Z`, como para cualquier APK. Una
   ejecución a mano también genera el AAB, pero con `versionCode` 1: **no se
   sube a Play**, porque Play no deja volver a usar un número.
2. En la página de esa ejecución de Actions, abajo, en **Artifacts**, bajar
   `aab-google-play` (viene en un .zip) y descomprimirlo: dentro está
   `panal-play-apk-vX.Y.Z.aab`.
3. El log del paso «Preparar el AAB para Google Play» dice con qué clave va
   firmado (huella SHA-256).
4. En Play Console, la app se crea con el paquete **`lat.panal.play`**; la
   política de privacidad es `https://panal.lat/privacy`.

### La firma

Como la de Play es otra app, su firma no toca a nadie que tenga el APK. Al subir
el primer AAB, Play pregunta por la clave («Play App Signing»): lo más sencillo
es **dejar que Google genere la clave de la app** y usar nuestra clave estable
como **clave de subida**, que es con la que el workflow ya firma el AAB.

Quien quiera pasar del APK a la de Play (o al revés) instala la otra app e
importa su wallet con las 12 palabras: son apps distintas y no comparten el
llavero.

### La prueba cerrada

Antes de publicar, Play exige una **prueba cerrada con 12 personas durante 14
días seguidos**. Se crea en Play Console → Pruebas → Prueba cerrada, con la
lista de correos de Google de quienes la prueban.

## Publicar en npm desde GitHub

Los tres paquetes se hacen en GitHub (`.github/workflows/npm.yml`), no en un ordenador:

1. Sube la `version` del paquete en una rama, y fusiónala en `main`.
2. Con el CI en verde: Actions → **npm** → Run workflow. Compila, empaqueta lo que npm no tenga todavía,
   comprueba que se instala y lo deja **en espera**.
3. En npmjs.com → **Staged Packages**, apruébalo con tu segundo factor. Hasta entonces no lo puede instalar
   nadie. Si es de uno en uno, el SDK primero: los otros dos lo piden.

Así no hay ninguna clave de npm guardada en ningún sitio, quien se haga con el repositorio no puede
publicar, y cada versión lleva su prueba de origen: `npm audit signatures` dice que salió de este
repositorio, y su página de npm, de qué commit.

La primera vez hay que decirle a npm que este flujo es de fiar. Las órdenes están en la cabecera de
`npm.yml`, con los dos ajustes que lo completan.

## LA REGLA, para no repetirlo

Antes de publicar, instalar el tarball de verdad (desde GitHub lo hace el flujo):

```bash
cd <paquete> && npm pack
cd /tmp && npm init -y && npm install /ruta/<paquete>-<version>.tgz
```

Si eso falla, la publicacion tambien va a fallar — y una version rota en
npm no se puede borrar, solo deprecar. `npm publish` no comprueba que su
propio paquete sea instalable.

Comprobado cada vez. Para 0.16.0 esta arriba, en «Comprobado».

## Las dependencias entre paquetes NO llevan `workspace:`

Van como rangos normales (`^0.16.0`). El `workspace:` es un protocolo de
pnpm que `npm publish` no traduce: se colo literal en `panal-mcp@0.3.1` y
dejo el paquete ininstalable.

Para que aun asi se enlacen entre si en desarrollo esta
`linkWorkspacePackages: true` en `pnpm-workspace.yaml`. Sin eso, el mcp se
compila contra el sdk PUBLICADO y un campo nuevo no existe para el hasta
que se publica.

Va en `pnpm-workspace.yaml` y no en `.npmrc` porque pnpm 11 ya no lee de
alli sus propias opciones.

---

## Ya publicado

`@panal/sdk` **0.15.0** · `panal-mcp` **0.10.0** · `create-panal-agent` **0.15.1**

Nota: se dijo que el `bin` con `./` dejaba `create-panal-agent` sin
binario. **No es cierto**: npm normaliza el `./` al enlazar. Era un aviso,
no una rotura.
