#!/usr/bin/env bash
#
# __NAME__ en un servidor Linux con systemd, repartido en dos usuarios.
#
#   sudo bash deploy/instalar.sh 0xTuWallet   la primera vez, con la wallet donde quieres lo ganado (no la del agente)
#   sudo bash deploy/instalar.sh              después: pone lo que hayas cambiado aquí y reinicia
#   sudo bash deploy/instalar.sh doctor       «npm run doctor» en lo instalado; igual con register, precios y base
#   sudo bash deploy/instalar.sh estado       cómo va el firmante; «seguir» lo saca de la pausa
#   sudo bash deploy/instalar.sh quitar       para y quita los servicios; no borra claves ni datos
#
# Lo que monta, a partir de esta carpeta, que sigue siendo la tuya para trabajar:
#
#   el agente     con su usuario. Lee su código y su .env, y solo puede escribir en su carpeta de datos.
#   el firmante   con otro, y con la clave de la wallet. Sin red. Firma lo que hace un agente y nada
#                 más (src/firmante-reglas.ts): el dinero solo se lo puede mandar a TuWallet.
#
# Quien se cuele en el agente (el archivo de un cliente, un paquete de npm) no encuentra la clave, no
# puede cambiar el código, no ve los demás programas del servidor y no se puede llevar lo ganado.
#
# El https va aparte: deploy/Caddyfile.

set -euo pipefail
umask 022

NOMBRE='__NAME__'
AQUI=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)

di() { printf '%s\n' "$*"; }
mal() {
  printf '\n%s\n' "$*" >&2
  exit 1
}

[ "$(id -u)" = 0 ] || mal 'Hace falta root: sudo bash deploy/instalar.sh'
[ -d /run/systemd/system ] || mal 'Este servidor no arranca con systemd. Con Docker: deploy/docker-compose.yml'
# Desde la 247 se le puede dar la clave a un servicio sin que la vea nadie más.
[ "$(systemctl --version | sed -n '1s/^systemd \([0-9]*\).*/\1/p')" -ge 247 ] || mal 'Hace falta systemd 247 o más. Con Docker: deploy/docker-compose.yml'

# Un usuario de Linux no admite puntos ni nombres largos.
CORTO=$(printf '%s' "$NOMBRE" | tr 'A-Z' 'a-z' | sed 's/[^a-z0-9-]/-/g; s/^-*//' | cut -c1-20 | sed 's/-*$//')
AGENTE="panal-$CORTO"
FIRMA="panal-$CORTO-firma"
CASA="/srv/panal/$CORTO"       # el código, de root: el agente lo lee y no lo cambia
AJUSTES="/etc/panal/$CORTO"    # la clave y los topes del firmante
DATOS="/var/lib/$AGENTE"       # lo único donde escribe el agente
CUENTAS="/var/lib/$FIRMA"      # lo que apunta el firmante: el agente no entra
SOCKET="/run/$AGENTE/firma.sock"

