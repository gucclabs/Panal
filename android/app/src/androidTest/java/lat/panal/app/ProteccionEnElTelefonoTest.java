package lat.panal.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;
import static org.junit.Assume.assumeTrue;

import android.app.Instrumentation;
import android.app.UiAutomation;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.SystemClock;
import android.view.View;
import android.view.WindowManager;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.inputmethod.EditorInfo;
import android.webkit.WebSettings;
import android.webkit.WebView;

import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;

import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

/**
 * Lo que Android les cuenta de Panal a las demás apps, en un Android de verdad.
 *
 * Que el código lo pida no dice que el sistema lo haya aceptado: cada cosa llegó en
 * una versión distinta. Lo que depende de la página —el PIN, las palabras, el aviso
 * de copia— se mira en `PaginaEnElTelefonoTest`, y las ventanas de encima, en
 * `android/abre-apk.sh`, que las ve desde fuera.
 */
@RunWith(AndroidJUnit4.class)
public class ProteccionEnElTelefonoTest {

    /** `UiAutomation.FLAG_NOT_ACCESSIBILITY_TOOL`: igual de Android 14 a 16, pero no viene en el SDK. */
    private static final int NO_ES_UN_LECTOR = 4;

    private final Instrumentation sistema = InstrumentationRegistry.getInstrumentation();
    private MainActivity app;
    private WebView pagina;

