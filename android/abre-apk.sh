#!/usr/bin/env bash
# Abre un APK en un Android de verdad y dice si la app se queda abierta.
#
#   API=35 android/abre-apk.sh panal-apk-v2.70.1.apk
#   API=24 PRUEBAS=app-directa-debug-androidTest.apk android/abre-apk.sh app-directa-debug.apk
#
# Compilar y pasar las pruebas no dice si la app ABRE. Hay cosas que solo
# comprueba el sistema cuando la app está en marcha —un permiso que Android pide
# desde cierta versión, un servicio mal declarado—, y su respuesta es cerrarla.
# Aquí se instala el APK de cero, se abre, se crea una wallet con su PIN, se cambia de
# pestaña, se manda al fondo, se le hace dar un pase al vigía de los avisos, y se
# cierra, se vuelve a abrir y se desbloquea.
#
# Y se mira LO QUE SE VE. Seguir abierta no basta: la 2.70.1 seguía abierta, y hasta
# programaba los avisos, con la pantalla vacía. Se leen los textos como los leería
# un lector de pantalla, y tienen que estar y cambiar al cambiar de pestaña.
#
# `API` dice qué Android, del 24 (Android 7, el primero en el que se instala) al 36
# (Android 16). En los antiguos el navegador que trae el sistema es de antes de lo
# que la app necesita, y la página no se puede probar: ahí se mira que no se cierre
# y que el sistema acepte los avisos, con `PRUEBAS` (las de `app/src/androidTest`).
# En un teléfono ese navegador lo actualiza la tienda de aplicaciones.
#
# Sale con 0 si la app se abre y se ve, con 1 si se cierra, sale vacía o no se puede
# instalar, y con 4 si NO HAY RESULTADO (el Android no arrancó, o la prueba no ve lo
# que tiene que ver). Con 1 y con 4 no se publica nada: sin comprobar no es que
# esté bien. Con 4, se repite la ejecución.
#
# Hace falta aceleración (/dev/kvm): sin ella Android tarda horas y se da por
# colgado a sí mismo. Los runners de GitHub la traen.
set -uo pipefail

APK="${1:?falta el APK}"
APP="${2:-lat.panal.app}"
# El número del trabajo del vigía (`VigiaTrabajo.java`).
TRABAJO=4117
SDK="${ANDROID_HOME:?falta ANDROID_HOME}"
API="${API:-34}"
IMAGEN="system-images;android-$API;default;x86_64"
# Para lo que se compila la app (`movil/vite.config.ts`).
CHROME=87
SERIE='emulator-5580'
DIR="$(mktemp -d)"
# Segundos de cada pausa. Las pruebas del propio script lo ponen a 0.
PAUSA="${PAUSA:-10}"
export ANDROID_AVD_HOME="$DIR"

adb() { timeout "${TOPE:-60}" "$SDK/platform-tools/adb" -s "$SERIE" "$@"; }
# El log entero solo lo lee quien administra el repositorio; las anotaciones, todos.
anota() { printf '::%s::%s\n' "$1" "$(printf '%s' "$2" | sed 's/%/%25/g' | sed ':a;N;$!ba;s/\n/%0A/g')"; }
sin_resultado() { anota error "Sin resultado: $1. No se sabe si la app abre; hay que repetir la ejecución."; exit 4; }
trap '"$SDK/platform-tools/adb" -s "$SERIE" emu kill >/dev/null 2>&1; rm -rf "$DIR"' EXIT

