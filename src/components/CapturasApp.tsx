import { cn } from '@/lib/utils';

/**
 * El marco de teléfono para las capturas de la app (`lib/capturasApp.ts`).
 */

/** Las capturas miden 540 × 1140. */
const PROPORCION = '540 / 1140';

/**
 * Un teléfono con una captura dentro: marco oscuro, esquinas redondeadas y la
 * sombra justa para que despegue del fondo, claro u oscuro.
 */
export function Telefono({ src, alt, className }: { src: string; alt: string; className?: string }) {
  return (
    <div
      className={cn(
        'relative rounded-[2.1rem] border-2 border-[#3A342B] bg-[#0D0B09] p-[0.45rem] shadow-[0_30px_50px_-22px_#000]',
        className,
      )}
    >
      <img
        src={src}
        alt={alt}
        width={540}
        height={1140}
        loading="lazy"
        decoding="async"
        className="block w-full rounded-[1.7rem] bg-[#121019]"
        style={{ aspectRatio: PROPORCION }}
      />
    </div>
  );
}
