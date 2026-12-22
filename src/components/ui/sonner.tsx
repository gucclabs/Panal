import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
} from "lucide-react"
import { useTranslation } from "react-i18next"
import { Toaster as Sonner, type ToasterProps } from "sonner"

const Toaster = ({ ...props }: ToasterProps) => {
  const { t } = useTranslation()
  return (
    <Sonner
      containerAriaLabel={t("common.avisos")}
      // La web es oscura siempre. Con el tema del sistema, a quien lo tiene claro
      // la segunda línea del aviso le salía en gris oscuro sobre fondo oscuro.
      theme="dark"
      className="toaster group"
      icons={{
        success: <CircleCheckIcon className="size-4" />,
        info: <InfoIcon className="size-4" />,
        warning: <TriangleAlertIcon className="size-4" />,
        error: <OctagonXIcon className="size-4" />,
        loading: <Loader2Icon className="size-4 animate-spin" />,
      }}
      style={
        {
          "--normal-bg": "#1d192c",
          "--normal-text": "#f2effa",
          "--normal-border": "rgba(183,168,252,.2)",
          "--border-radius": "16px",
          // Sonner trae su propia letra, la del sistema: los avisos no parecían de aquí.
          fontFamily: "inherit",
        } as React.CSSProperties
      }
      {...props}
    />
  )
}

export { Toaster }