caida() { adb logcat -d -b crash 2>/dev/null | grep -A14 "Process: $APP,"; }
# Por qué se ha ido, cuando no lo dice una excepción de Java: el motivo que apunta
# Android (desde la 11), los cierres de código nativo, y si faltaba memoria.
rastro() {
  adb shell dumpsys activity exit-info "$APP" 2>/dev/null | tr -d '\r' | grep -E 'reason=|description=' | sed 's/^ *//' | head -8
  adb logcat -d -b crash 2>/dev/null | grep -vE '^-+ beginning' | tail -30 | cut -c1-200
  adb logcat -d -b events 2>/dev/null | grep -E 'am_(proc_died|kill|crash|anr|low_memory)' | tail -10 | cut -c1-200
  adb logcat -d 2>/dev/null | grep -E 'lowmemorykiller|lmkd|chromium.*(FATAL|ERROR|crash)|WebViewChromium|cr_ChildProcess' | tail -12 | cut -c1-220
  adb shell cat /proc/meminfo 2>/dev/null | tr -d '\r' | head -3 | tr -s ' ' | paste -sd' '
}
abierta() { [ -n "$(adb shell pidof "$APP" 2>/dev/null | tr -d '\r')" ]; }
# Solo la lista de trabajos: más abajo, Android trae un historial con los de antes.
programado() { adb shell dumpsys jobscheduler "$APP" 2>/dev/null | grep -qE "JOB #[^ ]*/$TRABAJO:.*VigiaTrabajo"; }
sigue() { # qué se estaba haciendo
  local c
  if c="$(caida)"; then anota error "LA APP SE CIERRA $1."$'\n'"$c"; exit 1; fi
  # Un `adb` que falla también da vacío: se mira dos veces antes de decir nada.
  abierta || { sleep "$PAUSA"; abierta; } || { anota error "La app ya no está en marcha $1."$'\n'"$(rastro)"; exit 1; }
}
# Los nodos de la app que hay en pantalla, uno por línea, en "$DIR/ve".
lee() {
  adb shell rm -f /data/local/tmp/ve.xml
  adb shell uiautomator dump /data/local/tmp/ve.xml >/dev/null 2>&1
  adb shell cat /data/local/tmp/ve.xml 2>/dev/null | tr -d '\r' | sed 's/></>\n</g' | grep "package=\"$APP\"" >"$DIR/ve"
}
textos() { grep -oE ' (text|content-desc)="[^"]+"' "$DIR/ve" | sed 's/^[^"]*"//; s/"$//' | sort -u; }
resumen() { textos | head -12 | paste -sd'|' | cut -c1-300; }
# Una pantalla de Panal tiene más de diez textos; una vacía, como mucho el título de
# la página. El aviso de «no puede abrirse» solo vale donde el navegador es antiguo.
hay_pantalla() {
  local n
  n="$(textos | wc -l)"
  if [ "$MODERNO" = si ]; then
    [ "$n" -ge 5 ] && ! textos | grep -q 'Panal no puede abrirse'
  else
    [ "$n" -ge 5 ] || textos | grep -q WebView
  fi
}
se_ve() { # qué se estaba haciendo
  local algo=no
  for _ in 1 2 3 4 5 6; do
    lee && algo=si
    hay_pantalla && return 0
    sleep "$((PAUSA / 2))"
  done
  sigue "$1"
  [ "$algo" = si ] || sin_resultado "no se ha podido leer la pantalla $1"
  anota error "LA PANTALLA SALE VACÍA $1: la app sigue abierta, pero no enseña nada. Lo que se lee: «$(resumen)»."
  exit 1
}
toca() { # el texto de una pestaña; si sale más de una vez, la de más abajo
  local x1 y1 x2 y2
  read -r x1 y1 x2 y2 < <(grep -E " (text|content-desc)=\"$1\"" "$DIR/ve" | sed -nE 's/.*bounds="\[([0-9]+),([0-9]+)\]\[([0-9]+),([0-9]+)\]".*/\1 \2 \3 \4/p' | sort -k2 -n | tail -1)
  [ -n "${y2:-}" ] || return 1
  adb shell input tap "$(((x1 + x2) / 2))" "$(((y1 + y2) / 2))"
}
espera() { # lo que se tiene que leer (regex) [lo que ya no] [baja: desplazar si no sale]
  local i
  for i in $(seq 12); do
    lee
    textos | grep -qE "$1" && { [ -z "${2:-}" ] || ! textos | grep -qE "$2"; } && return 0
    [ "${3:-}" != baja ] || [ "$i" -lt 3 ] || adb shell input swipe 360 1100 360 500 300
    sleep "$((PAUSA / 3))"
  done
  return 1
}
# El PIN de esta prueba. Las teclas no se mueven entre una y otra: se lee una vez.
marca_pin() {
  local c
  # Entre una lectura y otra, el navegador puede dar la página sin sus textos.
  espera '^9$' || return 1
  for c in 1 3 5 7 9 2; do toca "$c" || return 1; done
}
no_avanza() { # qué se ha quedado a medias
  sigue "$1"
  # Las 12 palabras de la wallet de prueba no se escriben en ningún registro.
  textos | grep -q 'written them down' && : >"$DIR/ve"
  anota error "La app se queda parada $1. Lo que se lee: «$(resumen)»."$'\n'"$(rastro)"
  exit 1
}
# Lo que hace una persona la primera vez. Hasta que no hay wallet, la bienvenida
# tapa las pestañas: un toque ahí cae en ella.
crea_wallet() {
  espera '^Create a wallet$' && toca 'Create a wallet' || no_avanza 'en la bienvenida'
  espera '^9$' '^Create a wallet$' && marca_pin || no_avanza 'al poner el PIN'
  espera '^Again' && marca_pin || no_avanza 'al repetir el PIN'
  espera '^I have written them down$' '' baja && toca 'I have written them down' || no_avanza 'al crear la wallet'
  espera '^Balance$' 'written them down|^Again' || no_avanza 'después de crear la wallet'
}
# Copiar y luego instalar, y no `adb install`: con el sistema recién arrancado, en
# algunas versiones se queda esperando para siempre. Por si acaso, dos intentos.
instala() {
  local r=''
  for _ in 1 2; do
    TOPE=60 adb push "$1" /data/local/tmp/prueba.apk >/dev/null 2>&1
    r="$(TOPE=150 adb shell pm install -r -t /data/local/tmp/prueba.apk 2>&1 | tr -d '\r')"
    case "$r" in *Success* | *INSTALL_*) break ;; esac
    sleep "$PAUSA"
  done
  printf '%s' "${r:-sin respuesta en dos intentos}"
}
abre() { TOPE=120 adb shell am start -W -n "$APP/lat.panal.app.MainActivity" | tr -d '\r' | grep -E 'Status|TotalTime|Error'; }

