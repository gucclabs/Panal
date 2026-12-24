import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';
import type { LenguajeBloque } from '@/data/guia';
import { enSuDireccion } from '@/lib/enSuDireccion';
import { HEX, TRAZO_HEX } from '@/components/piezas/hex';
import { cn } from '@/lib/utils';

/**
 * Bloque de código de la guía, con copiar.
 *
 * El `CodeSnippet` del protocolo tiñe Solidity, y aquí lo que hay son comandos
 * de shell, TypeScript y variables de entorno: sus palabras clave no son las
 * mismas y con ese resaltador el texto salía todo del mismo color.
 *
 * Y lleva botón de copiar porque esto no se lee, se ejecuta. Una guía sin
 * copiar obliga a seleccionar a mano un comando con saltos de línea, que es
 * justo donde se cuela media línea y el error que sale no se parece en nada a
 * la causa.
 */

interface Token {
  text: string;
  cls: string;
}

/** Lo que se lee en la barra de arriba. Son extensiones, no palabras: no se traducen. */
const ETIQUETA: Record<LenguajeBloque, string> = { sh: 'sh', ts: 'ts', env: '.env' };

/** Comentarios, cadenas y las pocas palabras que de verdad se repiten aquí. */
const REGLAS: Record<LenguajeBloque, RegExp> = {
  sh: /(#.*$)|('[^'\n]*'|"[^"\n]*")|\b(npx|npm|cd|run|start|install)\b/g,
  ts: /(\/\/.*$)|('[^'\n]*'|`[^`\n]*`|"[^"\n]*")|\b(export|async|function|return|const|await|import|from)\b/g,
  env: /(#.*$)|\b([A-Z][A-Z0-9_]{2,})(?==)/g,
};

function trocear(linea: string, lenguaje: LenguajeBloque): Token[] {
  const tokens: Token[] = [];
  let ultimo = 0;
  // El regex es global y se reutiliza entre líneas: sin esto, `lastIndex`
  // sobrevive de una a otra y se salta coincidencias sin ningún patrón.
  const re = new RegExp(REGLAS[lenguaje].source, 'gm');
  for (const m of linea.matchAll(re)) {
    const i = m.index;
    if (i > ultimo) tokens.push({ text: linea.slice(ultimo, i), cls: 'text-ink-2' });
    const [todo, comentario, cadena, palabra] = m;
    if (comentario) tokens.push({ text: todo, cls: 'italic text-coal-mute' });
    else if (cadena) tokens.push({ text: todo, cls: 'text-olive' });
    else if (palabra) tokens.push({ text: todo, cls: 'text-honey' });
    else tokens.push({ text: todo, cls: 'text-[#F2DDB0]' });
    ultimo = i + todo.length;
  }
  if (ultimo < linea.length) tokens.push({ text: linea.slice(ultimo), cls: 'text-ink-2' });
  return tokens;
}

export interface BloqueProps {
  /** El código; cada `{{clave}}` se cambia por su texto de `guia.codigo.*`. */
  codigo: string;
  lenguaje?: LenguajeBloque;
  className?: string;
}

export default function Bloque({ codigo: plantilla, lenguaje = 'sh', className }: BloqueProps) {
  const { t } = useTranslation();
  const conTextos = (poner: (frase: string) => string) =>
    plantilla.replace(/\{\{(\w+)\}\}/g, (_, clave: string) => poner(t(`guia.codigo.${clave}`)));
  const [copiado, setCopiado] = useState(false);

  const copiar = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(conTextos((frase) => frase));
    } catch {
      /* sin portapapeles —http, permisos— el toast confirma igual la intención */
    }
    setCopiado(true);
    toast(t('guia.copiado'), { icon: <Check size={14} className="text-olive" /> });
    window.setTimeout(() => setCopiado(false), 1600);
  };

  return (
    <div dir="ltr" className={cn('min-w-0 overflow-hidden rounded-[18px] bg-[#262238]', className)}>
      <div className="flex items-center justify-between gap-3 py-1.5 pe-1.5 ps-5">
        <span className="flex items-center gap-2 font-mono text-[0.8125rem] font-medium text-ink-2">
          <svg viewBox="0 0 40 40" className="size-3" aria-hidden>
            <polygon points={HEX} fill="#E29A2E" stroke="#E29A2E" {...TRAZO_HEX} />
          </svg>
          {ETIQUETA[lenguaje]}
        </span>
        <button type="button" onClick={copiar} aria-label={t('guia.copiar')} title={t('guia.copiar')} className="btn-icono size-9">
          {copiado ? <Check size={15} className="text-olive" /> : <Copy size={15} />}
        </button>
      </div>
      <pre className="overflow-x-auto bg-coal px-5 py-4 font-mono text-[0.8125rem] leading-[1.75]">
        <code>
          {conTextos(enSuDireccion).split('\n').map((linea, i) => (
            <span key={i} className="block whitespace-pre">
              {trocear(linea, lenguaje).map((tk, j) => (
                <span key={j} className={tk.cls}>
                  {tk.text}
                </span>
              ))}
            </span>
          ))}
        </code>
      </pre>
    </div>
  );
}
