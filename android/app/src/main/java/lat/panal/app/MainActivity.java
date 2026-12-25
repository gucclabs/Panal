package lat.panal.app;

import android.content.pm.ApplicationInfo;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.WebSettings;
import android.webkit.WebView;

import androidx.activity.OnBackPressedCallback;

import com.getcapacitor.BridgeActivity;

/**
 * Panal para Android.
 *
 * El botón ATRÁS, el registro de los plugins propios (la pantalla que se
 * tapa con la semilla a la vista, el chip seguro, la huella, el reloj y el
 * vigía de los avisos) y lo
 * que la app no deja ver ni tapar desde fuera: ni la depuración del WebView, ni
 * su foto en «Recientes», ni la ventana de otra app encima.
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

    /** Hay un secreto en la pantalla: las palabras, una clave, el PIN. */
    private boolean secreto = false;
    /** Otra cosa delante de la app: «Recientes», el escritorio, la barra de avisos. */
    private boolean detras = false;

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

        // Lo que esta página no usa, apagado. Todo lo suyo sale del paquete por
        // `https://panal.lat`: ningún `file://` del teléfono tiene por qué
        // abrirse aquí. Y en Android 7 el navegador guardaba por su cuenta lo
        // escrito en los formularios.
        WebSettings ajustes = getBridge().getWebView().getSettings();
        ajustes.setAllowFileAccess(false);
        ajustes.setGeolocationEnabled(false);
        ajustes.setSaveFormData(false);

        // La foto de la app en «Recientes». Android la saca al salir y la
        // guarda en disco: con ella se veían el saldo, un encargo o una
        // conversación a quien cogiera el teléfono, sin abrir la app ni pasar
        // por el PIN. Desde Android 13 se puede pedir que no la saque, y sale
        // la app en blanco. En los anteriores, `onWindowFocusChanged`.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            setRecentsScreenshotEnabled(false);
        }

        // Ninguna ventana de otra app encima de esta. Es como se roba a quien
        // tiene un programa malicioso en el teléfono: una pantalla falsa que
        // pide las palabras, o una que tapa el importe y deja pasar el dedo
        // hasta «Firmar». Lo quita Android, solo mientras Panal está delante, y
        // no toca las ventanas del sistema. Los anteriores a Android 12 no lo
        // tienen.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            getWindow().setHideOverlayWindows(true);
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

    /**
     * Android 12 y anteriores: con otra cosa delante, la ventana no se deja
     * fotografiar, y en «Recientes» sale el fondo y no el saldo. Al volver se
     * quita, para que las capturas de pantalla sigan funcionando.
     */
    @Override
    public void onWindowFocusChanged(boolean conFoco) {
        super.onWindowFocusChanged(conFoco);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) return;
        detras = !conFoco;
        tapar();
    }

    /** Lo pide la página al enseñar un secreto (`Pantalla.java`). En el hilo de interfaz. */
    void secreto(boolean delante) {
        secreto = delante;
        tapar();
        if (getBridge() != null && getBridge().getWebView() instanceof PaginaWebView) {
            ((PaginaWebView) getBridge().getWebView()).secreto(delante);
        }
    }

    private void tapar() {
        if (secreto || detras) {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        } else {
            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
        }
    }
}