arranca() {
  "$SDK/emulator/emulator" -avd abre -port 5580 -no-window -no-audio -no-boot-anim -no-snapshot \
    -gpu swiftshader_indirect -no-metrics >"$DIR/emulador.log" 2>&1 &
  local i
  for i in $(seq 60); do
    [ "$(TOPE=10 adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ] &&
      TOPE=10 adb shell service check package 2>/dev/null | grep -q ': found' && return 0
    sleep "$((PAUSA / 2))"
  done
  tail -5 "$DIR/emulador.log"
  "$SDK/platform-tools/adb" -s "$SERIE" emu kill >/dev/null 2>&1
  sleep "$PAUSA"
  return 1
}

test -s "$APK" || sin_resultado "no está $APK"
(yes || true) 2>/dev/null | "$SDK/cmdline-tools/latest/bin/sdkmanager" --sdk_root="$SDK" emulator platform-tools "$IMAGEN" >"$DIR/sdk.log" 2>&1 ||
  { tail -5 "$DIR/sdk.log"; sin_resultado 'no se ha podido bajar Android'; }
"$SDK/cmdline-tools/latest/bin/avdmanager" create avd -n abre -k "$IMAGEN" -p "$DIR/abre.avd" --force <<<no >"$DIR/avd.log" 2>&1 ||
  { tail -5 "$DIR/avd.log"; sin_resultado 'no se ha podido preparar Android'; }
printf 'hw.ramSize=3072\nhw.lcd.width=720\nhw.lcd.height=1560\nhw.lcd.density=280\n' >>"$DIR/abre.avd/config.ini"
arranca || arranca || sin_resultado 'Android no ha arrancado en dos intentos'
ANDROID="$(adb shell getprop ro.build.version.release | tr -d '\r')"
echo "Android $ANDROID en marcha"
# Que no intente comprobar con Google lo que se instala por cable: aquí no hay Google.
adb shell settings put global verifier_verify_adb_installs 0
sleep "$PAUSA"

INSTALADO="$(instala "$APK")"
case "$INSTALADO" in
  *Success*) echo 'instalada' ;;
  *INSTALL_*) anota error "Android $ANDROID no deja instalar el APK: $(printf '%s' "$INSTALADO" | tail -1)"; exit 1 ;;
  *) sin_resultado "no se ha llegado a instalar ($(printf '%s' "$INSTALADO" | tail -1))" ;;
