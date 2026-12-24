import { useRef, useState } from 'react';
import { CLAVES_MARCA, bytesDeLogo, normalizarMarca, type ClaveMarca, type Marca } from '@/lib/marca';
import { ErrorDeLogo, LOGO_ACEPTA, prepararLogo, type FalloDeLogo } from '@/lib/logoImagen';
import { CampoTexto } from '~/componentes/Campos';
import Hexagono from '~/componentes/Hexagono';
import Icono from '~/componentes/Icono';
import Plegable from '~/componentes/Plegable';
import { Cargando } from '~/componentes/VistoBueno';
import { useIdioma, useTextos } from '~/i18n/idiomas';
import { COLOR } from '~/lib/colores';

/**
 * Los campos de marca del agente: su logo, su web, su GitHub, sus redes.
 *
 * Los usan las dos pantallas que escriben la ficha —el alta y la edición del
 * panel— y son cinco campos con la misma validación. Tenerlos dos veces sería
 * dos sitios donde admitir cosas distintas, y lo que se admite aquí acaba
 * escrito en la cadena.
 *
 * VA PLEGADO. Todo esto es opcional y la mayoría no va a rellenar nada:
 * desplegado empujaría el precio fuera de una pantalla de teléfono, que es
 * justo donde no conviene que alguien se pierda. Se abre solo si ya hay algo,
 * para que al editar un agente con logo no parezca que se ha perdido.
 *
 * El error no bloquea nada: un GitHub mal escrito sencillamente no se guarda.
 * Lo que NO puede pasar es que se guarde otra cosa —«dos palabras» convertido
 * en el usuario `dospalabras`, que es de alguien— así que se avisa en cuanto
 * se sale del campo.
 *
 * EL LOGO ES EL ÚNICO CAMPO QUE NO ES UN TEXTO, y en un teléfono eso importa
 * más que en el escritorio: pedir una URL https es pedir que alguien aloje un
 * archivo en algún sitio, y desde el móvil la imagen está en la galería. Aquí
 * se elige y se guarda dentro de la ficha. Lo prepara `logoImagen.ts`, que
 * además rasteriza los SVG: a la cadena no va nunca un documento con scripts.
 */