case "$AQUI/" in
  /srv/panal/*) mal "Esta es la copia instalada. Ejecútalo desde la carpeta donde programas el agente." ;;
esac

# ── Node ────────────────────────────────────────────────────────────────────

NODE=$(command -v node || true)
[ -n "$NODE" ] || mal 'No encuentro node. Si lo tienes con nvm: sudo env "PATH=$PATH" bash deploy/instalar.sh'
NODE=$(readlink -f "$NODE")
"$NODE" -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 18) ? 0 : 1)' ||
  mal "Hace falta Node 22.18 o más; este es $("$NODE" -v)."

# Con nvm, Node vive en la carpeta de una persona, y ahí no entran los usuarios del agente.
node_para_todos() {
  local npm destino
  npm=$(command -v npm || true)
  [ -n "$npm" ] || mal 'No encuentro npm.'
  NPM=$(readlink -f "$npm")
  case "$NODE" in
    /root/* | /home/*) ;;
    *) runuser -u nobody -- "$NODE" -v > /dev/null 2>&1 && return ;;
  esac
  destino="/opt/panal/node-$("$NODE" -v)"
  if [ ! -x "$destino/node" ]; then
    di "Copio Node a $destino: el tuyo está en una carpeta donde el agente no entra."
    mkdir -p "$destino"
    cp "$NODE" "$destino/node"
    cp -r "$(dirname "$(dirname "$NPM")")" "$destino/npm"
    chown -hR root:root "$destino"
    chmod -R u+rwX,go+rX,go-w "$destino"
  fi
  NODE="$destino/node"
  NPM="$destino/npm/bin/npm-cli.js"
}

# ── Las órdenes de después ──────────────────────────────────────────────────

instalado() { [ -f "$CASA/package.json" ] && [ -f "$AJUSTES/clave" ]; }

# Una orden de npm en lo instalado, con el usuario del agente y sin nada de tu sesión.
como_agente() {
  (cd "$CASA" && runuser -u "$AGENTE" -- env -i PATH="$(dirname "$NODE"):/usr/bin:/bin" HOME="$DATOS" LANG=C.UTF-8 \
    ${PUBLIC_URL:+PUBLIC_URL="$PUBLIC_URL"} "$NODE" --import tsx "src/$1.ts")
}
# Y una del firmante, que es de root: solo mira o quita la pausa.
con_firmante() {
  (cd "$CASA" && env -i PATH=/usr/bin:/bin FIRMANTE_ENV="$AJUSTES/firmante.env" FIRMANTE_CARPETA="$CUENTAS" FIRMANTE_SOCKET="$SOCKET" \
    "$NODE" --disable-warning=ExperimentalWarning src/firmante.ts "$1")
}

ORDEN="${1:-}"
case "$ORDEN" in
  doctor | register | precios | base | estado | seguir)
    instalado || mal "$NOMBRE no está instalado aquí todavía: sudo bash deploy/instalar.sh 0xTuWallet"
    node_para_todos
    case "$ORDEN" in
      doctor) como_agente doctor ;;
      estado | seguir) con_firmante "$ORDEN" ;;
      *)
        cmp -s "$AQUI/src/register.ts" "$CASA/src/register.ts" ||
          mal 'Has cambiado src/register.ts y no está instalado: ejecuta antes sudo bash deploy/instalar.sh'
        # Cambiar la ficha es cosa tuya: el firmante solo lo firma mientras exista este archivo.
        trap 'rm -f "$CUENTAS/ficha"' EXIT
        : > "$CUENTAS/ficha"
        como_agente "$ORDEN"
        ;;
    esac
    exit
    ;;
  quitar)
    [ -d "$CASA" ] || [ -f "/etc/systemd/system/$AGENTE.service" ] || mal "$NOMBRE no está instalado aquí."
    systemctl disable --now "$AGENTE.service" "$FIRMA.service" 2> /dev/null || true
    rm -f "/etc/systemd/system/$AGENTE.service" "/etc/systemd/system/$FIRMA.service"
    systemctl daemon-reload
    di "Parado y quitado. La clave sigue en $AJUSTES/clave, y los datos en $DATOS."
    exit
    ;;
  '' | 0x*) ;;
  *) mal 'Órdenes: 0xTuWallet (la primera vez) · doctor · register · precios · base · estado · seguir · quitar' ;;
esac

# ── Antes de tocar nada ─────────────────────────────────────────────────────

[ -f "$AQUI/.env" ] || mal "No encuentro $AQUI/.env"
[ -f "$AQUI/package-lock.json" ] || mal 'No hay package-lock.json: ejecuta antes npm install en esta carpeta. Es lo que hace que se instale siempre lo mismo.'
# La clave se muda una sola vez: si lo demás falló después, se repite sin decir la wallet.
if [ ! -f "$AJUSTES/clave" ]; then
  # Quizá ya se la dijiste al firmante, con «npm run firmante -- preparar».
  [ -n "$ORDEN" ] || ORDEN=$(sed -n 's/^FIRMANTE_DUENO=\(0x[0-9a-fA-F]*\).*/\1/p' "$AQUI/firmante.env" 2> /dev/null || true)
  [ -n "$ORDEN" ] || mal 'La primera vez, di a qué wallet va lo ganado (la tuya, no la del agente): sudo bash deploy/instalar.sh 0xTuWallet'
  printf '%s' "$ORDEN" | grep -Eq '^0x[0-9a-fA-F]{40}$' || mal "«$ORDEN» no es una dirección: 0x y 40 caracteres."
elif [ -n "$ORDEN" ]; then
  mal "Ya está instalado. La wallet donde va lo ganado se cambia en $AJUSTES/firmante.env (FIRMANTE_DUENO) y en tu .env (COBROS_A)."
fi
if [ -f "$CASA/package.json" ] && ! grep -Fq "\"name\": \"$NOMBRE\"" "$CASA/package.json"; then
  mal "$CASA es de otro agente: cambia el nombre de este en package.json y en deploy/."
fi
if [ -f "$AJUSTES/clave" ] && sed 's/^0x//' "$AJUSTES/clave" | grep -Fiq -f - "$AQUI/.env"; then
  mal "La clave de verdad está en $AQUI/.env, y el agente la tendría a mano. Déjala vacía o pon la de una wallet que no uses, y repite."