esac
# Desde Android 13 los avisos se piden; antes, este permiso no existe.
permiso() { [ "$API" -lt 33 ] || adb shell pm grant "$APP" android.permission.POST_NOTIFICATIONS; }
permiso

if [ -n "${PRUEBAS:-}" ]; then
  INSTALADO="$(instala "$PRUEBAS")"
  case "$INSTALADO" in *Success*) ;; *) sin_resultado "no se han podido instalar las pruebas de los avisos ($(printf '%s' "$INSTALADO" | tail -1))" ;; esac
  DICE="$(TOPE=240 adb shell am instrument -w -e class lat.panal.app.VigiaEnElTelefonoTest "$APP.test/androidx.test.runner.AndroidJUnitRunner" 2>&1 | tr -d '\r')"
  case "$DICE" in
    *'OK ('*) echo "los avisos, bien: $(printf '%s' "$DICE" | grep -o 'OK (.*')" ;;
    *) anota error "Android $ANDROID no acepta los avisos."$'\n'"$(printf '%s' "$DICE" | head -30)"; exit 1 ;;
  esac
  # Como recién instalada para lo que viene.
  adb shell pm clear "$APP" >/dev/null
  permiso
fi

NAVEGADOR="$(adb shell dumpsys package com.android.webview 2>/dev/null | tr -d '\r' | sed -n 's/.*versionName=\([0-9]*\).*/\1/p' | sort -n | tail -1)"
[ -n "$NAVEGADOR" ] || sin_resultado 'no se sabe qué navegador trae este Android'
MODERNO=no; [ "$NAVEGADOR" -ge "$CHROME" ] && MODERNO=si
echo "navegador $NAVEGADOR (la app necesita el $CHROME)"
adb logcat -b all -c

# 1. Se abre, y la página llega a hacer su trabajo: programar el vigía es de lo
#    primero que pide.
abre
listo=no
for i in $(seq 18); do
  sleep "$PAUSA"
  sigue 'al abrirla'
  programado && { listo=si; break; }
  [ "$MODERNO" = no ] && [ "$i" -ge 5 ] && { listo=antiguo; break; }
done
[ "$listo" != no ] || { anota error 'La app abre, pero la página no ha llegado a programar los avisos con la app cerrada.'; exit 1; }
sleep "$PAUSA"; sleep "$PAUSA"
sigue 'poco después de abrirla'
echo "abre; ¿la página funciona?: $listo"
se_ve 'al abrirla'
VISTO="$(resumen)"
echo "se ve: $VISTO"
# Crear una wallet, con el chip seguro de verdad, y cambiar de pestaña: ahí se suelta
# lo de la pantalla de antes, y un error al soltarlo deja la app vacía.
if [ "$listo" = si ]; then
  crea_wallet
  echo 'la wallet y su PIN, bien'
  textos >"$DIR/antes"
  toca Market || no_avanza 'al buscar la pestaña del mercado'
  nuevos=0
  for _ in 1 2 3 4 5 6; do
    sleep "$((PAUSA / 2))"
    lee
    nuevos="$(textos | comm -13 "$DIR/antes" - | wc -l)"
    [ "$nuevos" -ge 3 ] && break
  done
  se_ve 'al cambiar de pestaña'
  [ "$nuevos" -ge 3 ] || { anota error "La app no cambia de pestaña: se toca el mercado y se sigue leyendo «$(resumen)»."; exit 1; }
  echo "la pestaña del mercado, bien: $(resumen)"