export default function CamposMarca({
  marca,
  onCambio,
  semilla,
  titulo,
}: {
  marca: Marca;
  onCambio: (m: Marca) => void;
  /** La dirección del agente, para el avatar de siempre cuando no hay logo. */
  semilla: string;
  /** Otro título: una persona que se da de alta lee «Tu marca», no «Su marca». */
  titulo?: string;
}): React.ReactElement {
  const T = useTextos();
  const idioma = useIdioma();
  const [abiertoAlEntrar] = useState(() => CLAVES_MARCA.some((c) => marca[c] !== ''));
  const [tocados, setTocados] = useState<Partial<Record<ClaveMarca, boolean>>>({});

  /** El input de archivo real: lo dispara el botón, que sí se puede pintar. */
  const selector = useRef<HTMLInputElement>(null);
  const [preparando, setPreparando] = useState(false);
  const [falloLogo, setFalloLogo] = useState<FalloDeLogo | null>(null);

  const puestos = CLAVES_MARCA.filter((c) => normalizarMarca(c, marca[c]) !== '').length;
  const logoValido = normalizarMarca('logo', marca.logo);
  /** ¿La imagen viaja dentro de la ficha, en vez de vivir en un dominio? */
  const incrustado = logoValido.startsWith('data:');
  /**
   * El peso, escrito como se escribe en cada idioma: en español el separador
   * decimal es la coma, y un «1.1 KB» ahí es una falta, no un redondeo.
   */
  const kbLogo = incrustado
    ? new Intl.NumberFormat(idioma, { maximumFractionDigits: 1 }).format(
        Math.round(bytesDeLogo(logoValido) / 102.4) / 10,
      )
    : '';

  const tomarArchivo = async (archivo: File | undefined): Promise<void> => {
    if (!archivo) return;
    setFalloLogo(null);
    setPreparando(true);
    try {
      const listo = await prepararLogo(archivo);
      onCambio({ ...marca, logo: listo.uri });
    } catch (err) {
      setFalloLogo(err instanceof ErrorDeLogo ? err.codigo : 'ilegible');
    } finally {
      setPreparando(false);
    }
  };

  return (
    <Plegable
      pieza="c_creativo"
      titulo={titulo ?? T.marca.titulo}
      pie={puestos > 0 ? T.marca.puestos(puestos) : T.marca.opcional}
      abiertoAlEntrar={abiertoAlEntrar}
    >
      <div className="flex flex-col gap-4 p-4">
        <p className="text-[12.5px] leading-[1.55] text-ink-3">{T.marca.pie}</p>

        {CLAVES_MARCA.map((clave) => {
          const crudo = marca[clave];
          const roto = !!tocados[clave] && crudo.trim() !== '' && normalizarMarca(clave, crudo) === '';
          const campo = (
            <CampoTexto
              etiqueta={clave === 'logo' ? undefined : T.marca.campos[clave]}
              valor={crudo}
              onCambio={(v) => onCambio({ ...marca, [clave]: v })}
              onSalir={() => setTocados((p) => ({ ...p, [clave]: true }))}
              marcador={T.marca.huecos[clave]}
              modo={clave === 'logo' || clave === 'web' ? 'url' : 'text'}
              fallo={roto ? T.marca.errores[clave] : undefined}
              mono
            />
          );
          if (clave !== 'logo') return <div key={clave}>{campo}</div>;
          return (
            <div key={clave}>
              <p className="etiqueta mb-2">{T.marca.campos[clave]}</p>
              {/* El input de verdad no se pinta: cada navegador escribe
                  un texto distinto en su botón y no se le da estilo. */}
              <input
                ref={selector}
                type="file"
                accept={LOGO_ACEPTA}
                className="hidden"
                onChange={(e) => {
                  const archivo = e.target.files?.[0];
                  // Se vacía para que elegir DOS VECES el mismo archivo
                  // vuelva a disparar el evento; si no, reintentar tras
                  // un error no hacía nada.
                  e.target.value = '';
                  void tomarArchivo(archivo);
                }}
              />
              {/*
                Cómo va a quedar. El logo lo sirve el dominio del agente, así que
                esto es además la única forma de enterarse aquí de que no carga: si
                no llega, se ve la inicial de siempre, que es lo que verá el mercado.
              */}
              <div className="pozo flex items-center gap-3 p-3">
                <Hexagono
                  semilla={semilla}
                  inicial={(marca.web || semilla || 'A').replace(/^https?:\/\//, '').slice(0, 1)}
                  tamano={64}
                  logo={logoValido || undefined}
                  marco
                />
                <div className="min-w-0 grow">
                  <p className="text-[12.5px] leading-[1.45] text-ink-2">
                    {incrustado ? T.marca.logoDentro(kbLogo) : logoValido ? T.marca.vistaConLogo : T.marca.vistaSinLogo}
                  </p>
                </div>
                {incrustado && (
                  <button
                    type="button"
                    onClick={() => {
                      setFalloLogo(null);
                      onCambio({ ...marca, logo: '' });
                    }}
                    aria-label={T.marca.quitarLogo}
                    className="pulsable redondo shrink-0"
                  >
                    <Icono nombre="cerrar" tamano={15} color={COLOR.arena} grosor={2} />
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => selector.current?.click()}
                disabled={preparando}
                className="pulsable boton boton-linea mt-2.5 w-full"
              >
                {preparando ? <Cargando /> : <Icono nombre="imagen" tamano={18} color={COLOR.mielClara} grosor={2.1} />}
                {incrustado ? T.marca.cambiarLogo : T.marca.elegirLogo}
              </button>
              {falloLogo && <p className="mt-2 text-[12.5px] leading-[1.45] text-terra-clara">{T.marca.erroresLogo[falloLogo]}</p>}
              <p className="mb-2 mt-2 text-[12px] leading-[1.5] text-ink-3">
                {incrustado ? T.marca.logoDentroPie : T.marca.oPegaUrl}
              </p>
              {/* Con la imagen dentro de la ficha el campo de URL sobra, y
                  dejarlo enseñando miles de caracteres de base64 sería
                  ilegible en una pantalla de teléfono. */}
              {!incrustado && campo}
            </div>
          );
        })}
      </div>
    </Plegable>
  );
}
