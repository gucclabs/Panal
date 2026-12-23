import * as React from "react"

import { cn } from "@/lib/utils"

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "campo h-11 w-full min-w-0 px-4 py-2 text-[0.9375rem] disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-terra",
        className
      )}
      {...props}
    />
  )
}

export { Input }
