package lat.panal.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import android.app.NotificationManager;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.Context;
import android.service.notification.StatusBarNotification;

import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

import java.util.Collections;

/**
 * El vigía, en un Android de verdad: que el sistema acepte lo que se le pide.
 *
 * Las reglas de qué se avisa se prueban sin Android (`movil/test/vigia.test.mjs`).
 * Esto es lo otro, lo que solo contesta el sistema y cambia de una versión a
 * otra: programar el trabajo, crear los canales y poner un aviso. Lo corre
 * `android/abre-apk.sh` en todas las versiones en las que se instala la app.
 */
@RunWith(AndroidJUnit4.class)
public class VigiaEnElTelefonoTest {

    private static final int TRABAJO = 4117;

    private final Context c = InstrumentationRegistry.getInstrumentation().getTargetContext();

    @Before
    @After
    public void deCero() {
        VigiaTrabajo.quitar(c);
        VigiaPase.guardado(c).edit().clear().commit();
        c.getSystemService(NotificationManager.class).cancelAll();
    }

    private JobInfo trabajo() {
        return c.getSystemService(JobScheduler.class).getPendingJob(TRABAJO);
    }

    @Test
    public void androidDejaProgramarlo() {
        VigiaTrabajo.programar(c);
        JobInfo t = trabajo();
        assertNotNull("no ha quedado programado", t);
        assertTrue("no vuelve a correr solo", t.isPeriodic());
        assertTrue("no aguanta un reinicio", t.isPersisted());
        VigiaTrabajo.programar(c);
        assertNotNull(trabajo());
        VigiaTrabajo.quitar(c);
        assertNull("no se ha quitado", trabajo());
    }

    @Test
    public void unPaseEnteroPoneElAviso() throws Exception {
        JSONObject clases = new JSONObject();
        JSONObject canales = new JSONObject();
        for (String clase : VigiaPase.CLASES) {
            clases.put(clase, true);
            canales.put(clase, "Canal de " + clase);
        }
        JSONObject pendiente = new JSONObject()
            .put("id", "prueba:1")
            .put("clase", "dinero")
            .put("cuando", System.currentTimeMillis() - 1000L)
            .put("t", "Un título")
            .put("x", "Un texto")
            .put("ruta", "/novedades");
        // Sin wallet: pregunta por los anuncios, que es toda la red que hace falta aquí.
        JSONObject config = new JSONObject()
            .put("cerrada", true)
            .put("yo", JSONObject.NULL)
            .put("clases", clases)
            .put("canales", canales)
            .put("textos", new JSONObject().put("ultimoDia", "Último día"))
            .put("pendientes", new JSONArray().put(pendiente))
            .put("idioma", "es")
            .put("etiqueta", "es-ES");
        VigiaPase.guardado(c).edit().putString(VigiaPase.CONFIG, config.toString()).commit();
        VigiaPase.apuntar(c, Collections.<String>emptyList(), "");

        VigiaPase.correr(c);

        int numero = VigiaLogica.numeroDeOtro("prueba:1");
        assertTrue("no lo ha apuntado", VigiaPase.puestos(c).contains(String.valueOf(numero)));
        StatusBarNotification puesto = null;
        // Android lo enseña un instante después de aceptarlo.
        for (int i = 0; i < 20 && puesto == null; i++) {
            for (StatusBarNotification n : c.getSystemService(NotificationManager.class).getActiveNotifications()) {
                if (n.getId() == numero) puesto = n;
            }
            if (puesto == null) Thread.sleep(250);
        }
        assertNotNull("el aviso no está en la persiana", puesto);
        assertEquals("Un título", String.valueOf(puesto.getNotification().extras.getCharSequence("android.title")));

        // Y el segundo pase no lo repite.
        c.getSystemService(NotificationManager.class).cancelAll();
        VigiaPase.correr(c);
        Thread.sleep(1500);
        for (StatusBarNotification n : c.getSystemService(NotificationManager.class).getActiveNotifications()) {
            assertTrue("lo ha repetido", n.getId() != numero);
        }
    }
}