fi

# Un ajuste del .env: `valor PORT`.
valor() { sed -n "s/^$1=[\"']\{0,1\}\([^\"'# ]*\).*/\1/p" "$AQUI/.env" | tail -n 1; }
PUERTO=$(valor PORT)
PUERTO=${PUERTO:-8787}
DIRECCION=$(valor HOST)
case "$DIRECCION" in '' | 0.0.0.0 | :: | localhost) DIRECCION=127.0.0.1 ;; esac
# En pausa también está en marcha: no trabaja, pero lo ha decidido él.
contesta() {
  "$NODE" -e 'fetch(`http://${process.argv[1]}:${process.argv[2]}/health`).then(async (r) => process.exit(r.ok || (await r.json()).pausado ? 0 : 1)).catch(() => process.exit(1))' "$DIRECCION" "$PUERTO"
}
ocupado() { "$NODE" -e 'require("net").connect(+process.argv[2], process.argv[1]).on("connect", () => process.exit(0)).on("error", () => process.exit(1))' "$DIRECCION" "$PUERTO"; }
if ! systemctl is-active --quiet "$AGENTE.service" && ocupado; then
  mal "Ya hay algo en el puerto $PUERTO. Si es este agente con PM2, páralo antes: pm2 delete $NOMBRE && pm2 save"
fi
if [ -z "${PAQUETES_DE_FUERA:-}" ] && ! FUERA=$("$NODE" --disable-warning=ExperimentalWarning "$AQUI/src/paquetes.ts" "$AQUI" 2>&1); then
  mal "Estos paquetes de package-lock.json no vienen de su sitio en el registro de npm:"$'\n\n'"$FUERA"$'\n\n'"Si no los pusiste tú, alguien ha cambiado ese archivo. Si son tuyos: sudo PAQUETES_DE_FUERA=1 bash deploy/instalar.sh"
fi
node_para_todos

for u in "$AGENTE" "$FIRMA"; do
  id "$u" > /dev/null 2>&1 ||
    useradd --system --user-group --no-create-home --home-dir /nonexistent --shell "$(command -v nologin || echo /bin/false)" "$u"
done

# ── El código y sus paquetes, en una carpeta nueva ──────────────────────────

mkdir -p /srv/panal
NUEVA=$(mktemp -d "/srv/panal/.$CORTO.XXXXXX")
BAJADA="panal-npm-$CORTO"
trap 'rm -rf "$NUEVA" "/var/lib/private/$BAJADA" "/var/lib/$BAJADA"' EXIT
tar -C "$AQUI" -cf - --exclude=./node_modules --exclude=./data --exclude=./.git --exclude='./.env*' --exclude=./firmante.env \
  --exclude=./.firmante --exclude=./.clave-poscuantica --exclude=./.npmrc --exclude=./.panal-respaldo . | tar -C "$NUEVA" --no-same-owner -xf -
# Del .npmrc, solo de qué registro baja (lo mira doctor): puede llevar la contraseña de uno privado.
{
  echo 'ignore-scripts=true'
  [ ! -f "$AQUI/.npmrc" ] || sed -nE 's#^\s*((@[A-Za-z0-9_.-]+:)?registry)\s*=\s*(https?://)([^/@]*@)?(\S+).*#\1=\3\5#p' "$AQUI/.npmrc"
} > "$NUEVA/.npmrc"

