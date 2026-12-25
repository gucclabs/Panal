package lat.panal.app;

import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

import android.app.Instrumentation;
import android.content.Intent;
import android.view.WindowManager;

import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;

import org.json.JSONTokener;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

/**
 * La página, en un Android de verdad: que se vea y que se pueda usar.
 *
 * Hace lo de una persona el primer día: crea una wallet con su PIN —con el chip
 * seguro y el puente de verdad—, pasa por las cinco pestañas, y al volver a abrir
 * la app la desbloquea. La 2.70.1 programaba los avisos y seguía abierta con la
 * pantalla vacía, así que en cada paso se mira lo que se lee.
 *
 * Desde dentro y no con `uiautomator`: esa herramienta se caía leyendo la página
 * en Android 12, 13, 14 y 15, y la prueba culpaba a la app.
 *
 * Las dos pruebas van en ESE orden y en dos ejecuciones, para que la segunda
 * encuentre la app cerrada del todo: lo hace `android/abre-apk.sh`.
 */
@RunWith(AndroidJUnit4.class)
public class PaginaEnElTelefonoTest {

    private static final String PIN = "135792";
    private static final int TOPE_S = 90;
    /** Lo que tarda el navegador en llevar al disco lo que guarda la página, con margen. */
    private static final int GUARDADO_MS = 10_000;

    /** `T`: lo que se lee. `B(x)`: el último botón o enlace que se llama así. */
    private static final String AYUDA =
        "const R=document.getElementById('root');const T=(R&&R.innerText||'').trim();" +
        "const B=n=>[...document.querySelectorAll('button,a')].filter(x=>((x.innerText||'').trim()||(x.getAttribute('aria-label')||'').trim())===n&&!x.disabled).pop();";

    private final Instrumentation sistema = InstrumentationRegistry.getInstrumentation();
    private MainActivity app;

    @Before
    public void abrir() {
        Intent i = new Intent(sistema.getTargetContext(), MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        app = (MainActivity) sistema.startActivitySync(i);
    }

    @Test
    public void creaUnaWalletYPasaPorLasPestanas() throws Exception {
        espera("la bienvenida", "!!B('Create a wallet')");
        // Esta la ha firmado quien compila, no Panal: antes de dar unas palabras, lo dice.
        espera("el aviso de que no es la de Panal", "/This copy is not from Panal/.test(T)");
        noCorreLoEscritoEnLaPagina();
        pulsa("Create a wallet");
        espera("poner el PIN", "!!B('9')&&/Set a/.test(T)");
        tapada(true, "el PIN");
        marcaElPin();
        espera("repetir el PIN", "!!B('9')&&/Again/.test(T)");
        marcaElPin();
        espera("las doce palabras", "!!B('I have written them down')");
        tapada(true, "las palabras");
        pulsa("I have written them down");
        espera("la app con la wallet", "!B('I have written them down')&&!B('Create a wallet')&&!!B('Market')&&T.length>80");
        tapada(false, "la app con la wallet");
        pasaPorLasPestanas();
        Thread.sleep(GUARDADO_MS);
    }

    @Test
    public void alVolverAAbrirlaElPinLaDesbloquea() throws Exception {
        espera("que pida el PIN", "!!B('9')&&/Forgot your PIN/.test(T)");
        marcaElPin();
        espera("la app desbloqueada", "!/Forgot your PIN/.test(T)&&!!B('Market')&&T.length>80");
        pasaPorLasPestanas();
    }

    private void pasaPorLasPestanas() throws Exception {
        String[][] pestanas = { { "Market", "/mercado" }, { "Deals", "/tratos" }, { "My panel", "/mi-panel" }, { "Balance", "/saldo" }, { "Chats", "/chats" } };
        for (String[] p : pestanas) {
            pulsa(p[0]);
            String cond = "location.pathname==='" + p[1] + "'&&!!B('Market')&&T.length>80";
            espera("la pestaña " + p[0], cond);
            // Un error al cambiar de pantalla la vacía un instante después.
            Thread.sleep(800);
            espera("la pestaña " + p[0] + ", un momento después", cond);
        }
    }

    /** Tapada: ni capturas, ni grabación, ni foto en «Recientes». */
    private void tapada(boolean debe, String que) throws Exception {
        for (int i = 0; i < 40; i++) {
            if (debe == ((app.getWindow().getAttributes().flags & WindowManager.LayoutParams.FLAG_SECURE) != 0)) return;
            Thread.sleep(250);
        }
        fail((debe ? "se puede fotografiar " : "se queda tapada en ") + que);
    }

    /** Lo que alguien consiguiera escribir en la página no se ejecuta (`politica.ts`). */
    private void noCorreLoEscritoEnLaPagina() throws Exception {
        Object quieto = pide("const s=document.createElement('script');s.textContent='window.__metido=1';document.head.appendChild(s);s.remove();return window.__metido===undefined;");
        assertTrue("corre un script escrito en la página", Boolean.TRUE.equals(quieto));
    }

    private void marcaElPin() throws Exception {
        for (char c : PIN.toCharArray()) {
            pulsa(String.valueOf(c));
            Thread.sleep(150);
        }
    }

    private void pulsa(String nombre) throws Exception {
        Object hecho = pide("const b=B('" + nombre + "');if(b)b.click();return !!b;");
        assertTrue("no está «" + nombre + "». " + seLee(), Boolean.TRUE.equals(hecho));
    }

    private void espera(String que, String condicion) throws Exception {
        long fin = System.nanoTime() + TimeUnit.SECONDS.toNanos(TOPE_S);
        while (System.nanoTime() < fin) {
            if (Boolean.TRUE.equals(pide("return " + condicion + ";"))) return;
            Thread.sleep(300);
        }
        fail("no llega " + que + ". " + seLee());
    }

    /** Las doce palabras de la wallet de prueba no se escriben en ningún registro. */
    private String seLee() throws Exception {
        return "Se lee: «" + pide("return B('I have written them down')?'(las doce palabras)':T.replace(/\\s+/g,' ').slice(0,250);") + "» en " + pide("return location.pathname;");
    }

    private Object pide(String js) throws Exception {
        CountDownLatch listo = new CountDownLatch(1);
        AtomicReference<String> dice = new AtomicReference<>("null");
        sistema.runOnMainSync(() ->
            app
                .getBridge()
                .getWebView()
                .evaluateJavascript("(function(){" + AYUDA + js + "})()", v -> {
                    dice.set(v);
                    listo.countDown();
                })
        );
        assertTrue("la página no contesta", listo.await(30, TimeUnit.SECONDS));
        return new JSONTokener(dice.get()).nextValue();
    }
}
