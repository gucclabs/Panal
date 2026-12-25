#!/usr/bin/env bash
# Abre un APK en un Android de verdad y dice si la app se queda abierta.
#
#   API=35 android/abre-apk.sh panal-apk-v2.70.1.apk
#   API=24 PRUEBAS=app-directa-prueba-androidTest.apk android/abre-apk.sh app-directa-prueba.apk
#
# Compilar y pasar las pruebas no dice si la app ABRE. Hay cosas que solo
# comprueba el sistema cuando la app está en marcha —un permiso que Android pide
# desde cierta versión, un servicio mal declarado—, y su respuesta es cerrarla.
# Aquí se instala el APK de cero, se abre, se manda al fondo, se le hace dar un pase al
# vigía de los avisos y se vuelve a abrir. Con `PRUEBAS`, además, se usa como el
# primer día: crear una wallet, pasar por las pestañas y desbloquearla, y se mira
# que las protecciones estén puestas (`ProteccionEnElTelefonoTest`).
#
# Y se mira LO QUE SE VE. Seguir abierta no basta: la 2.70.1 seguía abierta, y hasta
# programaba los avisos, con la pantalla vacía. Se leen los textos como los leería
# un lector de pantalla, y tienen que estar.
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

YO="$0"
ARGUMENTOS=("$@")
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
# Cómo dibuja el Android simulado, sin tarjeta gráfica. Ver `se_cayo`.
GPU="${GPU:-swiftshader_indirect}"
INTENTO="${INTENTO:-1}"
export ANDROID_AVD_HOME="$DIR"

adb() { timeout "${TOPE:-60}" "$SDK/platform-tools/adb" -s "$SERIE" "$@"; }
# El log entero solo lo lee quien administra el repositorio; las anotaciones, todos.
anota() { printf '::%s::%s\n' "$1" "$(printf '%s' "$2" | sed 's/%/%25/g' | sed ':a;N;$!ba;s/\n/%0A/g')"; }
sin_resultado() { anota error "Sin resultado: $1. No se sabe si la app abre; hay que repetir la ejecución."; exit 4; }
limpia() { "$SDK/platform-tools/adb" -s "$SERIE" emu kill >/dev/null 2>&1; rm -rf "$DIR"; }
trap limpia EXIT
# A veces el que se cae es el Android simulado entero, y desde fuera se parece a que
# la app haya desaparecido. No es culpa de la app: se repite de cero, una vez,
# dibujando de otra forma.
contesta() { [ "$(adb shell echo vivo 2>/dev/null | tr -d '\r')" = vivo ] || { sleep "$PAUSA"; [ "$(adb shell echo vivo 2>/dev/null | tr -d '\r')" = vivo ]; }; }
se_cayo() { # qué se estaba haciendo
  local dice
  dice="$(tail -12 "$DIR/emulador.log" 2>/dev/null | cut -c1-300)"
  [ "$INTENTO" = 1 ] || sin_resultado "el Android simulado se ha caído dos veces, la última $1 ($dice)"
  anota warning "El Android simulado se ha caído entero $1. Se repite de cero."$'\n'"$dice"
  limpia
  sleep "$PAUSA"
  INTENTO=2 GPU=swangle_indirect exec "$YO" "${ARGUMENTOS[@]}"
}

