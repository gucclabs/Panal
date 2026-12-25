#!/usr/bin/env bash
# Abre un APK en un Android de verdad y dice si la app se queda abierta.
#
#   android/abre-apk.sh panal-apk-v2.70.1.apk
#
# Compilar y pasar las pruebas no dice si la app ABRE. Hay cosas que solo
# comprueba el sistema cuando la app está en marcha —un permiso que Android pide
# desde cierta versión, un servicio mal declarado—, y su respuesta es cerrarla.
# Aquí se instala el APK de cero, se abre, se deja la página trabajar, se manda al
# fondo, se le hace dar un pase al vigía de los avisos y se vuelve a abrir.
#
# Android 14 porque es donde empiezan las reglas más estrictas para las tareas en
# segundo plano; las versiones siguientes las mantienen.
#
# Sale con 0 si la app sigue abierta, con 1 si se cierra o no se puede instalar, y
# con 4 si NO HAY RESULTADO (el Android no arrancó, o la prueba no ve lo que
# tiene que ver). Con 1 y con 4 no se publica nada: sin comprobar no es que esté
# bien. Con 4, se repite la ejecución.
#
# Hace falta aceleración (/dev/kvm): sin ella Android tarda horas y se da por
# colgado a sí mismo. Los runners de GitHub la traen.
set -uo pipefail

APK="${1:?falta el APK}"
APP="${2:-lat.panal.app}"
# El número del trabajo del vigía (`VigiaTrabajo.java`).
TRABAJO=4117
SDK="${ANDROID_HOME:?falta ANDROID_HOME}"
IMAGEN='system-images;android-34;default;x86_64'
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
abierta() { [ -n "$(adb shell pidof "$APP" 2>/dev/null | tr -d '\r')" ]; }
programado() { adb shell dumpsys jobscheduler "$APP" 2>/dev/null | grep -q 'VigiaTrabajo'; }
sigue() { # qué se estaba haciendo
  local c
  if c="$(caida)"; then anota error "LA APP SE CIERRA $1."$'\n'"$c"; exit 1; fi
  # Un `adb` que falla también da vacío: se mira dos veces antes de decir nada.
  abierta || { sleep "$PAUSA"; abierta; } || { anota error "La app ya no está en marcha $1, sin dejar rastro en el registro."; exit 1; }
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
echo no | "$SDK/cmdline-tools/latest/bin/avdmanager" create avd -n abre -k "$IMAGEN" -p "$DIR/abre.avd" --force >"$DIR/avd.log" 2>&1 ||
  { tail -5 "$DIR/avd.log"; sin_resultado 'no se ha podido preparar Android'; }
printf 'hw.ramSize=3072\nhw.lcd.width=720\nhw.lcd.height=1280\nhw.lcd.density=320\n' >>"$DIR/abre.avd/config.ini"
arranca || arranca || sin_resultado 'Android no ha arrancado en dos intentos'
ANDROID="$(adb shell getprop ro.build.version.release | tr -d '\r')"
echo "Android $ANDROID en marcha"

INSTALADO="$(TOPE=240 adb install -r "$APK" 2>&1)"
case "$INSTALADO" in
  *Success*) echo 'instalada' ;;
  *INSTALL_*) anota error "Android $ANDROID no deja instalar el APK: $(printf '%s' "$INSTALADO" | tail -1)"; exit 1 ;;
  *) sin_resultado "no se ha llegado a instalar ($(printf '%s' "$INSTALADO" | tail -1))" ;;
esac
adb shell pm grant "$APP" android.permission.POST_NOTIFICATIONS
adb logcat -b all -c

# 1. Se abre, y la página llega a hacer su trabajo: programar el vigía es de lo
#    primero que pide, y es la señal de que hay página y no una pantalla vacía.
abre
listo=no
for _ in $(seq 18); do
  sleep "$PAUSA"
  sigue 'al abrirla'
  programado && { listo=si; break; }
done
[ "$listo" = si ] || { anota error 'La app abre, pero la página no ha llegado a programar los avisos con la app cerrada.'; exit 1; }
sleep "$PAUSA"; sleep "$PAUSA"
sigue 'poco después de abrirla'
echo 'abre, y la página funciona'

# 2. En el fondo, un pase del vigía.
adb shell input keyevent KEYCODE_HOME
sleep "$PAUSA"
PASE="$(adb shell cmd jobscheduler run -f "$APP" "$TRABAJO" 2>&1 | tr -d '\r')"
case "$PASE" in *Running*) ;; *) sin_resultado "no se ha podido lanzar el pase de los avisos ($PASE)" ;; esac
sleep "$PAUSA"; sleep "$PAUSA"
sigue 'al mirar los avisos en segundo plano'
echo 'el pase de los avisos, bien'

# 3. Cerrada del todo y abierta otra vez, ya con lo que guardó la primera.
adb shell am force-stop "$APP"
abre
sleep "$PAUSA"; sleep "$PAUSA"
sigue 'al abrirla por segunda vez'
echo 'la segunda vez, bien'

# 4. Y que esta prueba sepa ver un cierre: se le provoca uno. Por su número y no
#    por su nombre: el navegador de dentro es otro proceso con el mismo nombre de
#    paquete, y Android podía cerrar ese.
PID="$(adb shell pidof "$APP" | tr -d '\r')"
adb shell am crash "$PID"
sleep "$PAUSA"
caida >/dev/null || {
  anota warning "Lo que había en el registro de cierres (la app era el proceso $PID; ahora: $(adb shell pidof "$APP" | tr -d '\r')):"$'\n'"$(adb logcat -d -b crash 2>&1 | tail -25)"
  sin_resultado 'se ha provocado un cierre y la prueba no lo ha visto'
}

anota notice "La app abre en Android $ANDROID y sigue abierta: dos veces, y con un pase de los avisos en segundo plano."