fi

# 2. En el fondo, un pase del vigía.
adb shell input keyevent KEYCODE_HOME
sleep "$PAUSA"
if [ "$listo" = si ]; then
  PASE="$(adb shell cmd jobscheduler run -f "$APP" "$TRABAJO" 2>&1 | tr -d '\r')"
  case "$PASE" in *Running*) ;; *) sin_resultado "no se ha podido lanzar el pase de los avisos ($PASE)" ;; esac
  sleep "$PAUSA"; sleep "$PAUSA"
  sigue 'al mirar los avisos en segundo plano'
  echo 'el pase de los avisos, bien'
fi

# 3. Cerrada del todo y abierta otra vez, ya con lo que guardó la primera.
adb shell am force-stop "$APP"
abre
sleep "$PAUSA"; sleep "$PAUSA"
sigue 'al abrirla por segunda vez'
se_ve 'al abrirla por segunda vez'
if [ "$listo" = si ]; then
  espera 'Forgot your PIN' && marca_pin || no_avanza 'al pedir el PIN'
  espera '^Balance$' 'Forgot your PIN' || no_avanza 'al desbloquear la wallet'
  echo 'el PIN la desbloquea'
fi
echo 'la segunda vez, bien'

# 3 bis. Sin navegador interno: la app lo tiene que decir, no cerrarse. Solo donde
#    están las otras pruebas: el APK que se publica ya ha pasado por aquí.
if [ -n "${PRUEBAS:-}" ]; then
  adb shell am force-stop "$APP"
  adb shell pm disable-user --user 0 com.android.webview
  sleep "$PAUSA"
  abre
  sleep "$PAUSA"
  sigue 'sin navegador interno'
  for _ in 1 2 3; do lee; textos | grep -q WebView && break; hay_pantalla && break; sleep "$PAUSA"; done
  textos | grep -q WebView || hay_pantalla || { anota error "Sin navegador interno, la app no explica qué falta. Lo que se lee: «$(resumen)»."; exit 1; }
  adb shell am force-stop "$APP"
  adb shell pm enable com.android.webview
  sleep "$PAUSA"
  abre
  sleep "$PAUSA"; sleep "$PAUSA"
  sigue 'al recuperar el navegador interno'
  se_ve 'al recuperar el navegador interno'
  echo 'sin navegador interno, bien'
fi

# 4. Y que esta prueba sepa ver un cierre: se le provoca uno. Por su número y no
#    por su nombre: el navegador de dentro es otro proceso con el mismo nombre de
#    paquete, y Android podía cerrar ese.
#    `am crash` existe desde Android 8.
PID="$(adb shell pidof "$APP" | tr -d '\r')"
[ "$API" -lt 26 ] || adb shell am crash "$PID"
sleep "$PAUSA"
[ "$API" -lt 26 ] || caida >/dev/null || {
  anota warning "Lo que había en el registro de cierres (la app era el proceso $PID; ahora: $(adb shell pidof "$APP" | tr -d '\r')):"$'\n'"$(adb logcat -d -b crash 2>&1 | tail -25)"
  sin_resultado 'se ha provocado un cierre y la prueba no lo ha visto'
}

if [ "$listo" = si ]; then
  anota notice "La app abre en Android $ANDROID, se ve, crea una wallet, cambia de pestaña y se desbloquea al volver a abrirla, con un pase de los avisos en segundo plano. Se lee: «$VISTO»."
else
  anota notice "La app abre en Android $ANDROID y sigue abierta, dos veces. El navegador de este sistema es el $NAVEGADOR y la app necesita el $CHROME: aquí no se prueba la página. Se lee: «$VISTO»."
fi
