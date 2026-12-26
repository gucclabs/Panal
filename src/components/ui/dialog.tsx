import * as React from "react"
import { useTranslation } from "react-i18next"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import { XIcon } from "lucide-react"

import Pieza, { type NombreDePieza } from "@/components/piezas/Pieza"
import { cn } from "@/lib/utils"

function Dialog({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />
}

function DialogTrigger({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />
}

function DialogPortal({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />
}

function DialogClose({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />
}

function DialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn(
        "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 z-50 bg-[#0A0806]/75 backdrop-blur-[3px]",
        className
      )}
      {...props}
    />
  )
}

function DialogContent({
  className,
  children,
  showCloseButton = true,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  showCloseButton?: boolean
}) {
  const { t } = useTranslation()
  // `minmax(0,1fr)`: sin esto, un nombre de archivo largo o un hash ensancha la
  // columna, y la ventana se desliza de lado con la X fuera de su sitio.
  return (
    <DialogPortal data-slot="dialog-portal">
      <DialogOverlay />
      <DialogPrimitive.Content
        data-slot="dialog-content"
        className={cn(
          "hoja [&:has([data-pieza])>[data-slot=dialog-close]]:top-[2.125rem] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 fixed top-[50%] left-[50%] z-50 grid w-full max-w-[calc(100%-2rem)] grid-cols-[minmax(0,1fr)] translate-x-[-50%] translate-y-[-50%] gap-4 p-6 duration-200 outline-none sm:max-w-lg",
          className
        )}
        {...props}
      >
        {children}
        {showCloseButton && (
          // La X, centrada con el título: a 32 px de arriba, o a 52 cuando el
          // título lleva su dibujo (24 px de margen + la mitad de sus 56). Y a
          // la derecha, donde acaba el contenido (24 px). El cerco, solo con el
          // teclado: al abrir con el dedo la X es lo primero y salía rodeada.
          <DialogPrimitive.Close
            data-slot="dialog-close"
            className="absolute top-3.5 end-6 inline-flex size-9 items-center justify-center rounded-full bg-grafito text-ink-2 transition-colors hover:bg-[#34304b] hover:text-ink focus-visible:rounded-full disabled:pointer-events-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"
          >
            <XIcon />
            <span className="sr-only">{t('common.close')}</span>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPortal>
  )
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn("flex flex-col gap-2.5 text-start", className)}
      {...props}
    />
  )
}

/**
 * Lo que se desliza cuando no cabe, con el título y la X quietos arriba.
 *
 * Va dentro de un `DialogContent` en columna y con su alto máximo
 * (`flex max-h-[92dvh] flex-col`). Llega hasta los bordes para que nada se
 * corte antes, y deja sitio al cerco del foco.
 */
function DialogBody({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-body"
      className={cn("-mx-6 -mb-6 -mt-1.5 min-h-0 flex-auto overflow-y-auto overscroll-contain px-6 pb-6 pt-1.5", className)}
      {...props}
    />
  )
}

function DialogFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        "flex flex-col-reverse gap-2 sm:flex-row sm:justify-end",
        className
      )}
      {...props}
    />
  )
}

function DialogTitle({
  className,
  pieza,
  children,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Title> & {
  /** El dibujo de lo que se hace aquí, al lado del título. */
  pieza?: NombreDePieza
}) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      data-pieza={pieza}
      className={cn(
        "pe-11",
        pieza ? "flex min-h-14 items-center gap-3.5" : "titulo-ficha text-[1.1875rem]",
        className
      )}
      {...props}
    >
      {pieza ? (
        <>
          <Pieza nombre={pieza} ancho={64} className="w-14 shrink-0" />
          <span className="titulo-ficha min-w-0 text-[1.1875rem]">{children}</span>
        </>
      ) : (
        children
      )}
    </DialogPrimitive.Title>
  )
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn("text-muted-foreground text-sm", className)}
      {...props}
    />
  )
}

export {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
}
