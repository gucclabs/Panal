package lat.panal.app;

import android.content.pm.PackageInfo;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.Set;

/**
 * ¿Es esta la app que firmamos nosotros?
 *
 * El código de Panal es público y el APK también, así que cualquiera puede hacer
 * una copia con un ladrón de palabras dentro y repartirla por Telegram con el
 * mismo nombre y el mismo dibujo. Lo que no puede es firmarla con nuestra clave.
 * Esto mira con cuál va firmada, y si es otra, la app lo dice justo donde
 * importa: antes de crear o de escribir las doce palabras.
 *
 * NO PARA A QUIEN SEPA LO QUE HACE: basta con quitar esta comprobación antes de
 * recompilar. Para las copias hechas con una herramienta que solo añade lo suyo y
 * vuelve a firmar, que son casi todas, sí. Quien quiera estar seguro compara la
 * huella que publica panal.lat con la del archivo que se ha bajado.
 *
 * Solo en el APK directo. La de Google Play la firma Google con otra clave.
 */
@CapacitorPlugin(name = "Original")
public class Original extends Plugin {

    /** La huella de la clave de Panal: la misma que publica la web (`src/data/descarga.ts`). */
    private static final String HUELLA = "05A74CE76AD3203DF7B4347107EF0D776265CFF34856CF2E6CFAAEFC346C229C";

    /** `ajena: true` solo si se ha podido leer la firma y no es la nuestra. */
    @PluginMethod
    public void mirar(PluginCall call) {
        boolean ajena = false;
        try {
            PackageInfo yo = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), Actualizador.banderasDeFirma());
            Set<String> huellas = Actualizador.huellas(yo);
            ajena = !huellas.isEmpty() && !huellas.contains(HUELLA);
        } catch (Exception e) {
            // Sin poder leerla no se asusta a nadie.
        }
        JSObject r = new JSObject();
        r.put("ajena", ajena);
        call.resolve(r);
    }
}
