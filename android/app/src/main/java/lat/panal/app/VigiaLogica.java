package lat.panal.app;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.text.NumberFormat;
import java.util.Locale;
import java.util.Map;

/**
 * Qué merece un aviso con la app cerrada, sin red ni Android.
 *
 * Son las reglas de `src/lib/campana.ts`, que es quien manda: la campana y la
 * persiana tienen que contar lo mismo. No se pueden compartir —aquí no hay
 * JavaScript hasta que se abre la app—, así que `movil/test/vigia.test.mjs`
 * compila este archivo y compara las dos, caso por caso.
 */
final class VigiaLogica {

    private VigiaLogica() {}

    static final long DIA = 86_400_000L;

    /** Un aviso de un anuncio: su nombre, desde cuándo y si es el del último día. */
    static final class DeAnuncio {
        final String id;
        final long cuando;
        final boolean ultimoDia;

        DeAnuncio(String id, long cuando, boolean ultimoDia) {
            this.id = id;
            this.cuando = cuando;
            this.ultimoDia = ultimoDia;
        }
    }

    /** Lo que hay que contar de un encargo tal como está, o `null` si nada. (`motivoDe`) */
    static String motivo(boolean paga, String estado, String cierre, boolean aceptado) {
        switch (estado) {
            case "open":
                if (!paga) return "encargo";
                return aceptado ? "aceptado" : null;
            case "delivered":
                return paga ? "entregado" : null;
            case "disputed":
                return "disputa";
            case "completed":
                if ("Arbitrated".equals(cierre) || "AutoArbitrated".equals(cierre) || "DisputeExpired".equals(cierre)) return "resuelta";
                if ("Mutual".equals(cierre)) return "acuerdo";
                if (!paga) return "cobrado";
                return "Timeout".equals(cierre) ? "liberado" : null;
            case "cancelled":
                if (!paga) return "Rejected".equals(cierre) ? null : "cancelado";
                return "Rejected".equals(cierre) || "Expired".equals(cierre) ? "devuelto" : null;
            default:
                return null;
        }
    }

    /**
     * A dónde lleva el aviso de un encargo: a lo que cuenta, abierto. (`rutaDe`)
     * Quien paga lo ve en el expediente; quien trabaja, en su panel, y lo que
     * acaba en dinero suyo, donde se retira.
     */
    static String ruta(boolean paga, String motivo, String id, String yo) {
        if (paga) return "/expediente/" + id + ("entregado".equals(motivo) ? "?ver=entrega" : "");
        if ("cobrado".equals(motivo)) return "/panel/" + yo;
        if ("resuelta".equals(motivo) || "acuerdo".equals(motivo)) return "/guardia/" + yo;
        return "/panel/" + yo + "?encargo=" + id;
    }

    /** Un mensaje nuevo: la conversación, abierta. (`rutaDe`) */
    static String rutaDeMensaje(boolean paga, String id, String yo) {
        return paga ? "/expediente/" + id + "?ver=conversacion" : "/panel/" + yo + "?encargo=" + id + "&ver=conversacion";
    }

    /** El aviso que da un anuncio ahora, o `null`. Las horas en milisegundos; `null`, sin fecha. (`avisosDeAnuncios`) */
    static DeAnuncio anuncio(String id, long publicado, Long desde, Long hasta, long ahora) {
        if (publicado > ahora || (hasta != null && ahora >= hasta)) return null;
        boolean abierto = (desde != null || hasta != null) && (desde == null || ahora >= desde);
        long cuando = Math.max(publicado, abierto && desde != null ? desde : 0L);
        if (hasta != null) {
            long acaba = hasta - DIA;
            if (ahora >= acaba && acaba - cuando > 2 * DIA) return new DeAnuncio("anuncio:" + id + ":acaba", acaba, true);
        }
        return new DeAnuncio("anuncio:" + id, cuando, false);
    }

    /** «#31 · V3»: el número como lo enseña la app. (`etiquetaTarea`) */
    static String numero(long id) {
        if (id >= 2_000_000_000L && id < 3_000_000_000L) return "#" + (id - 2_000_000_000L) + " · Base";
        return id >= 1_000_000_000L ? "#" + (id - 1_000_000_000L) + " · V3" : "#" + id;
    }

    /**
     * El número con el que Android conoce el aviso de un encargo. El mismo que
     * usa la app abierta (`idDe`, en `avisos.ts`): así, si los dos avisan de lo
     * mismo, uno sustituye al otro en la persiana en vez de salir dos veces.
     */
    static int numeroDeAviso(long encargo, String motivo) {
        int hueco;
        switch (motivo) {
            case "entregado":
                hueco = 0;
                break;
            case "disputa":
                hueco = 4;
                break;
            case "cobrado":
                hueco = 5;
                break;
            case "encargo":
                hueco = 6;
                break;
            case "aceptado":
                hueco = 7;
                break;
            default:
                // Los cierres: de cada encargo solo hay uno.
                hueco = 8;
        }
        return (int) ((encargo * 10 + hueco) % 2_147_483_647L);
    }

    /** El de la alarma «quedan 6 h», que pone la página: el hueco 1 de `idDe`. */
    static int numeroDeCuentaAtras(long encargo) {
        return (int) ((encargo * 10 + 1) % 2_147_483_647L);
    }

    /**
     * ¿Ya no espera la revisión de quien paga? Solo con los estados que se
     * conocen: ante uno nuevo se deja la alarma, que un aviso de más es mejor que
     * quedarse sin el que avisa del plazo.
     */
    static boolean sobraLaCuentaAtras(String estado) {
        return "completed".equals(estado) || "cancelled".equals(estado) || "disputed".equals(estado);
    }

    /** El de lo que no es un encargo: un mensaje, un anuncio, un regalo. */
    static int numeroDeOtro(String id) {
        return (id.hashCode() & 0x3fffffff) | 0x40000000;
    }

    /** «35 USDC», con los puntos del idioma y como mucho seis decimales. */
    static String importe(String unidades, int decimales, String moneda, Locale idioma) {
        NumberFormat f = NumberFormat.getInstance(idioma);
        f.setMaximumFractionDigits(6);
        f.setRoundingMode(RoundingMode.HALF_UP);
        return f.format(new BigDecimal(unidades).movePointLeft(decimales)) + "\u00a0" + moneda;
    }

    /** Pone los datos en los huecos: «El encargo {{n}} se canceló». Lo que falte, vacío. */
    static String rellenar(String plantilla, Map<String, String> datos) {
        StringBuilder s = new StringBuilder();
        int i = 0;
        while (true) {
            int a = plantilla.indexOf("{{", i);
            int z = a < 0 ? -1 : plantilla.indexOf("}}", a);
            if (z < 0) return s.append(plantilla, i, plantilla.length()).toString();
            String v = datos.get(plantilla.substring(a + 2, z));
            s.append(plantilla, i, a).append(v == null ? "" : v);
            i = z + 2;
        }
    }

    /**
     * Si algo se cuenta ahora. Lo de hace más de cinco días ya no es noticia en la
     * persiana (en la campana sigue). Y de noche solo suena lo que no puede
     * esperar: un descuento a las tres de la mañana se cuenta a las ocho.
     */
    static boolean toca(String clase, long cuando, long ahora, int hora) {
        if (cuando > ahora || ahora - cuando > 5 * DIA) return false;
        boolean urge = "dinero".equals(clase) || "mensajes".equals(clase);
        return urge || (hora >= 8 && hora < 22);
    }

    static String corta(String direccion) {
        return direccion.length() < 12 ? direccion : direccion.substring(0, 6) + "…" + direccion.substring(direccion.length() - 4);
    }
}