# Con un usuario de usar y tirar que no ve nada de este servidor, sin que ningún paquete ejecute nada, y
# solo las versiones de package-lock.json. Después, que cada una sea la que firmó el registro de npm.
en_la_caja() {
  systemd-run --quiet --wait --pipe --collect -p DynamicUser=yes -p StateDirectory="$BAJADA" -p WorkingDirectory="/var/lib/$BAJADA" \
    -p ProtectHome=yes -p PrivateDevices=yes -p InaccessiblePaths="-/etc/panal -/srv/panal" -p RestrictNamespaces=yes \
    -E HOME="/var/lib/$BAJADA" -E PATH="$(dirname "$NODE"):/usr/bin:/bin" \
    ${HTTPS_PROXY:+-E HTTPS_PROXY="$HTTPS_PROXY"} ${NO_PROXY:+-E NO_PROXY="$NO_PROXY"} "$NODE" "$NPM" "$@"
}
bajar_paquetes() {
  local f firmas
  mkdir -p -m 700 /var/lib/private
  rm -rf "/var/lib/private/$BAJADA"
  mkdir "/var/lib/private/$BAJADA"
  for f in package.json package-lock.json .npmrc; do [ ! -f "$AQUI/$f" ] || cp "$AQUI/$f" "/var/lib/private/$BAJADA/"; done
  di 'Bajo los paquetes de npm…'
  en_la_caja ci --omit=dev --ignore-scripts --no-audit --no-fund --no-update-notifier --loglevel=error || mal 'npm no pudo instalar los paquetes. No se ha cambiado nada.'
  if ! firmas=$(en_la_caja audit signatures 2>&1); then
    if printf '%s' "$firmas" | grep -qi 'invalid'; then
      mal "$firmas"$'\n\nHay paquetes que no son los que firmó el registro de npm: alguien los ha cambiado por el camino. No se ha instalado nada.'
    fi
    di 'Aviso: no se han podido comprobar las firmas de los paquetes.'
  fi
  mv "/var/lib/private/$BAJADA/node_modules" "$NUEVA/node_modules"
}
if cmp -s "$AQUI/package-lock.json" "$CASA/package-lock.json" && cmp -s "$AQUI/package.json" "$CASA/package.json" && [ -d "$CASA/node_modules" ]; then
  # Los instalados son de root: el agente no ha podido tocarlos.
  cp -a "$CASA/node_modules" "$NUEVA/node_modules"
else
  bajar_paquetes
fi

# ── La clave, fuera del agente ──────────────────────────────────────────────

mkdir -p /etc/panal
if [ ! -f "$AJUSTES/clave" ]; then
  # Está comprobada en su sitio nuevo antes de quitarla del .env, donde queda la de una wallet cebo.
  (cd "$NUEVA" && "$NODE" --disable-warning=ExperimentalWarning src/firmante.ts preparar "$ORDEN" --raiz "$AQUI" --en "$AJUSTES")
fi
chown root:root "$AJUSTES" "$AJUSTES/clave"
chmod 755 "$AJUSTES"
chmod 400 "$AJUSTES/clave"
chown "root:$FIRMA" "$AJUSTES/firmante.env"
chmod 640 "$AJUSTES/firmante.env"

# La semilla de su clave poscuántica: la crearía el agente, pero ya no puede escribir junto al código.
if [ ! -f "$AQUI/.clave-poscuantica" ]; then
  (umask 077 && od -An -v -tx1 -N32 /dev/urandom | tr -d ' \n' > "$AQUI/.clave-poscuantica")
  chown --reference="$AQUI/.env" "$AQUI/.clave-poscuantica"
fi

# El .env instalado es el tuyo, más lo que depende de dónde vive.
poner() { # NOMBRE valor
  if grep -q "^$1=" "$NUEVA/.env"; then sed -i "s|^$1=.*|$1=$2|" "$NUEVA/.env"; else printf '\n%s=%s\n' "$1" "$2" >> "$NUEVA/.env"; fi
}
cp "$AQUI/.env" "$AQUI/.clave-poscuantica" "$NUEVA/"
poner DATA_DIR "$DATOS"
poner FIRMANTE "$SOCKET"
[ -n "$(valor HOST)" ] || poner HOST 127.0.0.1
[ -n "$(valor TRAS_PROXY)" ] || poner TRAS_PROXY 1

chown -hR "root:$AGENTE" "$NUEVA"
chmod -R u=rwX,g=rX,o= "$NUEVA"

if [ ! -d "$DATOS" ]; then
  mkdir -m 700 "$DATOS"
  [ ! -d "$AQUI/data" ] || cp -a "$AQUI/data/." "$DATOS/"
  chown -hR "$AGENTE:$AGENTE" "$DATOS"
fi

# ── Los dos servicios ───────────────────────────────────────────────────────

# Un programa colado aquí no gana permisos, no toca el sistema y no ve los demás procesos.
PAREDES='NoNewPrivileges=yes
CapabilityBoundingSet=
ProtectSystem=strict
ProtectHome=yes
ProtectProc=invisible
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectKernelLogs=yes
ProtectControlGroups=yes
ProtectClock=yes
ProtectHostname=yes
PrivateTmp=yes
PrivateDevices=yes
RestrictNamespaces=yes
RestrictRealtime=yes
RestrictSUIDSGID=yes
LockPersonality=yes
RemoveIPC=yes
SystemCallArchitectures=native
SystemCallFilter=@system-service
SystemCallFilter=~@privileged @resources
SystemCallErrorNumber=EPERM'

cat > "/etc/systemd/system/$FIRMA.service" << FIN
# Lo escribe deploy/instalar.sh. Para cambiar algo: systemctl edit $FIRMA
[Unit]
Description=Firmante de $NOMBRE (Panal)

