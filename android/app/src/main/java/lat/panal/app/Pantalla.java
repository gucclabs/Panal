package lat.panal.app;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.os.Build;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Tapar la pantalla mientras hay un secreto a la vista: las palabras, una clave o
 * el PIN que se está marcando.
 *
 * POR QUÉ HACE FALTA BAJAR A JAVA. Las doce palabras son la wallet: quien las
 * tenga puede vaciarla desde cualquier sitio, sin el teléfono y sin el PIN. La
 * app ya evitaba mandarlas al portapapeles y no ofrece botón de copiar, pero
 * eso no sirve de nada si una captura de pantalla se las lleva igual — y una
 * captura no se queda en el teléfono: acaba en la galería, y la galería suele
 * estar sincronizada con la nube. Desde el WebView no hay forma de impedirlo:
 * la decisión la toma el sistema de ventanas de Android, no la página.
 *
 * `FLAG_SECURE` es esa decisión. Con la bandera puesta, Android:
 *
 *   · descarta la captura de pantalla y avisa de que la app no la permite,
 *   · deja en negro la grabación de pantalla y la proyección a otra pantalla,
 *   · y —esto es lo que casi nadie tiene en cuenta— tapa también la miniatura
 *     de la lista de apps recientes, donde la semilla se quedaría visible
 *     mucho después de haber salido de esa pantalla.
 *
 * Y a la vez el teclado deja de aprender lo que se escribe y el asistente de
 * recibir el texto de la pantalla: eso es cosa del navegador de dentro
 * (`PaginaWebView.java`).
 *
 * SE ENCIENDE Y SE APAGA, no va puesta siempre. Una app que no deja hacer
 * capturas en ningún sitio impide contar lo que pasa: un recibo, un error, una
 * conversación con un agente. La bandera solo cubre los segundos en los que
 * hay un secreto delante, y quien la enciende es `lib/pantalla.ts`.
 *
 * `runOnUiThread` no es precaución de más: Capacitor atiende las llamadas de
 * los plugins fuera del hilo de interfaz, y tocar la ventana desde otro hilo
 * revienta con `CalledFromWrongThreadException`.
 */
@CapacitorPlugin(name = "Pantalla")
public class Pantalla extends Plugin {

    @PluginMethod
    public void proteger(PluginCall call) {
        cambiar(true);
        call.resolve();
    }

    @PluginMethod
    public void desproteger(PluginCall call) {
        cambiar(false);
        call.resolve();
    }

    /**
     * Se llama tras importar una wallet, si las palabras se pegaron: seguían en el
     * portapapeles, donde las lee la primera app que se abra.
     */
    @PluginMethod
    public void vaciarPortapapeles(PluginCall call) {
        vaciar(getContext());
        call.resolve();
    }

    static void vaciar(Context c) {
        ClipboardManager portapapeles = (ClipboardManager) c.getSystemService(Context.CLIPBOARD_SERVICE);
        if (portapapeles == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            portapapeles.clearPrimaryClip();
        } else {
            portapapeles.setPrimaryClip(ClipData.newPlainText("", ""));
        }
    }

    private void cambiar(boolean protegida) {
        MainActivity actividad = (MainActivity) getActivity();
        if (actividad != null) actividad.runOnUiThread(() -> actividad.secreto(protegida));
    }
}