caida() { adb logcat -d -b crash 2>/dev/null | grep -A14 "Process: $APP,"; }
# Por qué se ha ido, cuando no lo dice una excepción de Java: el motivo que apunta
# Android (desde la 11), los cierres de código nativo, y si faltaba memoria.
rastro() {
  adb shell dumpsys activity exit-info "$APP" 2>/dev/null | tr -d '\r' | grep -E 'reason=|description=' | sed 's/^ *//' | head -8
  adb logcat -d -b crash 2>/dev/null | grep -E ">>> |signal |Abort message| #0[0-9] " | tail -15 | cut -c1-200
  adb logcat -d -b events 2>/dev/null | grep -E 'am_(proc_died|kill|crash|anr|low_memory)' | tail -10 | cut -c1-200
  adb logcat -d 2>/dev/null | grep -E 'lowmemorykiller|lmkd|chromium.*(FATAL|ERROR|crash)|WebViewChromium|cr_ChildProcess|TestRunner: (started|finished)' | tail -16 | cut -c1-220
  adb shell cat /proc/meminfo 2>/dev/null | tr -d '\r' | head -3 | tr -s ' ' | paste -sd' '
}
abierta() { [ -n "$(adb shell pidof "$APP" 2>/dev/null | tr -d '\r')" ]; }
# `… | grep -q` con `pipefail` a veces dice que no está lo que sí está: grep se va
# al encontrarlo y quien le escribía muere a medias. Aquí se lee entero y luego se
# busca.
hay() { grep -qE "$1" <<<"$2"; }
# Solo la lista de trabajos: más abajo, Android trae un historial con los de antes.
programado() { hay "JOB #[^ ]*/$TRABAJO:.*VigiaTrabajo" "$(adb shell dumpsys jobscheduler "$APP" 2>/dev/null)"; }
sigue() { # qué se estaba haciendo
  local c
  if c="$(caida)"; then anota error "LA APP SE CIERRA $1."$'\n'"$c"; exit 1; fi
  # Un `adb` que falla también da vacío: se mira dos veces antes de decir nada.
  abierta || { sleep "$PAUSA"; abierta; } || {
    contesta || se_cayo "$1"
    anota error "La app ya no está en marcha $1."$'\n'"$(rastro)"; exit 1; }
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
  local t n
  t="$(textos)"
  n="$(grep -c . <<<"$t")"
  if [ "$MODERNO" = si ]; then
    [ "$n" -ge 5 ] && ! hay 'Panal no puede abrirse' "$t"
  else
    [ "$n" -ge 5 ] || hay WebView "$t"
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
desde_dentro() { # las pruebas de `app/src/androidTest` que tocan, y qué hacen
  local r
  r="$(TOPE=420 adb shell am instrument -w -e class "lat.panal.app.$1" "$APP.test/androidx.test.runner.AndroidJUnitRunner" 2>&1 | tr -d '\r')"
  case "$r" in
    *'OK ('*) echo "$2, bien: $(printf '%s' "$r" | grep -o 'OK (.*')" ;;
    *)
      contesta || se_cayo "$2"
      [ -n "$r" ] || sin_resultado "Android no ha contestado $2"
      anota error "Android $ANDROID: LA APP FALLA $2."$'\n'"$(printf '%s' "$r" | head -25)"$'\n'"$(caida)$(case "$r" in *'Process crashed'*) rastro ;; esac)"
      exit 1
      ;;
  esac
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
    -gpu "$GPU" -no-metrics >"$DIR/emulador.log" 2>&1 &
  local i
  for i in $(seq 60); do
    [ "$(TOPE=10 adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ] &&
      hay ': found' "$(TOPE=10 adb shell service check package 2>/dev/null)" && return 0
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
printf 'hw.ramSize=3072\nhw.lcd.width=720\nhw.lcd.height=1280\nhw.lcd.density=320\n' >>"$DIR/abre.avd/config.ini"
arranca || arranca || sin_resultado 'Android no ha arrancado en dos intentos'
ANDROID="$(adb shell getprop ro.build.version.release | tr -d '\r')"
echo "Android $ANDROID en marcha"
# Que no se apague la pantalla a mitad: con ella apagada no hay nada que leer.
adb shell svc power stayon true
adb shell settings put system screen_off_timeout 1800000
adb shell input keyevent KEYCODE_WAKEUP
adb shell wm dismiss-keyguard >/dev/null 2>&1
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
  desde_dentro VigiaEnElTelefonoTest 'con los avisos'
  desde_dentro ProteccionEnElTelefonoTest 'con las protecciones'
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
# El aviso de «copia hecha por otro» (`Original.java`). Con las pruebas, el APK lo
# firma quien compila y tiene que salir: lo mira `PaginaEnElTelefonoTest`. Sin ellas
# es el que se publica, y ahí sería decirle a todo el mundo que no se fíe del bueno.
if [ -z "${PRUEBAS:-}" ] && hay 'This copy is not from Panal' "$(textos)"; then
  anota error "Android $ANDROID: el APK que se iba a publicar dice que no es de Panal. La huella de \`Original.java\` no es la de la clave con la que va firmado."
  exit 1
fi
# Desde Android 12, con Panal delante no se ve ninguna ventana de otra app encima.
if [ "$API" -ge 31 ]; then
  VENTANA="$(adb shell dumpsys window windows 2>/dev/null | tr -d '\r' | awk -v a="$APP/lat.panal.app.MainActivity}:" '/Window #/ { v = index($0, a) } v')"
  case "$VENTANA" in
    *HIDE_NON_SYSTEM_OVERLAY_WINDOWS*) echo 'las ventanas de otras apps, fuera' ;;
    *pfl=*) anota error "Android $ANDROID deja que otra app ponga una ventana encima de Panal."; exit 1 ;;
    *) anota warning "Android $ANDROID no ha dicho si esconde las ventanas de otras apps." ;;
  esac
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
echo 'la segunda vez, bien'

