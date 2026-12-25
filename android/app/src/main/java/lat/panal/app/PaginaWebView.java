package lat.panal.app;

import android.content.Context;
import android.os.Build;
import android.util.AttributeSet;
import android.view.ViewStructure;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputConnection;
import android.view.inputmethod.InputMethodManager;

import com.getcapacitor.CapacitorWebView;

/**
 * El navegador de dentro de la app, y lo que Android cuenta de él a los demás.
 *
 * Para llevarse una wallet no hace falta entrar en la app: basta con leer lo que
 * enseña o lo que se escribe en ella. Android reparte eso por varios caminos, y
 * cada uno se cierra en su sitio. Nada de esto se nota al usarla.
 *
 * SIEMPRE:
 *
 *   · Una app con permiso de ACCESIBILIDAD lee la pantalla y pulsa por la
 *     persona; es lo que usa casi todo el malware de bancos y de wallets. Desde
 *     Android 14 se puede decir que a esta página solo lleguen las que son de
 *     verdad una ayuda —los lectores de pantalla como TalkBack—, y a las demás
 *     Android les da un hueco.
 *   · El AUTORRELLENO recibe lo que hay en las casillas, para guardarlo. Aquí no
 *     hay nada que guardar, y ofrecerse a recordar doce palabras sobra.
 *   · La CAPTURA DE CONTENIDO con la que Android aprende de lo que se ve.
 *
 * CON UN SECRETO DELANTE (`secreto`, lo enciende `Pantalla.java`):
 *
 *   · El TECLADO no aprende lo que se escribe. Si no, después de importar una
 *     wallet propondría la palabra siguiente, y su diccionario se sube a la nube.
 *   · El ASISTENTE no recibe el texto de la pantalla. `FLAG_SECURE` le niega la
 *     imagen, pero el texto va por otro camino, este.
 *
 * Va puesto en `layout/capacitor_bridge_layout_main.xml`, que sustituye al de
 * Capacitor con el mismo nombre.
 */
public class PaginaWebView extends CapacitorWebView {

    private boolean secreto = false;

    public PaginaWebView(Context context, AttributeSet attrs) {
        super(context, attrs);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            setImportantForAutofill(IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            setImportantForContentCapture(IMPORTANT_FOR_CONTENT_CAPTURE_NO_EXCLUDE_DESCENDANTS);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            setAccessibilityDataSensitive(ACCESSIBILITY_DATA_SENSITIVE_YES);
        }
    }

    /** Hay, o deja de haber, un secreto en la pantalla. En el hilo de interfaz. */
    void secreto(boolean delante) {
        if (secreto == delante) return;
        secreto = delante;
        // Si el teclado ya estaba abierto, que vuelva a preguntar con quién habla.
        InputMethodManager teclado = (InputMethodManager) getContext().getSystemService(Context.INPUT_METHOD_SERVICE);
        if (teclado != null && teclado.isActive(this)) teclado.restartInput(this);
    }

    @Override
    public InputConnection onCreateInputConnection(EditorInfo casilla) {
        InputConnection conexion = super.onCreateInputConnection(casilla);
        if (secreto) casilla.imeOptions |= EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING;
        return conexion;
    }

    @Override
    public void onProvideVirtualStructure(ViewStructure estructura) {
        if (!secreto) super.onProvideVirtualStructure(estructura);
    }
}
