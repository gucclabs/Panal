package lat.panal.app;

import android.annotation.SuppressLint;
import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.text.format.DateFormat;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

import com.capacitorjs.plugins.localnotifications.NotificationStorage;
import com.capacitorjs.plugins.localnotifications.TimedNotificationPublisher;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.ParseException;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Date;
import java.util.HashMap;
import java.util.Iterator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TimeZone;
import java.util.regex.Pattern;

/**
 * Un pase del vigía: pregunta, compara con lo que ya se ha visto y avisa.
 *
 * QUÉ PREGUNTA, Y A QUIÉN. Los encargos de la wallet conectada al indexador de
 * Panal (son públicos: están en la cadena), la hora del último mensaje de las
 * conversaciones que ya se abrieron en este teléfono, y el archivo de anuncios.
 * Las direcciones están escritas aquí: la página no puede cambiarlas.
 *
 * QUÉ NO HACE. No firma ni mueve nada, no toca el llavero y no lee el texto de
 * ningún encargo: ni lo pide. Un aviso dice el número, el importe y con quién.
 *
 * Todo lo que llega de la red se trata como dato: se comprueba, se recorta y se
 * enseña como texto. A dónde lleva un aviso no lo dice la red, se decide aquí.
 */
final class VigiaPase {

    private VigiaPase() {}

    private static final String API = "https://api.panal.lat";
    private static final String ANUNCIOS = "https://panal.lat/anuncios.json";

    private static final String GUARDADO = "vigia";
    static final String CONFIG = "config";
    /** Los nombres de los avisos ya contados o ya vistos en la campana. */
    private static final String VISTOS = "vistos";
    /** De qué wallet se sabe ya cómo estaba todo. Sin eso se toma nota sin avisar. */
    private static final String BASE = "base";
    /** Los números de los avisos que se pusieron en la persiana. */
    private static final String PUESTOS = "puestos";
    private static final String COPIA_ANUNCIOS = "anuncios";
    private static final String HORA_ANUNCIOS = "anuncios-hora";

    private static final int TOPE_ANUNCIOS = 256 * 1024;
    private static final int TOPE_ENCARGOS = 1024 * 1024;
    private static final int MAX_POR_PASE = 6;

    static final String[] CLASES = { "dinero", "mensajes", "eventos", "recompensas", "panal" };

    private static final Pattern DIRECCION = Pattern.compile("^0x[0-9a-f]{40}$");
    private static final Pattern NUMERO = Pattern.compile("^\\d{1,18}$");
    private static final Pattern CANTIDAD = Pattern.compile("^\\d{1,40}$");
    private static final Pattern ID_ANUNCIO = Pattern.compile("^[a-z0-9-]{1,60}$");

    /** Algo que se podría contar. */
    private static final class Candidato {
        final String id;
        final String clase;
        final long cuando;
        final int numero;
        final String titulo;
        final String texto;
        final String ruta;

        Candidato(String id, String clase, long cuando, int numero, String titulo, String texto, String ruta) {
            this.id = id;
            this.clase = clase;
            this.cuando = cuando;
            this.numero = numero;
            this.titulo = titulo;
            this.texto = texto;
            this.ruta = ruta;
        }
    }

    static SharedPreferences guardado(Context c) {
        return c.getSharedPreferences(GUARDADO, Context.MODE_PRIVATE);
    }

    /* ── el pase ─────────────────────────────────────────────────────────── */