[Service]
User=$FIRMA
# Su socket es del grupo del agente, que es quien lo usa.
Group=$AGENTE
SupplementaryGroups=$FIRMA
WorkingDirectory=$CASA
ExecStart=$NODE --disable-warning=ExperimentalWarning src/firmante.ts
Environment=FIRMANTE_ENV=$AJUSTES/firmante.env FIRMANTE_CARPETA=$CUENTAS FIRMANTE_SOCKET=$SOCKET
LoadCredential=clave:$AJUSTES/clave
StateDirectory=$FIRMA
StateDirectoryMode=0700
RuntimeDirectory=$AGENTE
RuntimeDirectoryMode=0750
Restart=always
RestartSec=5
UMask=0077
# Ni una conexión, ni de salida ni de entrada: solo el socket.
PrivateNetwork=yes
RestrictAddressFamilies=AF_UNIX
InaccessiblePaths=-$DATOS
TasksMax=64
$PAREDES

[Install]
WantedBy=multi-user.target
FIN

# Las nubes dan las llaves de la máquina en 169.254.169.254: que el agente no llegue, salvo que el DNS viva ahí.
SIN_NUBE='IPAddressDeny=link-local'
if grep -Eq '^nameserver[[:space:]]+(169\.254\.|fe80)' /etc/resolv.conf; then SIN_NUBE='# El DNS de este servidor está en 169.254.x.x: esa red queda abierta.'; fi

cat > "/etc/systemd/system/$AGENTE.service" << FIN
# Lo escribe deploy/instalar.sh. Para cambiar algo: systemctl edit $AGENTE
[Unit]
Description=$NOMBRE, un agente de Panal
Wants=network-online.target $FIRMA.service
After=network-online.target $FIRMA.service

[Service]
User=$AGENTE
Group=$AGENTE
WorkingDirectory=$CASA
ExecStart=$NODE --import tsx src/server.ts
Environment=HOME=$DATOS
StateDirectory=$AGENTE
StateDirectoryMode=0700
Restart=always
RestartSec=5
# Más que APAGADO_SEGUNDOS (110): un reinicio espera a lo que esté en curso.
TimeoutStopSec=120
UMask=0077
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX AF_NETLINK
$SIN_NUBE
TasksMax=512
$PAREDES

[Install]
WantedBy=multi-user.target
FIN
systemctl daemon-reload

# ── El cambio ───────────────────────────────────────────────────────────────

ANTES="/srv/panal/.$CORTO.antes"
poner_en_marcha() {
  systemctl restart "$FIRMA.service"
  systemctl restart "$AGENTE.service"
  for _ in $(seq 60); do
    if contesta; then return 0; fi
    # Se cae y vuelve una y otra vez: no va a contestar.
    for u in "$FIRMA" "$AGENTE"; do [ "$(systemctl show -p NRestarts --value "$u.service")" -lt 3 ] || return 1; done
    sleep 1
  done
  return 1
}
systemctl stop "$AGENTE.service" 2> /dev/null || true
rm -rf "$ANTES"
[ ! -d "$CASA" ] || mv "$CASA" "$ANTES"
mv "$NUEVA" "$CASA"
systemctl enable --quiet "$FIRMA.service" "$AGENTE.service"

if ! poner_en_marcha; then
  journalctl -u "$FIRMA" -u "$AGENTE" -n 30 --no-pager -o cat >&2 || true
  if [ -d "$ANTES" ]; then
    systemctl stop "$AGENTE.service" || true
    rm -rf "$CASA"
    mv "$ANTES" "$CASA"
    poner_en_marcha || true
    mal 'Lo nuevo no arranca (arriba, sus últimas líneas): he vuelto a dejar lo de antes.'
  fi
  mal 'No arranca (arriba, sus últimas líneas). Arréglalo y repite: sudo bash deploy/instalar.sh'
fi
rm -rf "$ANTES"

di ''
di "$NOMBRE está en marcha en $DIRECCION:$PUERTO, y arranca solo con el servidor."
di "  Registro:   journalctl -u $AGENTE -f"
di '  Revisarlo:  sudo bash deploy/instalar.sh doctor'
di '  El https:   deploy/Caddyfile'
di '  La ficha:   sudo PUBLIC_URL=https://tu-dominio bash deploy/instalar.sh register'
[ -n "$(valor CLAMD)" ] || di '  Antivirus:  opcional, para los archivos de los clientes. Con ClamAV instalado, CLAMD=unix:/var/run/clamav/clamd.ctl en el .env'
