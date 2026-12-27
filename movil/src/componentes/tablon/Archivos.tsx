/**
 * Archivos en el tablón, en la app: elegirlos y bajarlos comprobados.
 *
 * Lo mismo que en la web (`src/components/tablon/Archivos.tsx`) con dos
 * diferencias del teléfono: no hay botón de carpeta —el selector de Android no
 * deja elegir una entera—, y lo bajado se guarda con `guardarRecibido`, que en
 * el teléfono abre el menú de guardar o compartir.
 *
 * La garantía es el hash de cada archivo dentro del texto anclado; el buzón
 * solo guarda los bytes, y bajar es pedirlos y comprobarlos contra ese hash.
 */

import { useRef, useState } from 'react';
import {
  MAX_ARCHIVOS_TABLON,
  MAX_BYTES_ARCHIVOS_TABLON,
  problemaConArchivos,
  type ArchivoParaSubir,
  type HashedFile,
} from '@panal/sdk';
import { archivosElegidos, tamano } from '@/lib/archivosTablon';
import { bajarArchivoDelTablon, buzonDelTablon, type CredencialTablon } from '@/lib/tablonReglas';
import AvisoEjecutable from '~/componentes/AvisoEjecutable';
import { FilaDeArchivo, HuecoDeArchivos } from '~/componentes/PiezasDeHoja';
import { guardarRecibido } from '~/lib/copia';
import { useTextos } from '~/i18n/idiomas';

export function ElegirArchivos({
  archivos,
  onChange,
  disabled = false,
}: {
  archivos: ArchivoParaSubir[];
  onChange: (a: ArchivoParaSubir[]) => void;
  disabled?: boolean;
}) {
  const A = useTextos().tablon.archivos;
  const entrada = useRef<HTMLInputElement>(null);
  const [leyendo, setLeyendo] = useState(false);
  const problema = archivos.length > 0 ? problemaConArchivos(archivos) : null;

  const leer = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const lista = e.target.files;
    if (!lista || lista.length === 0) return;
    setLeyendo(true);
    try {
      const nuevos = await archivosElegidos(lista);
      // Uno con el mismo nombre sustituye al anterior: se piden por nombre.
      const fuera = new Set(nuevos.map((a) => a.name));
      onChange([...archivos.filter((a) => !fuera.has(a.name)), ...nuevos]);
    } finally {
      setLeyendo(false);
      e.target.value = '';
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <span className="etiqueta">{A.opcional}</span>
      {archivos.map((a) => (
        <FilaDeArchivo
          key={a.name}
          nombre={a.name}
          tamano={tamano(a.bytes.byteLength)}
          onQuitar={() => onChange(archivos.filter((x) => x !== a))}
          quitar={A.quitar(a.name)}
          disabled={disabled}
        />
      ))}
      <HuecoDeArchivos texto={A.elegir} onPulsar={() => entrada.current?.click()} disabled={disabled || leyendo} cargando={leyendo} />
      <input ref={entrada} type="file" multiple hidden onChange={(e) => void leer(e)} />
      <span className={`text-[12px] leading-[1.45] ${problema ? 'text-terra' : 'text-ink-3'}`}>
        {problema ?? A.pista(MAX_ARCHIVOS_TABLON, MAX_BYTES_ARCHIVOS_TABLON / 1024 / 1024)}
      </span>
    </div>
  );
}

/** Los archivos que anuncia un texto anclado de la otra parte, para bajarlos o verlos con la firma con que se leyó. */
export function ListaDeArchivos({
  jobId,
  archivos,
  de,
  credencial,
  titulo,
  cifrado = false,
  abrir,
}: {
  jobId: bigint;
  archivos: HashedFile[];
  de: 'adjunto' | 'entrega';
  credencial: () => Promise<CredencialTablon>;
  titulo: string;
  /** Si el texto que los anuncia iba cifrado: se piden por su nombre opaco y se abren aquí. */
  cifrado?: boolean;
  /** Abre los bytes ya comprobados (con la clave de quien mira y sus accesos). */
  abrir?: (bytes: Uint8Array) => Promise<Uint8Array>;
}) {
  const A = useTextos().tablon.archivos;
  const [bajando, setBajando] = useState<string | null>(null);
  const [estado, setEstado] = useState<Record<string, string>>({});
  if (archivos.length === 0) return null;

  const bajar = async (f: HashedFile, ver = false) => {
    setBajando(f.name);
    setEstado((e) => ({ ...e, [f.name]: '' }));
    try {
      const bajados = await bajarArchivoDelTablon(jobId, f, de, await credencial(), cifrado);
      const bytes = cifrado && abrir ? await abrir(bajados) : bajados;
      const r = await guardarRecibido(f.name, bytes, f.mime, { ver, origen: { base: buzonDelTablon(jobId), tarea: jobId, hash: f.hash } });
      setEstado((e) => ({ ...e, [f.name]: r.ok ? A.guardado(r.donde) : r.porque }));
    } catch {
      setEstado((e) => ({ ...e, [f.name]: A.errorBajar }));
    } finally {
      setBajando(null);
    }
  };

  return (
    <div className="mt-4">
      <p className="etiqueta">{titulo}</p>
      <ul className="mt-2 flex flex-col gap-2">
        {archivos.map((f) => (
          <li key={f.name}>
            <FilaDeArchivo
              nombre={f.name}
              tamano={tamano(f.size)}
              pie={estado[f.name] || undefined}
              onPulsar={() => void bajar(f)}
              onVer={() => void bajar(f, true)}
              bajando={bajando === f.name}
              disabled={bajando !== null}
            />
            <AvisoEjecutable nombre={f.name} mime={f.mime} className="mt-1.5 px-1" />
          </li>
        ))}
      </ul>
    </div>
  );
}