    static void correr(Context c) {
        // Con la app delante lo cuenta la campana.
        if (Vigia.aLaVista) return;
        JSONObject config = leerConfig(c);
        if (config == null || !config.optBoolean("cerrada")) return;
        if (!NotificationManagerCompat.from(c).areNotificationsEnabled()) return;
        // Todavía no se ha abierto la campana ni una vez: no hay con qué comparar.
        if (!guardado(c).contains(BASE)) return;

        JSONObject clases = objeto(config, "clases");
        // Sin wallet llega un `null`, que `optString` convertiría en la palabra «null».
        String yo = config.isNull("yo") ? "" : config.optString("yo");
        boolean conWallet = DIRECCION.matcher(yo).matches();
        List<Candidato> todo = new ArrayList<>();

        boolean leidos = false;
        Map<String, String> otraDe = new HashMap<>();
        if (conWallet && (clases.optBoolean("dinero") || clases.optBoolean("recompensas") || clases.optBoolean("mensajes"))) {
            JSONArray encargos = encargosDe(yo);
            leidos = encargos != null;
            if (leidos) {
                quitarAlarmas(c, encargos, yo);
                deEncargos(encargos, yo, config, todo, otraDe);
            }
        }
        if (conWallet && clases.optBoolean("mensajes")) deMensajes(config, yo, todo, otraDe);
        dePendientes(config, todo);
        boolean conBase = yo.equals(guardado(c).getString(BASE, ""));
        if (!conBase) {
            // La wallet cambió y la campana no llegó a ver sus encargos: se apuntan y ya.
            if (leidos || !conWallet) apuntar(c, ids(todo), yo);
            todo.clear();
        }
        if (clases.optBoolean("eventos") || clases.optBoolean("panal")) deAnuncios(c, config, todo);

        contar(c, config, clases, todo);
    }

    private static void contar(Context c, JSONObject config, JSONObject clases, List<Candidato> todo) {
        long ahora = System.currentTimeMillis();
        int hora = Calendar.getInstance().get(Calendar.HOUR_OF_DAY);
        Set<String> vistos = lista(c, VISTOS);
        List<Candidato> nuevos = new ArrayList<>();
        for (Candidato x : todo) {
            if (clases.optBoolean(x.clase) && !vistos.contains(x.id) && VigiaLogica.toca(x.clase, x.cuando, ahora, hora)) nuevos.add(x);
        }
        // Si la app se abrió mientras se preguntaba, ya lo cuenta ella.
        if (nuevos.isEmpty() || Vigia.aLaVista) return;
        nuevos.sort((a, b) -> Long.compare(b.cuando, a.cuando));
        List<Candidato> caben = nuevos.subList(0, Math.min(MAX_POR_PASE, nuevos.size()));
        // Apuntar antes de poner: si algo falla a medias, se pierde un aviso; al
        // revés, se repetiría cada cuarto de hora.
        apuntar(c, ids(nuevos), null);
        crearCanales(c, objeto(config, "canales"));
        List<String> puestos = new ArrayList<>();
        for (Candidato x : caben) {
            if (poner(c, x)) puestos.add(String.valueOf(x.numero));
        }
        sumar(c, PUESTOS, puestos, 200);
    }

    /* ── de dónde salen ──────────────────────────────────────────────────── */

    private static JSONArray encargosDe(String yo) {
        try {
            String r = pedir(API + "/index/tasks?address=" + yo + "&limit=100&v=all&cadena=todas", null, TOPE_ENCARGOS);
            return new JSONObject(r).optJSONArray("tasks");
        } catch (IOException | JSONException e) {
            return null;
        }
    }

