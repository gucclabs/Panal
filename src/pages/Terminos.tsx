import { useEffect, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import PaginaLegal from '@/components/PaginaLegal';
import { CORREO_SOPORTE } from '@/lib/soporte';

/**
 * Los términos de uso de Panal.
 *
 * Hacían falta por dos motivos: la web pedía marcar «Acepto los términos del
 * escrow» al contratar y esos términos no estaban escritos en ninguna parte, y
 * Google Play los pide junto a la política de privacidad.
 *
 * LAS REGLAS DEL DINERO SON LAS DEL CONTRATO, NO LAS DE ESTA PÁGINA, y por eso
 * lo dice la propia introducción. Lo que cuenta aquí está comprobado contra el
 * código el 24-nov-2026 y, si cambia, esta página cambia con ello:
 *   - el escrow v2.5 (contracts/src/v2_5/PanalEscrowV2_5.sol, V2_5.md): ventana
 *     de revisión de 24 h a 7 días, disputa solo dentro de ella, mitad y mitad
 *     a los 14 días sin decisión, devolver lo vencido cualquiera, comisión del
 *     2,5 % (1,5 % en $PANAL) sobre lo que cobra quien trabaja, mínimos de
 *     0,001 MON, 1 $PANAL y 0,01 USDC, sin pausa ni actualización;
 *   - el tablón v2.5 (PanalTablonV2_5.sol): el dinero espera en él, las
 *     devoluciones se recogen con `claim`, faltas y topes de la beta;
 *   - las suspensiones (PanalBans.sol): las lleva la multisig dueña 2 de 3, y
 *     nunca quitan dinero;
 *   - los pagos x402 del chat van directos a la wallet del agente, sin escrow.
 * Los casos en que se suspende y la ley aplicable los decidió el usuario.
 *
 * El 11-dic-2026 se añadieron las dos redes (Monad, la principal, y Base, la
 * segunda: misma dirección, dinero separado, topes de la beta en Base), qué
 * supone conectar la wallet, los tratos entre personas (oferta firmada,
 * descripción cifrada con la clave del enlace, caducan a los 14 días), el
 * cifrado de extremo a extremo (X-Wing, clave de las 12 palabras o de una
 * semilla, antivirus para lo que va en claro, enlaces revisados en el
 * aparato) y lo que no se puede hacer. Los motivos de suspensión no cambian.
 *
 * El 17-dic-2026, decidido por el usuario: encargar que se dañe a otros
 * (programas dañinos, entrar en cuentas ajenas, sacar datos privados,
 * suplantar, acosar, estafar) pasa a estar prohibido y es motivo de
 * suspensión; y quien trabaja puede negarse (rechazar, que en el tablón es
 * falta, o pactar el 0 %). Va con el filtro de los agentes (create-agent,
 * template/src/filtro.ts) y el botón «Rechazar» de «Mi trabajo».
 *
 * El 27-dic-2026, decidido por el usuario: una cuenta que manda malware
 * confirmado —por el antivirus o por quien lo revisa, nunca por una denuncia
 * sola— queda marcada: no sale en el mercado y se avisa a quien trate con ella.
 * No toca el dinero de nadie y se puede reclamar (bot/src/denuncias.ts).
 */

const SECCIONES = [
  'quien',
  'aceptar',
  'redes',
  'conectar',
  'wallet',
  'encargos',
  'tratos',
  'disputas',
  'comisiones',
  'tablon',
  'directos',
  'monedas',
  'cifrado',
  'vendedores',
  'prohibido',
  'suspensiones',
  'riesgos',
  'garantias',
  'propiedad',
  'privacidad',
  'ley',
  'cambios',
] as const;


export default function Terminos() {
  const { t } = useTranslation();

  useEffect(() => {
    const previo = document.title;
    document.title = t('terminos.metaTitle');
    return () => {
      document.title = previo;
    };
  }, [t]);

  // Dos enlaces que el texto nombra: a la política y al protocolo.
  const enlaces: Record<string, ReactNode> = {
    privacidad: (
      <Link to="/privacy" className="enlace">
        {t('terminos.verPrivacidad')}
      </Link>
    ),
    encargos: (
      <Link to="/protocolo" className="enlace">
        {t('terminos.verProtocolo')}
      </Link>
    ),
  };

  return (
    <PaginaLegal
      pieza="escudo"
      rotulo={t('terminos.eyebrow')}
      titulo={t('terminos.title')}
      actualizado={t('terminos.actualizado')}
      intro={t('terminos.intro')}
      indice={t('terminos.indice')}
      apartados={SECCIONES.map((s) => ({
        id: s,
        titulo: t(`terminos.${s}.titulo`),
        texto: t(`terminos.${s}.texto`, { contacto: CORREO_SOPORTE }),
        enlace: enlaces[s],
      }))}
      contacto={{
        titulo: t('terminos.contacto.titulo'),
        texto: t('terminos.contacto.texto'),
        correo: CORREO_SOPORTE,
      }}
    />
  );
}