# 4. Usarla como el primer día: crear una wallet con su PIN, pasar por las pestañas,
#    y desbloquearla al volver a abrirla. Lo hace la app desde dentro
#    (`PaginaEnElTelefonoTest`), así que solo con las pruebas.
if [ -n "${PRUEBAS:-}" ] && [ "$listo" = si ]; then
  adb shell pm clear "$APP" >/dev/null
  permiso
  desde_dentro PaginaEnElTelefonoTest#creaUnaWalletYPasaPorLasPestanas 'al crear una wallet y pasar por las pestañas'
  desde_dentro PaginaEnElTelefonoTest#alVolverAAbrirlaElPinLaDesbloquea 'al desbloquear la wallet'
fi

# 5. Sin navegador interno: la app lo tiene que decir, no cerrarse. Solo donde
#    están las otras pruebas: el APK que se publica ya ha pasado por aquí.
if [ -n "${PRUEBAS:-}" ]; then
  adb shell am force-stop "$APP"
  adb shell pm disable-user --user 0 com.android.webview
  sleep "$PAUSA"
  abre
  sleep "$PAUSA"
  sigue 'sin navegador interno'
  for _ in 1 2 3; do lee; hay WebView "$(textos)" && break; hay_pantalla && break; sleep "$PAUSA"; done
  hay WebView "$(textos)" || hay_pantalla || { anota error "Sin navegador interno, la app no explica qué falta. Lo que se lee: «$(resumen)»."; exit 1; }
  adb shell am force-stop "$APP"
  adb shell pm enable com.android.webview
  sleep "$PAUSA"
  abre
  sleep "$PAUSA"; sleep "$PAUSA"
  sigue 'al recuperar el navegador interno'
  se_ve 'al recuperar el navegador interno'
  echo 'sin navegador interno, bien'
fi

# 6. Y que esta prueba sepa ver un cierre: se le provoca uno. Por su número y no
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

REPETIDA=''; [ "$INTENTO" = 1 ] || REPETIDA=' Al segundo intento: en el primero se cayó el Android simulado, no la app.'
USADA=''; [ -z "${PRUEBAS:-}" ] || USADA=' Crea una wallet, pasa por las cinco pestañas, se desbloquea con el PIN y tiene puestas las protecciones.'
if [ "$listo" = si ]; then
  anota notice "La app abre en Android $ANDROID, y se ve: dos veces, y con un pase de los avisos en segundo plano.$USADA$REPETIDA Se lee: «$VISTO»."
else
  anota notice "La app abre en Android $ANDROID y sigue abierta, dos veces. El navegador de este sistema es el $NAVEGADOR y la app necesita el $CHROME: aquí no se prueba la página. Se lee: «$VISTO»."
fi
