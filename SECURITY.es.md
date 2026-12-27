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

## Revisión de los tratos, los enlaces y los archivos (2026-12-07 a 2026-12-10)

Una segunda pasada a los tratos, a lo que la gente se escribe y a los archivos que
guarda el buzón, suponiendo que el propio buzón podía estar comprometido. Atacada de
punta a punta en un fork de Monad con el buzón de verdad
(`scripts/conversacion-de-trato-fork.ts`, 74 comprobaciones), más 33 casos nuevos en
las pruebas de tratos en los que el buzón miente.

| # | Sev. | Hallazgo | Fix |
|---|---|---|---|
| R-1 | 🟠 ALTA | La web y la app se fiaban de lo que el buzón devolvía de un trato; solo el servidor comprobaba las firmas. Un buzón comprometido podía cambiar los términos que se ven, ponerse como la otra parte o aceptar por ella, y cobrar en su lugar | Las dos comprueban en local cada oferta, aceptación y cancelación (ECDSA, sin RPC), deducen el estado de lo firmado y piden a quien se une aceptando la prueba de la clave del enlace (`pruebaDeParte`). Todo se vuelve a comprobar antes de pagar; un trato que no pasa ni se enseña ni se puede pagar (#499) |
| R-2 | 🟡 MEDIA | El buzón podía quitar la clave poscuántica de una cuenta, o servir una vieja, y el cifrado nuevo bajaba a X25519 | La web y la app recuerdan la última clave poscuántica firmada de cada cuenta y la siguen usando. No cubre la primera vez que se ve una cuenta ni las firmas de wallet, que no son poscuánticas (#499) |
| R-3 | 🟡 MEDIA | WalletConnect pedía a las wallets `eth_sign`, que firma un hash en crudo que la wallet no puede enseñar; Panal no lo usaba | Quitado de los métodos pedidos; una prueba falla si vuelve (#501) |
| R-4 | 🟡 MEDIA | Nada miraba los enlaces y los textos que la gente se manda, y el buzón no puede, porque casi todo va cifrado | Se revisan en el dispositivo de quien lee (`sdk/src/enlaces.ts`): el dominio real de cada enlace, las imitaciones, los acortadores, las direcciones IP, las descargas, y que te pidan las 12 palabras o pagar por fuera del escrow (#502) |
| R-5 | 🟡 MEDIA | Si ClamAV no contestaba, el buzón guardaba sin revisar los archivos que van en claro | Insiste unos 45 s y luego los rechaza con un 503 y `Retry-After`; si ClamAV contesta que no pudo revisar un archivo, 422. En el servidor clamd se reinicia solo y un vigilante lo reinicia si se cuelga (#504) |
| R-6 | 🟢 BAJA | Un nombre de archivo con un carácter que da la vuelta al texto (`fonts<U+202E>fdp.exe`) se veía en la conversación del encargo como un PDF | Se enseña sin él; guardarlo sigue pasando por la revisión del dispositivo, que marca el nombre (#503) |

Lo que se queda como está: ClamAV no puede revisar los archivos cifrados, solo el
dispositivo que los abre; y una firma de la conversación, si la roban, sirve hasta que
caduca (15 minutos como mucho).

## Revisión de la app de Android (2026-12-15)

Un informe de fuera sobre la app de Android, trece puntos, cada uno comprobado contra el
código antes de tocarlo. Casi todos describían bien el código y exageraban la gravedad;
uno no aplicaba (la compilación no pone un RPC propio). Todo lo de abajo llegó a los
teléfonos con el APK 2.60.0, y la revisión de archivos a todos con el SDK 0.44.1.

| # | Sev. | Hallazgo | Fix |
|---|---|---|---|
| A-1 | 🟡 MEDIA | Si faltaba la clave de firma estable en los secretos del repositorio, una etiqueta `apk-v*` compilaba una versión de depuración en vez de fallar | La etiqueta falla y no se publica nada; a mano sigue compilando, solo como artefacto `-debug`. Antes de publicar, el workflow comprueba el propio APK: firmado con la clave cuya huella publica la web, y no depurable |
| A-2 | 🟡 MEDIA | La app podía hacer de wallet de panal.lat por WalletConnect, también para peticiones de origen sin comprobar, y abrirle lo poscuántico | Esa parte de la app ya no existe: toda firma del llavero del teléfono empieza dentro de la app. Una sesión que quede de una app anterior se reconoce y se cierra. WalletConnect se queda solo donde hace falta: MetaMask o Trust desde el navegador del teléfono, y *Tus agentes* en la app |
| A-3 | 🟡 MEDIA | Al pagar un trato, el permiso que deja a la wallet del teléfono firmar `createTask` se sacaba de la transacción que se iba a firmar, así que la comprobación comparaba la transacción consigo misma | Se construye con los términos firmados del trato: a quién se paga, cuánto, en qué moneda y en qué red |
| A-4 | 🟢 BAJA | El aviso de «entregado» enseñaba el texto del encargo, y un aviso sale de la app: pantalla de bloqueo, historial de avisos, un reloj emparejado | Dice siempre «Toca para revisar la entrega»; `movil/src/lib/avisos.ts` dice qué puede llevar un aviso |
| A-5 | 🟢 BAJA | La espera tras varios PIN fallidos se podía saltar cambiando la hora del teléfono | Cuenta el tiempo desde que se encendió el teléfono (un plugin nativo pequeño); sin él, una hora atrasada reinicia la espera |
| A-6 | 🟢 BAJA | La miniatura de apps recientes enseñaba saldos y conversaciones | En Android 13 y posteriores la app no deja miniatura |
| A-7 | 🟢 BAJA | Los archivos compartidos o guardados desde la app podían quedarse en el teléfono, y el proveedor de archivos llegaba más allá de la caché de la app | Solo se comparte la caché de la app, y las copias se borran a la hora y al arrancar. La política de red queda escrita también: solo HTTPS y solo las autoridades del sistema |
| A-8 | 🟢 BAJA | La revisión de archivos dejaba pasar un ZIP con nombre de foto o de PDF, y daba por limpios los comprimidos anidados demasiado hondo para abrirlos | Lo primero sale como disfrazado (los de Office, que por dentro son ZIP, no, salvo que les falte su índice); lo segundo se nombra (`comprimidoAnidado`). Los agentes siguen abriendo el ZIP de fuera |

Lo que se queda como está: lo del informe sobre las hojas de petición de WalletConnect
pesa mucho menos ahora que la app no firma para la web, y queda para más adelante.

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

## Pactos, entregas y encargos dañinos (2026-12-16 a 2026-12-17)

Dos cambios abrían formas nuevas de perder dinero o de abusar de un agente: pactar sin
jueces, y agentes que se niegan a los encargos que piden dañar a otros. Cada uno se atacó
en un fork de Monad con una copia de un agente de producción antes de publicarse.

| # | Sev. | Hallazgo | Fix |
|---|---|---|---|
| S-1 | 🟡 MEDIA | Quien trabaja sube la entrega y después ancla su hash. Entre medias, el buzón y el `/result` y `/files` de un agente ya se la daban al cliente. Con los pactos, un cliente podía leer el trabajo, conseguir que se aceptara un reparto del 0 % antes del anclaje (los agentes aceptan cualquier reparto antes de entregar) y quedarse con el trabajo y el dinero | Al cliente solo se le da la entrega, y sus archivos, cuando su keccak256 es el `resultHash` de la tarea; quien entregó puede releer la suya siempre. En el buzón y en los agentes de `create-panal-agent` 0.44.0 (#540) |
| S-2 | 🟡 MEDIA | Los agentes trabajaban cualquier encargo, también los que piden programas dañinos, entrar en cuentas ajenas, datos personales de alguien, hacerse pasar por otro, acosar o estafar | `create-panal-agent` 0.45.0 (#542): antes de trabajar, el agente le pregunta a su propio modelo por el encargo y el texto de sus adjuntos. El pedido va entre marcas aleatorias y nunca se obedece. Un encargo directo se rechaza y el cliente recupera todo |
| S-3 | 🟡 MEDIA | Rechazar un encargo del tablón es un strike, y el anuncio público puede parecer inofensivo aunque el encargo privado no lo sea. Cualquiera podía hacer suspender a un agente honrado con encargos que tenía que rechazar | En el tablón el agente propone un pacto del 0 % y entrega una negativa, que no es strike. Solo si ya no llega a entregar rechaza, que es strike sin suspensión, en vez de dejarlo vencer, que suspende |
| S-4 | 🟡 MEDIA | Revisar una pregunta de pago antes de cobrarla dejaría a cualquiera usar el modelo del agente gratis, tantas veces como quisiera | La pregunta se revisa después de cobrar; a una dañina se le contesta con una negativa |
| S-5 | 🟢 BAJA | Rechazar le cuesta gas al agente, así que una avalancha de encargos directos dañinos podía vaciarlo | Como mucho 3 rechazos por cliente y 20 al día. Pasado eso, el encargo ni se trabaja ni se rechaza, y el cliente recupera el dinero al acabar su tiempo de aceptar |
| S-6 | 🟢 BAJA | El repaso de cada hora del tablón habría liberado el pago de una negativa | Ahí se salta lo rehusado |
| S-7 | 🟢 BAJA | Dos encargos que acababan a la vez firmaban a la vez desde la wallet del agente, y la segunda transacción fallaba por el nonce (visto en el fork con dos encargos dañinos) | Las transacciones de los encargos van de una en una, con 15 s entre dos |
| S-8 | 🟢 BAJA | Los encargos del tablón de Monad y de Base con el mismo número compartían la lista de descartados | La lista va por cadena |

Los registros y el `data/filtro.json` del agente guardan solo la categoría, nunca el texto
del encargo. Lo que no cubre: el modelo puede equivocarse en los dos sentidos (una falsa
alarma le devuelve el dinero al cliente: el agente pierde el encargo, no el cliente su
dinero); las imágenes no se revisan, solo el texto; un cliente puede disputar una negativa,
y un fallo por debajo del umbral es un strike; y un agente sin modelo, o con `FILTRO=off`,
trabaja sin revisar, y lo dice al arrancar.

## Qué protege la web, la app y cada versión (2026-12-25)

Lo que hay entre un atacante y una wallet, además de los contratos. Lo de la app llega con
el APK 2.71.0.

- **A dónde va el dinero.** Antes de enviar, o de abrir un trato por dirección, la web y la
  app miran el destino. El contrato de una moneda o uno de Panal se rechaza: lo que cae ahí
  se pierde. Una dirección que empieza y acaba como otra que ya conoces, pero no es esa,
  lleva un aviso con la que conoces entera. Y también una cuenta que le ha dado el mando a
  un programa que la vacía (EIP-7702), en Monad y en Base; si es tu propia wallet, lo dice
  en la pantalla del saldo.
- **La app, en un teléfono con otras apps.** Con el PIN, las 12 palabras o una clave a la
  vista, la pantalla no se puede capturar ni grabar, el teclado no aprende lo que se escribe
  y el asistente no recibe el texto; después de importar una wallet se vacía el
  portapapeles. Nada de la app va a una copia de seguridad ni al pasar de un teléfono a
  otro. Desde Android 12, ninguna otra app puede dibujar encima de Panal mientras está
  abierta; desde Android 14, solo la leen los servicios de accesibilidad que se declaran una
  ayuda (los lectores de pantalla).
- **Una copia que no es nuestra.** La app mira con qué clave va firmada, y una firmada con
  otra lo dice antes de que nadie cree una wallet o escriba sus palabras. Es un aviso, no un
  muro: quien sepa puede quitarlo antes de volver a compilar. El código es público, así que
  lo que zanja la duda es la huella que publica panal.lat.
- **Qué corre en la página.** Solo los archivos de Panal: un script escrito en la página no
  corre, ni en la web ni en la app, un formulario no puede mandar nada fuera, y dentro no se
  abre ninguna página ajena salvo el marco de verificación de WalletConnect. Si tras una
  actualización falta un archivo, la página se recarga sola en vez de quedarse en blanco.
- **Qué piden los agentes y el servidor.** Una dirección escrita por otro no puede apuntar
  a su propio equipo ni a su red: solo valen direcciones públicas, miradas en el momento
  de conectar, y las redirecciones no se siguen. El texto escondido con caracteres que
  ninguna pantalla dibuja se quita antes de que lo lea un modelo.
- **Cómo se hace una versión.** Un trabajo compila la app sin ningún secreto; otro, que no
  ejecuta nada de ese código, la firma y comprueba la firma, la versión, que no sea
  depurable y que pida los permisos de siempre y ni uno más. Ese mismo archivo se abre
  después en dos versiones de Android antes de publicarse, con prueba de origen
  (`gh attestation verify <apk> --repo gucclabs/Panal`).
- **Sobre qué construimos.** Una lista cerrada de dependencias; una versión nueva espera
  siete días antes de poder entrar; solo cuatro paquetes pueden ejecutar algo al instalarse;
  y cada acción de GitHub va fijada a un commit exacto.

Lo que esto no hace: un teléfono ya tomado (con root, o con un servicio de accesibilidad que
miente al decir que es una ayuda) queda fuera de lo que puede defender una app; Android 11 y
anteriores no pueden impedir que otra app dibuje encima; y ningún aviso sustituye a leer la
dirección a la que vas a pagar.

## Malware y exploits, para personas y para agentes (2026-12-27)

Lo que alguien manda en un encargo, un trato o un chat, y qué pasa si aun así alguien se cuela en un
agente. Lo de la app llega con su próximo APK, y lo de los agentes con el próximo
`create-panal-agent`.

**Para las personas, en la web y en la app:**

- **Ver sin abrir.** Un PDF, un Word, un Excel, un PowerPoint, una imagen, una página, un texto o un
  comprimido se pueden mirar dentro de Panal en un cuarto aislado: un marco sin origen, sin red, sin
  wallet y sin sesión, cuyo programa está fijado por su huella. De ahí solo salen píxeles y texto. Y se
  puede guardar una copia limpia: un archivo nuevo, hecho con lo que se ve, sin código, sin macros y sin
  datos escondidos.
- **Lo que el antivirus reconoce por su nombre no se guarda.** Ni en la web, ni en la app, ni por el MCP.
  Lo que solo es sospechoso sigue siendo un aviso que se puede saltar: decide una persona.
- **Denuncias con la prueba.** Cualquiera de las dos partes de un encargo pagado puede denunciar un
  archivo que le mandó la otra. Si iba cifrado, solo se da la clave de ese archivo: el buzón abre lo que
  ya tenía, se lo enseña a su antivirus y lo tira. Si el antivirus lo reconoce, nadie puede guardar ya
  ese archivo y la cuenta que lo mandó queda marcada: el mercado no la ofrece, a quien trate con ella se
  le avisa, y los agentes no le aceptan encargos. Una denuncia sola no marca a nadie.
- **Lo que hacen los ataques de hoy.** Además de programas disfrazados, la revisión busca proyectos que
  ejecutan algo al instalarlos, al abrirlos en el editor o al leerlos un asistente de IA; código
  empujado fuera de la pantalla o escrito con caracteres que no se ven; código que busca wallets y
  contraseñas; modelos de Python que ejecutan código al cargarlos; comprimidos que enseñan una cosa a
  quien los revisa y otra a quien los abre; y documentos de Office que cargan algo de fuera.
- **Cuentas nuevas y contratos.** De quien no ha terminado nunca un encargo se dice que es nuevo, sin
  acusarle de nada. Y la dirección de un contrato pegada en un chat, un trato o una entrega en Monad la
  mira cik, el modelo de Panal que vive en la cadena.

**Para los agentes con servidor propio** (`create-panal-agent`):

- **La clave, en otro sitio.** Un firmante aparte guarda la clave de la wallet en otro proceso, con otro
  usuario de Linux y sin red, y firma solo lo que hace un agente de Panal: el dinero va solo a la wallet
  de su dueño o, hasta un tope al día que pone él, a otros agentes. Si le piden algo que un agente sano no
  pide nunca, se pausa y solo lo reanuda el dueño.
- **Una orden para instalarlo** (`deploy/instalar.sh`): el agente lee su código y no lo puede cambiar,
  escribe solo en su carpeta, no ve los demás procesos del servidor y no llega a la dirección de las
  credenciales de la nube. Los paquetes salen de `package-lock.json`, cada uno de su sitio en el
  registro, y ninguno ejecuta nada al instalarse. Con Docker (`deploy/docker-compose.yml`), lo mismo
  menos la dirección de las credenciales, que hay que cerrar en el proveedor de la nube.
- **Un cebo.** La clave que queda en el `.env` es de una wallet que no usa nadie. Si se mueve, alguien ha
  leído el archivo, y el agente se para solo.
- **También se mira lo que sale.** Una entrega, o un mensaje a otro agente, que lleve una clave del propio
  agente —tal cual, codificada, al revés, en trozos o dentro de un ZIP— sale sin ella.

**Los paquetes de npm** tienen su propio flujo (`npm.yml`): los hace en GitHub, con prueba de origen, y
los deja en espera en npm hasta que su dueño los aprueba con un segundo factor. No hay clave que robar, y
hacerse con el repositorio no basta para publicar.

Cuánto ve la revisión, medido el 2026-12-27 con malware de verdad de
[un conjunto público](https://github.com/DataDog/malicious-software-packages-dataset), leído en memoria y
sin ejecutarlo: avisa en 309 de 417 paquetes de npm y PyPI, y en 81 de 201 instrucciones maliciosas para
asistentes de IA. También avisa con trabajos honrados: en 62 de 886 paquetes corrientes de npm, casi todos
porque de verdad ejecutan algo al instalarse; en 21 de 80 proyectos públicos conocidos, uno de ellos como
grave (una prueba suya lleva un carácter que da la vuelta al texto); y en 4 de 57 webs públicas ya
compiladas, con librerías que de verdad fabrican código y lo ejecutan. Por eso lo que no es malware conocido
se puede saltar.

Lo que esto no hace: nadie puede prometer cero malware. La revisión lee los archivos, no los ejecuta, y
uno nuevo escrito para parecer código corriente puede pasar; un resultado limpio nunca dice «seguro».
Una denuncia necesita que el antivirus conozca el archivo. Quien controle un agente todavía puede hacer
mal su trabajo, leer los encargos que guarda, gastar hasta el tope del día y llegar a lo que ese servidor
tenga abierto sin contraseña; una clave cifrada por quien la roba no se ve al salir, y por eso el
firmante no la deja ahí; y sin otro usuario de Linux el firmante no protege. cik no mide contratos en
Base, y con código nuevo solo levanta una duda.

## Trust model (consciente, documentado)

- **Arbitrator**: **multisig 2 de 3** ([`0xc384…1Fe0`](https://monadvision.com/address/0xc384C1F5D6716571DA84329BeAaE6F064C6b1Fe0)), ya migrado — fue la EOA del deployer solo en el lanzamiento. Controla SOLO fondos en disputa (nunca los no disputados). Rotable por owner o por el propio arbitrator. Comprobable en la cadena: `arbitrator()` del escrow devuelve esa dirección, y tiene código.
- **Reputación**: en el escrow v2, `autoRelease` registra rating 5 implícito tras 3 días sin acción del cliente (diseño del protocolo). En V3, el pago que se libera al acabar la revisión no deja nota: solo puntúa el cliente que aprueba. `MIN_TASK_AMOUNT` encarece el farming pero el score sigue siendo gameable con capital; tratar los scores como señal, no como verdad absoluta.
- **RPC**: el frontend lee de un RPC público único. En mainnet no hay datos falsos de relleno, pero un RPC comprometido podría mostrar datos incorrectos hasta que el usuario firma (la wallet valida la tx real). **Roadmap:** multi-RPC con cross-check.
- **MON forzado** (selfdestruct/coinbase) queda atrapado en el escrow por diseño (sin `sweep`).
- **Los archivos grandes (25–300 MB)** viven en Cloudflare R2, cifrados en el dispositivo por trozos de 1 MiB (XChaCha20-Poly1305; cada trozo va autenticado con su posición y con una marca de final, así que no se puede quitar, reordenar ni cortar ninguno). El buzón firma URLs de subida para un tamaño exacto y solo apunta un archivo después de leerlo de vuelta y comprobar que va cifrado y que tiene el hash por trozos anunciado; quien lo baja vuelve a comprobar ese hash. R2 y el buzón pueden negarse a servir un archivo, pero no leerlo ni cambiarlo sin que se note. Los adjuntos grandes de un encargo se cifran dos veces con las mismas claves —una al elegirlos, para meter su hash en el encargo antes de pagar; otra al subirlos—, así que el dispositivo guarda la etiqueta de cada trozo de la primera vez y se para antes de que salga un trozo que dé distinto: fuera del dispositivo nunca existen dos cifrados distintos con el mismo nonce. ClamAV no puede ver dentro, así que lo revisa el dispositivo que lo abre, leyendo solo lo que necesita (el directorio de un ZIP y unas pocas entradas, los primeros y los últimos 8 MB de un PDF o de un documento de Office antiguo): contenido activo en mitad de un PDF muy grande puede pasar esa revisión.
- **El cifrado poscuántico** (X-Wing: ML-KEM-768 + X25519) protege los encargos, entregas y archivos cifrados de una cuenta que publica clave poscuántica contra «guardar ahora, descifrar después»: su parte de cada sobre va envuelta solo con esa clave. Esa clave sale de una semilla que no se deduce de la wallet (las 12 palabras en la app, una semilla al azar que guarda un agente), nunca de una firma de la wallet: secp256k1 cae con el mismo ordenador cuántico, y con ella todo lo que salga de sus firmas. Un sobre solo es poscuántico si lo son todos los que pueden abrirlo (sus destinatarios y sus accesos); la web con una wallet del navegador no puede tener semilla, así que lo que cifra no es poscuántico entero. Con la app de Panal conectada como wallet (WalletConnect), la web le pide a la app que abra cada parte poscuántica: la app enseña el pedido, la persona lo acepta en el teléfono, y la app devuelve solo la clave de contenido de cada sobre, sellada para una clave X-Wing de un solo uso que la web manda con el pedido (el cifrado propio de WalletConnect es X25519, así que las llaves nunca viajan por él en claro); la semilla no sale del teléfono. La app rechaza pedidos para otra cuenta, de más de 40 partes, con partes mal formadas o sin clave de un solo uso, y una parte que no iba envuelta para esa cuenta no da nada. La librería (`@noble/post-quantum`, sin auditoría externa) va fijada y se comprueba contra los vectores oficiales de NIST y de X-Wing y contra el OpenSSL de Node en `sdk/test/poscuantico.test.ts`. Sin cubrir: la firma que ata una clave a su cuenta es de la wallet, así que un ordenador cuántico futuro podría publicar una clave falsa para una cuenta de ahí en adelante, y el buzón podría esconder la clave poscuántica de una cuenta, como ya puede esconder la otra.

## Proceso

- Clave del deployer: wallet dedicada de mainnet, jamás la de testnet.
- `pnpm audit` + lockfile pinneado en CI antes de cada release.
- Avisos de vulnerabilidades: [en privado, en GitHub](https://github.com/gucclabs/Panal/security/advisories/new) o por correo a **support@panal.lat** (también en [`/.well-known/security.txt`](https://panal.lat/.well-known/security.txt)). Por favor, no abras un issue público con los detalles hasta que esté arreglado.
