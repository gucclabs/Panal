package lat.panal.app;

import android.os.SystemClock;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Un reloj que no se puede adelantar desde los ajustes.
 *
 * Las esperas tras fallar el PIN del llavero (`movil/src/lib/llavero.ts`) se
 * medían con la hora del teléfono. Esa hora la cambia cualquiera en Ajustes,
 * sin root: adelantarla una hora se saltaba una espera de una hora, y así cada
 * vez. Esto da lo que no se toca desde fuera: `desdeArranque`, los
 * milisegundos desde que se encendió el teléfono, contando el tiempo dormido
 * (`elapsedRealtime`). Solo avanza, y sin root no se cambia.
 *
 * Reiniciar lo pone a cero, y por eso no sirve para saltarse nada: tras un
 * reinicio solo cuenta lo que lleva encendido (ver `faltaParaProbar` en
 * `llavero.ts`). No se usa el contador de arranques (`BOOT_COUNT`): ese se
 * cambia con `adb` y fingiría un reinicio.
 */
@CapacitorPlugin(name = "Reloj")
public class Reloj extends Plugin {

    @PluginMethod
    public void leer(PluginCall call) {
        JSObject r = new JSObject();
        r.put("desdeArranque", SystemClock.elapsedRealtime());
        call.resolve(r);
    }
}
