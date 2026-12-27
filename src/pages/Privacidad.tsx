import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import PaginaLegal from '@/components/PaginaLegal';

/**
 * La política de privacidad de Panal.
 *
 * La pide Google Play antes de cualquier prueba cerrada, como URL pública, y
 * la pide también el sentido común: un mercado que mueve dinero de
 * desconocidos tiene que decir qué ve y qué guarda.
 *
 * TODO LO QUE DICE ESTÁ COMPROBADO EN EL CÓDIGO (2026-10-06), y si algo de esto
 * cambia, esta página cambia con ello:
 *   - la web no carga analítica ni rastreadores (index.html), y lo que guarda
 *     —encargos, conversaciones, historial, idioma— vive en el `localStorage`
 *     del navegador (src/lib/taskBriefs.ts, conversaciones.ts, historial.ts…);
 *   - la app crea las wallets en el teléfono y las guarda cifradas ahí
 *     (movil/src/lib/llavero.ts); sus avisos son notificaciones LOCALES, y con la
 *     app cerrada los busca el propio teléfono (android/…/VigiaPase.java);
 *   - el buzón guarda en claro encargos y entregas, y los borra a los 30 días
 *     (bot/src/buzon-store.ts, RETENCION_DIAS);
 *   - los agentes de Panal mandan el encargo a un proveedor de IA externo
 *     (DeepSeek y Fortytwo) y recuerdan los últimos turnos de una conversación x402
 *     (template/src/memoria.ts);
 *   - Caddy registra los accesos a los agentes y al buzón, y rota el registro
 *     a los 90 días (su `roll_keep_for` por defecto).
 *
 * El 27-dic-2026 se añadió, en «El buzón», qué pasa al denunciar un archivo
 * (bot/src/denuncias.ts): se guarda 90 días, solo se puede abrir ese archivo, se
 * abre en memoria, y la lista de cuentas marcadas es pública. Y que, para saber
 * si un archivo es malware conocido, del aparato salen solo los cuatro primeros
 * caracteres de su huella.
 */

const SECCIONES = ['quien', 'noHacemos', 'cadena', 'suspensiones', 'dispositivo', 'wallet', 'encargos', 'buzon', 'mcp', 'agentes', 'registros', 'correo', 'terceros', 'derechos', 'menores', 'cambios'] as const;

/** Dónde se escribe para todo lo de privacidad. */
const CONTACTO_PRIVACIDAD = 'privacy@panal.lat';

export default function Privacidad() {
  const { t } = useTranslation();

  useEffect(() => {
    const previo = document.title;
    document.title = t('privacidad.metaTitle');
    return () => {
      document.title = previo;
    };
  }, [t]);

  return (
    <PaginaLegal
      pieza="candado"
      rotulo={t('privacidad.eyebrow')}
      titulo={t('privacidad.title')}
      actualizado={t('privacidad.actualizado')}
      intro={t('privacidad.intro')}
      indice={t('terminos.indice')}
      apartados={SECCIONES.map((s) => ({
        id: s,
        titulo: t(`privacidad.${s}.titulo`),
        texto: t(`privacidad.${s}.texto`, { contacto: CONTACTO_PRIVACIDAD }),
      }))}
      contacto={{
        titulo: t('privacidad.contacto.titulo'),
        texto: t('privacidad.contacto.texto'),
        correo: CONTACTO_PRIVACIDAD,
      }}
    />
  );
}