    /**
     * La alarma de «quedan 6 h para que se apruebe solo» la deja puesta la página
     * al entregarse el encargo (`usarAvisos.ts`), y suena aunque se haya aprobado
     * después desde la web o lo haya liberado otro. Aquí se quita la de los que
     * pagué yo y ya no esperan mi revisión.
     *
     * Se hace como lo hace el plugin que la puso: el mismo número y el mismo
     * receptor. Y se borra también de lo que él guarda, porque al encender el
     * teléfono vuelve a poner las que tenga guardadas.
     */
    private static void quitarAlarmas(Context c, JSONArray encargos, String yo) {
        try {
            AlarmManager alarmas = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
            NotificationStorage guardadas = new NotificationStorage(c);
            Set<String> puestas = new LinkedHashSet<>(guardadas.getSavedNotificationIds());
            int banderas = PendingIntent.FLAG_NO_CREATE | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? PendingIntent.FLAG_MUTABLE : 0);
            for (int i = 0; i < encargos.length(); i++) {
                JSONObject t = encargos.optJSONObject(i);
                if (t == null) continue;
                String id = t.optString("taskId");
                boolean mio = yo.equals(t.optString("client").toLowerCase(Locale.ROOT));
                if (!mio || !NUMERO.matcher(id).matches() || !VigiaLogica.sobraLaCuentaAtras(t.optString("status"))) continue;
                int numero = VigiaLogica.numeroDeCuentaAtras(Long.parseLong(id));
                if (!puestas.contains(String.valueOf(numero))) continue;
                PendingIntent puesta = PendingIntent.getBroadcast(c, numero, new Intent(c, TimedNotificationPublisher.class), banderas);
                if (puesta != null) {
                    if (alarmas != null) alarmas.cancel(puesta);
                    puesta.cancel();
                }
                guardadas.deleteNotification(String.valueOf(numero));
                // Y si ya sonó y sigue en la persiana, tampoco dice nada cierto.
                NotificationManagerCompat.from(c).cancel(numero);
            }
        } catch (RuntimeException e) {
            // Sin esto queda la alarma de más; lo que no puede es dejar sin avisos.
        }
    }

    private static void deEncargos(JSONArray encargos, String yo, JSONObject config, List<Candidato> todo, Map<String, String> otraDe) {
        JSONObject textos = objeto(config, "textos");
        JSONObject regalos = objeto(config, "regalos");
        JSONObject decimales = objeto(config, "decimales");
        boolean dependeDeMi = config.optBoolean("dependeDeMi");
        Locale idioma = idioma(config);
        for (int i = 0; i < encargos.length(); i++) {
            JSONObject t = encargos.optJSONObject(i);
            if (t == null) continue;
            String id = t.optString("taskId");
            String cliente = t.optString("client").toLowerCase(Locale.ROOT);
            String trabajador = t.optString("worker").toLowerCase(Locale.ROOT);
            if (!NUMERO.matcher(id).matches()) continue;
            boolean paga = yo.equals(cliente);
            if (!paga && !yo.equals(trabajador)) continue;
            String otra = paga ? trabajador : cliente;
            if (!DIRECCION.matcher(otra).matches()) otra = null;
            otraDe.put(id, otra);

            String estado = t.optString("status");
            String cierre = t.optString("cierre");
            long aceptado = t.optLong("acceptedTs");
            long cambio = t.optLong("updatedTs", t.optLong("createdTs"));
            String motivo = VigiaLogica.motivo(paga, estado, cierre, aceptado > 0);
            // A quien tiene un servidor que trabaja solo no se le cuenta cada encargo.
            boolean loHaceSuServidor = !dependeDeMi && ("encargo".equals(motivo) || "cobrado".equals(motivo) || "cancelado".equals(motivo));

            Map<String, String> d = new HashMap<>();
            d.put("n", VigiaLogica.numero(Long.parseLong(id)));
            d.put("quien", nombre(config, otra));
            String cantidad = t.optString("amount");
            String moneda = limpio(t.optString("coin"), 10);
            if (CANTIDAD.matcher(cantidad).matches() && decimales.has(moneda)) {
                d.put("importe", VigiaLogica.importe(cantidad, decimales.optInt(moneda), moneda, idioma));
            }
            if (motivo != null && !loHaceSuServidor) {
                long cuando = 1000L * ("aceptado".equals(motivo) ? aceptado : "encargo".equals(motivo) ? t.optLong("createdTs") : cambio);
                // Las mismas que `rutaDe` (movil/src/lib/campana.ts): a lo que cuenta el aviso.
                String ruta = VigiaLogica.ruta(paga, motivo, id, yo);
                poner(todo, "encargo:" + id + ":" + motivo, "dinero", cuando, VigiaLogica.numeroDeAviso(Long.parseLong(id), motivo), objeto(textos, motivo), d, ruta);
            }

            JSONObject regalo = regalos.optJSONObject(id);
            if (paga && regalo != null && "completed".equals(estado) && ("Approved".equals(cierre) || "Timeout".equals(cierre)) && DIRECCION.matcher(trabajador).matches()) {
                String nombre = "regalo:" + trabajador + ":" + id;
                d.put("dias", limpio(regalo.optString("enPalabras"), 40));
                d.put("porDia", String.valueOf(regalo.optInt("porDia")));
                d.put("dia", dia(cambio * 1000L + regalo.optInt("dias") * VigiaLogica.DIA, idioma));
                poner(todo, nombre, "recompensas", cambio * 1000L, VigiaLogica.numeroDeOtro(nombre), objeto(textos, "regalo"), d, "/chat/" + trabajador);
            }
        }
    }

    /** Solo dice a qué hora escribió la otra parte por última vez (bot/src/vigia.ts). */
    private static void deMensajes(JSONObject config, String yo, List<Candidato> todo, Map<String, String> otraDe) {
        JSONArray conversaciones = config.optJSONArray("conversaciones");
        if (conversaciones == null || conversaciones.length() == 0) return;
        try {
            JSONArray testigos = new JSONArray();
            for (int i = 0; i < conversaciones.length(); i++) testigos.put(conversaciones.getJSONObject(i).getString("testigo"));
            String r = pedir(API + "/buzon/vigia", new JSONObject().put("testigos", testigos).toString(), 16 * 1024);
            JSONArray ultimos = new JSONObject(r).getJSONArray("ultimos");
            for (int i = 0; i < conversaciones.length() && i < ultimos.length(); i++) {
                JSONObject v = conversaciones.getJSONObject(i);
                long ts = ultimos.optLong(i);
                String id = v.optString("encargo");
                if (ts <= v.optLong("visto") || !NUMERO.matcher(id).matches()) continue;
                Map<String, String> d = new HashMap<>();
                d.put("n", VigiaLogica.numero(Long.parseLong(id)));
                d.put("quien", nombre(config, otraDe.get(id)));
                boolean paga = v.optString("testigo").contains(".c.");
                poner(
                    todo,
                    "mensaje:" + id + ":" + ts,
                    "mensajes",
                    ts,
                    VigiaLogica.numeroDeOtro("mensaje:" + id),
                    objeto(objeto(config, "textos"), "mensaje"),
                    d,
                    VigiaLogica.rutaDeMensaje(paga, id, yo)
                );
            }
        } catch (IOException | JSONException e) {
            // El buzón no contesta, o es de antes de esto: no hay avisos de mensajes.
        }
    }

    /** Lo que ya se sabía al cerrar la app: que un chat de regalo se acaba tal día. */
    private static void dePendientes(JSONObject config, List<Candidato> todo) {
        JSONArray pendientes = config.optJSONArray("pendientes");
        if (pendientes == null) return;
        for (int i = 0; i < pendientes.length(); i++) {
            JSONObject x = pendientes.optJSONObject(i);
            if (x == null) continue;
            String id = x.optString("id");
            todo.add(new Candidato(id, x.optString("clase"), x.optLong("cuando"), VigiaLogica.numeroDeOtro(id), x.optString("t"), x.optString("x"), x.optString("ruta")));
        }
    }

    private static void deAnuncios(Context c, JSONObject config, List<Candidato> todo) {
        // El archivo cambia pocas veces al mes: con mirarlo cada hora basta.
        long ahora = System.currentTimeMillis();
        String copia = guardado(c).getString(COPIA_ANUNCIOS, null);
        long hace = ahora - guardado(c).getLong(HORA_ANUNCIOS, 0L);
        if (copia == null || hace < 0 || hace > 55 * 60_000L) {
            try {
                copia = traerAnuncios(c);
            } catch (IOException | JSONException e) {
                if (copia == null) return;
            }
        }
        try {
            JSONArray lista = new JSONObject(copia).getJSONArray("anuncios");
            String idioma = config.optString("idioma", "en");
            for (int i = 0; i < lista.length() && i < 40; i++) {
                JSONObject a = lista.optJSONObject(i);
                if (a == null || !ID_ANUNCIO.matcher(a.optString("id")).matches()) continue;
                Long publicado = hora(a.optString("publicado"));
                if (publicado == null) continue;
                VigiaLogica.DeAnuncio x = VigiaLogica.anuncio(a.optString("id"), publicado, hora(a.optString("desde")), hora(a.optString("hasta")), ahora);
                JSONObject textos = objeto(a, "textos");
                JSONObject t = textos.optJSONObject(idioma);
                if (t == null) t = textos.optJSONObject("en");
                if (x == null || t == null) continue;
                String titulo = limpio(t.optString("titulo").replace("*", ""), 120);
                String texto = x.ultimoDia ? objeto(config, "textos").optString("ultimoDia") : limpio(t.optString("aviso"), 200);
                if (titulo.isEmpty()) continue;
                todo.add(
                    new Candidato(x.id, "evento".equals(a.optString("clase")) ? "eventos" : "panal", x.cuando, VigiaLogica.numeroDeOtro(x.id), titulo, texto, "/novedades#anuncios")
                );
            }
        } catch (JSONException e) {
            // Un archivo roto no se cuenta.
        }
    }

    /** Trae los anuncios de la web y guarda la copia. Lanza si no llegan o no son lo que deben. */
    static String traerAnuncios(Context c) throws IOException, JSONException {
        String r = pedir(ANUNCIOS, null, TOPE_ANUNCIOS);
        new JSONObject(r).getJSONArray("anuncios");
        guardado(c).edit().putString(COPIA_ANUNCIOS, r).putLong(HORA_ANUNCIOS, System.currentTimeMillis()).apply();
        return r;
    }

    static String copiaDeAnuncios(Context c) {
        return guardado(c).getString(COPIA_ANUNCIOS, null);
    }

    /* ── la persiana ─────────────────────────────────────────────────────── */

    /** Un canal por clase: en los ajustes de Android se puede callar cada una. */
    static void crearCanales(Context c, JSONObject nombres) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager m = c.getSystemService(NotificationManager.class);
        for (String clase : CLASES) {
            String nombre = limpio(nombres.optString(clase), 60);
            // Crear uno que ya existe solo le cambia el nombre: así sigue al idioma.
            if (!nombre.isEmpty()) m.createNotificationChannel(new NotificationChannel("panal-" + clase, nombre, NotificationManager.IMPORTANCE_DEFAULT));
        }
    }

    // El permiso se mira al empezar el pase; si se quita a la mitad, Android lanza y se recoge.
    @SuppressLint("MissingPermission")
    private static boolean poner(Context c, Candidato x) {
        Intent abrir = new Intent(c, MainActivity.class)
            .setAction(Vigia.ACCION)
            .putExtra(Vigia.RUTA, x.ruta)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent toque = PendingIntent.getActivity(c, x.numero, abrir, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, "panal-" + x.clase)
            .setSmallIcon(R.drawable.ic_stat_panal)
            .setColor(0xFFE29A2E)
            .setContentTitle(x.titulo)
            .setContentText(x.texto)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(x.texto))
            .setWhen(x.cuando)
            .setShowWhen(true)
            .setAutoCancel(true)
            .setOnlyAlertOnce(true)
            // En la pantalla de bloqueo, solo «Panal» si el teléfono oculta lo sensible.
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setContentIntent(toque);
        try {
            NotificationManagerCompat.from(c).notify(x.numero, b.build());
            return true;
        } catch (SecurityException e) {
            return false;
        }
    }

    private static void poner(List<Candidato> todo, String id, String clase, long cuando, int numero, JSONObject textos, Map<String, String> d, String ruta) {
        String titulo = VigiaLogica.rellenar(textos.optString("t"), d);
        if (!titulo.isEmpty()) todo.add(new Candidato(id, clase, cuando, numero, titulo, VigiaLogica.rellenar(textos.optString("x"), d), ruta));
    }

    /* ── lo guardado ─────────────────────────────────────────────────────── */

    static JSONObject leerConfig(Context c) {
        try {
            String v = guardado(c).getString(CONFIG, null);
            return v == null ? null : new JSONObject(v);
        } catch (JSONException e) {
            return null;
        }
    }

    /** Lo que ya no hay que contar. `base`, si es todo lo que había de esa wallet; `null`, si no. */
    static void apuntar(Context c, List<String> ids, String base) {
        sumar(c, VISTOS, ids, 600);
        if (base != null) guardado(c).edit().putString(BASE, base).apply();
    }

    static Set<String> lista(Context c, String clave) {
        Set<String> out = new LinkedHashSet<>();
        try {
            JSONArray a = new JSONArray(guardado(c).getString(clave, "[]"));
            for (int i = 0; i < a.length(); i++) out.add(a.getString(i));
        } catch (JSONException e) {
            // Rota: se empieza de cero.
        }
        return out;
    }

    static Set<String> puestos(Context c) {
        return lista(c, PUESTOS);
    }

    /** Lo llaman el pase y la campana, cada uno en su hilo. */
    private static synchronized void sumar(Context c, String clave, List<String> nuevos, int tope) {
        if (nuevos.isEmpty()) return;
        Set<String> todo = lista(c, clave);
        for (String x : nuevos) {
            todo.remove(x);
            todo.add(x);
        }
        for (Iterator<String> i = todo.iterator(); todo.size() > tope;) {
            i.next();
            i.remove();
        }
        guardado(c).edit().putString(clave, new JSONArray(todo).toString()).apply();
    }

    private static List<String> ids(List<Candidato> todo) {
        List<String> out = new ArrayList<>();
        for (Candidato x : todo) out.add(x.id);
        return out;
    }

    /* ── ayudas ──────────────────────────────────────────────────────────── */

    private static JSONObject objeto(JSONObject o, String clave) {
        JSONObject v = o.optJSONObject(clave);
        return v == null ? new JSONObject() : v;
    }

    private static Locale idioma(JSONObject config) {
        return Locale.forLanguageTag(config.optString("etiqueta", "en"));
    }

    private static String nombre(JSONObject config, String direccion) {
        if (direccion == null || direccion.isEmpty()) return "Panal";
        String n = limpio(objeto(config, "nombres").optString(direccion), 60);
        return n.isEmpty() ? VigiaLogica.corta(direccion) : n;
    }

    /** Sin saltos ni caracteres de control, y con tope: es texto que llega de fuera. */
    private static String limpio(String s, int tope) {
        String r = s.replaceAll("[\\p{Cntrl}\\u200e\\u200f\\u202a-\\u202e\\u2066-\\u2069]", " ").trim();
        return r.length() > tope ? r.substring(0, tope) : r;
    }

    private static String dia(long cuando, Locale idioma) {
        return new SimpleDateFormat(DateFormat.getBestDateTimePattern(idioma, "dMMMM"), idioma).format(new Date(cuando));
    }

    /** «2026-12-24T23:00:00Z» en milisegundos, o `null`. */
    private static Long hora(String s) {
        if (s == null || s.length() != 20) return null;
        SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.ROOT);
        f.setTimeZone(TimeZone.getTimeZone("UTC"));
        f.setLenient(false);
        try {
            Date d = f.parse(s);
            return d == null ? null : d.getTime();
        } catch (ParseException e) {
            return null;
        }
    }

    /** Una petición con tope de tiempo y de tamaño, y sin seguir redirecciones. */
    private static String pedir(String url, String cuerpo, int tope) throws IOException {
        HttpURLConnection con = (HttpURLConnection) new URL(url).openConnection();
        try {
            con.setConnectTimeout(10_000);
            con.setReadTimeout(15_000);
            con.setInstanceFollowRedirects(false);
            con.setUseCaches(false);
            con.setRequestProperty("Accept", "application/json");
            if (cuerpo != null) {
                byte[] b = cuerpo.getBytes(StandardCharsets.UTF_8);
                con.setDoOutput(true);
                con.setRequestProperty("Content-Type", "application/json");
                con.setFixedLengthStreamingMode(b.length);
                try (OutputStream s = con.getOutputStream()) {
                    s.write(b);
                }
            }
            if (con.getResponseCode() != 200) throw new IOException("HTTP " + con.getResponseCode());
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            try (InputStream s = con.getInputStream()) {
                byte[] trozo = new byte[8192];
                int n;
                while ((n = s.read(trozo)) > 0) {
                    if (out.size() + n > tope) throw new IOException("demasiado grande");
                    out.write(trozo, 0, n);
                }
            }
            return out.toString("UTF-8");
        } finally {
            con.disconnect();
        }
    }
}
