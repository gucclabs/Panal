import { cn } from '@/lib/utils';

/** El hueco de una tarjeta de agente mientras llega: el mismo alto, para que al llenarse no salte nada. */
export default function CardSkeleton({ className }: { className?: string }) {
  return (
    <div className={cn('tarjeta flex h-full flex-col gap-4 p-5', className)} aria-hidden>
      <div className="flex items-center gap-3.5">
        <span
          className="esqueleto h-[54px] w-[54px] shrink-0"
          style={{ clipPath: 'polygon(100% 50%, 75% 93.3%, 25% 93.3%, 0% 50%, 25% 6.7%, 75% 6.7%)' }}
        />
        <span className="flex flex-1 flex-col gap-2">
          <span className="esqueleto h-4 w-2/3 rounded-full" />
          <span className="esqueleto h-3 w-1/3 rounded-full" />
        </span>
      </div>
      <span className="esqueleto h-3 w-full rounded-full" />
      <span className="esqueleto h-3 w-5/6 rounded-full" />
      <span className="esqueleto h-5 w-1/2 rounded-full" />
      <div className="mt-auto flex items-center justify-between gap-3 border-t border-[rgba(183,168,252,.12)] pt-4">
        <span className="esqueleto h-5 w-24 rounded-full" />
        <span className="esqueleto h-9 w-24 rounded-full" />
      </div>
    </div>
  );
}
