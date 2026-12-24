package lat.panal.app;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;

/**
 * Lo que Android despierta cada cuarto de hora con la app cerrada.
 *
 * Quince minutos es lo mínimo que deja, y no es una promesa: con el teléfono
 * quieto o la batería baja junta los pases y puede tardar más. No hay servicio
 * encendido todo el rato ni nadie de fuera que empuje: así ningún servidor tiene
 * que saber qué teléfono es de qué wallet.
 */
public class VigiaTrabajo extends JobService {

    private static final int TRABAJO = 4117;
    private static final long CADA = 15 * 60_000L;

    private volatile Thread hilo;

    static void programar(Context c) {
        JobScheduler s = c.getSystemService(JobScheduler.class);
        // Volver a programarlo empezaría a contar otra vez: si ya está, se deja.
        if (s == null || s.getPendingJob(TRABAJO) != null) return;
        s.schedule(
            new JobInfo.Builder(TRABAJO, new ComponentName(c, VigiaTrabajo.class))
                .setPeriodic(CADA)
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setPersisted(true)
                .build()
        );
    }

    static void quitar(Context c) {
        JobScheduler s = c.getSystemService(JobScheduler.class);
        if (s != null) s.cancel(TRABAJO);
    }

    @Override
    public boolean onStartJob(JobParameters p) {
        hilo = new Thread(
            () -> {
                try {
                    VigiaPase.correr(getApplicationContext());
                } catch (RuntimeException e) {
                    // Un fallo aquí no puede cerrar la app en la cara de nadie: al siguiente.
                } finally {
                    jobFinished(p, false);
                }
            },
            "panal-vigia"
        );
        hilo.start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters p) {
        Thread h = hilo;
        if (h != null) h.interrupt();
        return false;
    }
}
