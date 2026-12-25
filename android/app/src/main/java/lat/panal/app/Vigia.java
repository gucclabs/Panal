package lat.panal.app;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Logger;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * El vigía: los avisos con la app cerrada. Esta es la parte que habla con la
 * página (`movil/src/lib/vigia.ts`): recibe qué mirar y qué se ha visto ya, y
 * dice a dónde llevaba el aviso que se tocó. El trabajo lo hace `VigiaPase`, a la
 * hora que quiera Android (`VigiaTrabajo`).
 *
 * Lo que se guarda —la dirección que se mira, las palabras y lo ya contado— se
 * queda en el almacenamiento privado de la app. Ni claves ni textos de encargos.
 */
@CapacitorPlugin(name = "Vigia")
public class Vigia extends Plugin {

    static final String ACCION = "lat.panal.app.AVISO";
    static final String RUTA = "lat.panal.app.ruta";

    /** Con la app delante no se avisa: se está viendo. */
    static volatile boolean aLaVista = false;

    /** Aparte del hilo de los plugins, que atiende también al llavero. */
    private final ExecutorService hilo = Executors.newSingleThreadExecutor();

    private String ruta = null;

    /**
     * Lo que lance un plugin, Capacitor lo convierte en cerrar la app. Aquí no:
     * si el vigía falla, no hay avisos con la app cerrada, y la app sigue.
     */
    private static void sinCerrar(PluginCall call, Runnable que) {
        try {
            que.run();
        } catch (RuntimeException e) {
            Logger.error("Vigia", "el vigía ha fallado", e);
            call.reject("el vigía ha fallado", "VIGIA");
        }
    }

    @Override
    public void load() {
        recoger(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (recoger(intent)) notifyListeners("ruta", new JSObject());
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        aLaVista = true;
    }

    @Override
    protected void handleOnPause() {
        super.handleOnPause();
        aLaVista = false;
    }

    @Override
    protected void handleOnDestroy() {
        aLaVista = false;
        hilo.shutdownNow();
        super.handleOnDestroy();
    }

    /** La ruta de un aviso tocado. Se usa una vez: girar la pantalla no vuelve a llevar allí. */
    private boolean recoger(Intent intent) {
        if (intent == null || !ACCION.equals(intent.getAction())) return false;
        // Volver desde «Recientes» trae la orden con la que se abrió hace días.
        boolean deRecientes = (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0;
        String r = intent.getStringExtra(RUTA);
        intent.removeExtra(RUTA);
        if (r == null || deRecientes) return false;
        ruta = r;
        return true;
    }

    @PluginMethod
    public void ruta(PluginCall call) {
        sinCerrar(call, () -> {
            JSObject r = new JSObject();
            // La página comprueba que sea una de las suyas antes de ir (`rutaDeAviso`).
            if (ruta != null) r.put("ruta", ruta);
            ruta = null;
            call.resolve(r);
        });
    }

    @PluginMethod
    public void configurar(PluginCall call) {
        sinCerrar(call, () -> preparar(call));
    }

    private void preparar(PluginCall call) {
        String texto = call.getString("config", "");
        JSONObject config;
        try {
            config = new JSONObject(texto == null ? "" : texto);
        } catch (JSONException e) {
            call.reject("configuración no válida", "CONFIG");
            return;
        }
        Context c = getContext();
        VigiaPase.guardado(c).edit().putString(VigiaPase.CONFIG, texto).apply();
        JSONObject canales = config.optJSONObject("canales");
        if (canales != null) VigiaPase.crearCanales(c, canales);
        // Sin nada que mirar, que Android no despierte a nadie.
        JSONObject clases = config.optJSONObject("clases");
        boolean algo = false;
        for (String clase : VigiaPase.CLASES) algo |= clases != null && clases.optBoolean(clase);
        if (config.optBoolean("cerrada") && algo) VigiaTrabajo.programar(c);
        else VigiaTrabajo.quitar(c);
        call.resolve();
    }

    /** Lo que ya enseñó la campana. `completo`: era todo lo que había de esa wallet. */
    @PluginMethod
    public void visto(PluginCall call) {
        sinCerrar(call, () -> {
            JSArray ids = call.getArray("ids", new JSArray());
            List<String> lista = new ArrayList<>();
            for (int i = 0; ids != null && i < ids.length(); i++) lista.add(ids.optString(i));
            boolean completo = Boolean.TRUE.equals(call.getBoolean("completo", false));
            VigiaPase.apuntar(getContext(), lista, completo ? call.getString("de", "") : null);
            call.resolve();
        });
    }

    @PluginMethod
    public void avisados(PluginCall call) {
        sinCerrar(call, () -> {
            JSArray ids = new JSArray();
            for (String n : VigiaPase.puestos(getContext())) ids.put(Integer.parseInt(n));
            JSObject r = new JSObject();
            r.put("ids", ids);
            call.resolve(r);
        });
    }

    @PluginMethod
    public void anuncios(PluginCall call) {
        Context c = getContext();
        // Dos veces: una por si el hilo ya está cerrado y otra por lo que pase dentro de él.
        sinCerrar(call, () ->
            hilo.execute(() ->
                sinCerrar(call, () -> {
                    String texto;
                    try {
                        texto = VigiaPase.traerAnuncios(c);
                    } catch (IOException | JSONException e) {
                        texto = VigiaPase.copiaDeAnuncios(c);
                    }
                    if (texto == null) {
                        call.reject("no han llegado los anuncios", "RED");
                        return;
                    }
                    JSObject r = new JSObject();
                    r.put("texto", texto);
                    call.resolve(r);
                })
            )
        );
    }

    /** Los ajustes de Android de los avisos de esta app. */
    @PluginMethod
    public void ajustes(PluginCall call) {
        sinCerrar(call, () -> abrirAjustes(call));
    }

    private void abrirAjustes(PluginCall call) {
        Context c = getContext();
        Intent i = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, c.getPackageName())
            : new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", c.getPackageName(), null));
        c.startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        call.resolve();
    }
}