    @Before
    public void abrir() {
        Intent i = new Intent(sistema.getTargetContext(), MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        app = (MainActivity) sistema.startActivitySync(i);
        if (app.getBridge() == null) {
            // Sin navegador interno no hay página que mirar, y la app ya lo explica
            // (el Android 8 de estas pruebas viene así). Pero que falte de verdad: si
            // el que no arranca es el nuestro, Capacitor enseña esa misma pantalla.
            assertFalse("Android tiene navegador interno y el de Panal no arranca", hayNavegador());
            assumeTrue("este Android no tiene navegador interno", false);
        }
        pagina = app.getBridge().getWebView();
        // Hasta Android 12, sin ser la de delante está tapada siempre.
        for (int n = 0; n < 40 && !app.hasWindowFocus(); n++) SystemClock.sleep(250);
    }

    @Test
    public void elNavegadorDeDentroVaCerrado() throws Exception {
        assertTrue("no es el nuestro: " + pagina.getClass(), pagina instanceof PaginaWebView);
        AtomicReference<String> abierto = new AtomicReference<>("");
        sistema.runOnMainSync(() -> {
            WebSettings a = pagina.getSettings();
            if (a.getAllowFileAccess()) abierto.set("abre archivos del teléfono");
            if (a.getAllowFileAccessFromFileURLs() || a.getAllowUniversalAccessFromFileURLs()) abierto.set("un archivo lee otros");
            if (a.getSaveFormData()) abierto.set("guarda los formularios");
        });
        assertEquals("", abierto.get());

        if (Build.VERSION.SDK_INT >= 26) {
            assertEquals("se ofrece a autorrellenar", View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS, pagina.getImportantForAutofill());
        }
        if (Build.VERSION.SDK_INT >= 30) {
            assertEquals("deja capturar el contenido", View.IMPORTANT_FOR_CONTENT_CAPTURE_NO_EXCLUDE_DESCENDANTS, pagina.getImportantForContentCapture());
        }

        // Sin tarea propia, otra app se podría poner delante haciéndose pasar por esta.
        String tarea = app.getPackageManager().getActivityInfo(app.getComponentName(), 0).taskAffinity;
        assertTrue("su tarea es «" + tarea + "»", tarea == null || tarea.isEmpty());
    }

    @Test
    public void conUnSecretoDelanteSeTapaYLuegoNo() {
        assertFalse("tapada sin nada que tapar", tapada());
        assertFalse("el teclado, sin memoria sin motivo", tecladoSinMemoria());
        sistema.runOnMainSync(() -> app.secreto(true));
        assertTrue("se puede fotografiar", tapada());
        assertTrue("el teclado aprende lo que se escribe", tecladoSinMemoria());
        sistema.runOnMainSync(() -> app.secreto(false));
        assertFalse("se ha quedado tapada", tapada());
        assertFalse("el teclado se ha quedado sin memoria", tecladoSinMemoria());
    }

    @Test
    public void elPortapapelesSeVacia() {
        ClipboardManager portapapeles = (ClipboardManager) app.getSystemService(Context.CLIPBOARD_SERVICE);
        AtomicBoolean queda = new AtomicBoolean(true);
        sistema.runOnMainSync(() -> {
            portapapeles.setPrimaryClip(ClipData.newPlainText("", "doce palabras de mentira"));
            Pantalla.vaciar(app);
            ClipData c = portapapeles.getPrimaryClip();
            queda.set(c != null && c.getItemCount() > 0 && c.getItemAt(0).getText() != null && c.getItemAt(0).getText().length() > 0);
        });
        assertFalse("sigue ahí", queda.get());
    }

    /**
     * Salir y volver a entrar: el proceso es el mismo, y la ventana y el navegador de
     * dentro son otros. Unas veces con la página ya puesta y otras a medio cargar.
     */
    @Test
    public void seCierraYSeVuelveAAbrir() {
        for (int n = 0; n < 6; n++) {
            SystemClock.sleep(n % 2 == 0 ? 2500 : 200);
            MainActivity antes = app;
            sistema.runOnMainSync(antes::finish);
            for (int i = 0; i < 40 && !antes.isDestroyed(); i++) SystemClock.sleep(250);
            assertTrue("no se cierra, a la " + (n + 1) + "ª", antes.isDestroyed());
            abrir();
        }
        assertFalse("se ha quedado tapada", tapada());
    }

    /**
     * Una app con permiso de accesibilidad que no es un lector de pantalla se queda
     * sin la página. Primero se mira que el lector SÍ la lee: sin eso, que el otro no
     * vea nada no probaría nada.
     */
    @Test
    public void soloUnLectorDePantallaLeeLaPagina() {
        assumeTrue("se puede pedir desde Android 14", Build.VERSION.SDK_INT >= 34);
        assumeTrue("aquí ni el lector de pantalla la lee", textos(sistema.getUiAutomation(), 45) >= 5);
        assertEquals("la lee cualquiera", 0, textos(sistema.getUiAutomation(NO_ES_UN_LECTOR), 8));
    }

    private boolean hayNavegador() {
        AtomicBoolean hay = new AtomicBoolean(true);
        sistema.runOnMainSync(() -> {
            try {
                new WebView(app).destroy();
            } catch (RuntimeException | LinkageError e) {
                hay.set(false);
            }
        });
        return hay.get();
    }

    private boolean tapada() {
        return (app.getWindow().getAttributes().flags & WindowManager.LayoutParams.FLAG_SECURE) != 0;
    }

    private boolean tecladoSinMemoria() {
        EditorInfo casilla = new EditorInfo();
        sistema.runOnMainSync(() -> pagina.onCreateInputConnection(casilla));
        return (casilla.imeOptions & EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING) != 0;
    }

    /** Cuántos textos de la pantalla lee `quien`. Deja de mirar al llegar a cinco. */
    private static int textos(UiAutomation quien, int segundos) {
        long fin = SystemClock.uptimeMillis() + segundos * 1000L;
        int max = 0;
        while (max < 5 && SystemClock.uptimeMillis() < fin) {
            AccessibilityNodeInfo raiz = quien.getRootInActiveWindow();
            if (raiz != null) max = Math.max(max, cuenta(raiz));
            SystemClock.sleep(500);
        }
        return max;
    }

    private static int cuenta(AccessibilityNodeInfo n) {
        boolean dice = (n.getText() != null && n.getText().length() > 0) || (n.getContentDescription() != null && n.getContentDescription().length() > 0);
        int suma = dice ? 1 : 0;
        for (int i = 0; i < n.getChildCount(); i++) {
            AccessibilityNodeInfo h = n.getChild(i);
            if (h != null) suma += cuenta(h);
        }
        return suma;
    }
}
