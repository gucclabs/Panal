package lat.panal.app;

import android.content.Intent;
import android.net.Uri;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Los enlaces `panal://trato/…`: abrir en la app un trato que llegó al
 * navegador del teléfono (`movil/src/lib/enlaceDeTrato.ts`).
 *
 * La web ofrece «Abrir en la app» en la página de un trato. Con la app
 * cerrada el enlace llega en el intent con el que arranca (`inicial`); con la
 * app ya abierta, en uno nuevo (`enlace`), porque la actividad es
 * `singleTask` y Android no crea otra.
 *
 * Aquí solo pasan los de un trato. Antes también llegaba `panal://wc?uri=…`,
 * con el que panal.lat se conectaba a esta app como wallet por WalletConnect;
 * eso se quitó, y un enlace que no es de un trato ni se le pasa a la página.
 *
 * No se usa el plugin `@capacitor/app`, que lo trae hecho, porque además se
 * queda con el botón ATRÁS, y ése lo lleva `MainActivity` a propósito.
 *
 * Solo en el APK directo: en la app de Google Play no hay pagos, así que
 * tampoco se abren tratos desde fuera.
 */
@CapacitorPlugin(name = "Enlaces")
public class Enlaces extends Plugin {

    private static final String ESQUEMA = "panal";
    private static final String DE_UN_TRATO = "trato";

    /** El enlace con el que se abrió la app, una sola vez: después ya no es nuevo. */
    @PluginMethod
    public void inicial(PluginCall call) {
        JSObject r = new JSObject();
        Intent intent = getActivity() != null ? getActivity().getIntent() : null;
        String url = enlaceDe(intent);
        if (url != null) {
            r.put("url", url);
            // Gastado: si la actividad se recrea (girar la pantalla, volver de
            // segundo plano), el mismo intent no debe volver a abrir el trato.
            intent.setData(null);
        }
        call.resolve(r);
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        String url = enlaceDe(intent);
        if (url == null) return;
        JSObject r = new JSObject();
        r.put("url", url);
        // `true`: si la página todavía no escucha, se le guarda para cuando lo haga.
        notifyListeners("enlace", r, true);
    }

    /** Solo `panal://trato/…`; cualquier otro enlace se queda aquí. */
    private static String enlaceDe(Intent intent) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction())) return null;
        Uri datos = intent.getData();
        if (datos == null || !ESQUEMA.equals(datos.getScheme()) || !DE_UN_TRATO.equals(datos.getHost())) return null;
        return datos.toString();
    }
}
