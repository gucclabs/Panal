package lat.panal.app;

import android.content.pm.ApplicationInfo;
import android.os.Build;
import android.os.Bundle;
import android.webkit.WebView;

import androidx.activity.OnBackPressedCallback;

import com.getcapacitor.BridgeActivity;

/**
 * Panal para Android.
 *
 * El botón ATRÁS, el registro de los plugins propios (la pantalla que se
 * tapa con la semilla a la vista, el chip seguro, la huella, el reloj y el
 * vigía de los avisos) y lo
 * que la app no deja ver desde fuera: ni la depuración del WebView ni su foto
 * en «Recientes».
 *
 * Lo del botón atrás: Capacitor no lo conecta con la historia de la web, así
 * que sin esto atrás cierra la app entera desde cualquier pantalla —estés en
 * la ficha de un agente o a mitad de contratar—, que es la diferencia entre
 * una app y un acceso directo.
 *
 * Se resuelve en Java y no con el plugin `@capacitor/app` a propósito: la app
 * carga panal.lat como web remota, y depender de que el puente de JavaScript
 * llegue hasta allí es una pieza más que puede no estar. El WebView sabe si
 * puede retroceder sin preguntarle a nadie.
 */
public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // ANTES de `super.onCreate`: el puente de Capacitor se monta ahí
        // dentro, y un plugin registrado después no existe para la página.
        registerPlugin(Pantalla.class);
        registerPlugin(SecureKey.class);
        registerPlugin(Huella.class);
        registerPlugin(Reloj.class);
        registerPlugin(Vigia.class);
        // Los que solo lleva una de las dos apps: en el APK directo, el
        // actualizador; en la de Google Play, ninguno (`src/<canal>/`).
        PluginsDelCanal.registrar(this);

        super.onCreate(savedInstanceState);

        // Sin puente no hay navegador interno (Android System WebView desactivado,
        // sin instalar o actualizándose). Capacitor ya ha puesto la pantalla que lo
        // explica (`layout/no_webview.xml`); cualquier llamada a `WebView` de aquí
        // abajo lanzaría, y la app se cerraría sin decir nada.
        if (getBridge() == null) return;

        // Depuración remota del WebView: SOLO en las compilaciones de depuración.
        //
        // Antes iba siempre, también en el APK publicado, para poder ver la
        // consola de una pantalla en negro con `chrome://inspect`. Pero en una
        // app que guarda una wallet eso es una puerta: con el teléfono por USB
        // y la depuración de Android activada, cualquiera abre las DevTools
        // dentro de la app y ejecuta lo que quiera con el llavero abierto. La
        // pantalla en negro se diagnostica con una compilación de depuración;
        // la de la gente no se deja inspeccionar.
        boolean depurable = (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        WebView.setWebContentsDebuggingEnabled(depurable);

        // La foto de la app en «Recientes». Android la saca al salir y la
        // guarda en disco: con ella se veían el saldo, un encargo o una
        // conversación a quien cogiera el teléfono, sin abrir la app ni pasar
        // por el PIN. Desde Android 13 se puede pedir que no la saque, y sale
        // la app en blanco. En los anteriores solo queda `FLAG_SECURE`, que
        // prohíbe también las capturas de pantalla: ese va solo con la semilla
        // a la vista (`Pantalla.java`).
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            setRecentsScreenshotEnabled(false);
        }

        // El dispatcher y no `onBackPressed()`: ese está desaprobado y con el
        // gesto predictivo de Android moderno deja de llamarse.
        getOnBackPressedDispatcher()
            .addCallback(
                this,
                new OnBackPressedCallback(true) {
                    @Override
                    public void handleOnBackPressed() {
                        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                        if (webView != null && webView.canGoBack()) {
                            webView.goBack();
                            return;
                        }
                        // Nada atrás en la web: que atrás haga lo de siempre y
                        // salga de la app. Se desactiva esta callback para no
                        // interceptar la nuestra propia y quedarnos en bucle.
                        setEnabled(false);
                        getOnBackPressedDispatcher().onBackPressed();
                    }
                }
            );
    }
}
