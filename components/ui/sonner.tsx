"use client"

import { useTheme } from "next-themes"
import { Toaster as Sonner, type ToasterProps } from "sonner"
import { CircleCheckIcon, InfoIcon, TriangleAlertIcon, OctagonXIcon, Loader2Icon } from "lucide-react"

const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme()

  return (
    <Sonner
      theme={theme as ToasterProps["theme"]}
      className="toaster group"
      icons={{
        success: (
          <CircleCheckIcon className="size-4" />
        ),
        info: (
          <InfoIcon className="size-4" />
        ),
        warning: (
          <TriangleAlertIcon className="size-4" />
        ),
        error: (
          <OctagonXIcon className="size-4" />
        ),
        loading: (
          <Loader2Icon className="size-4 animate-spin" />
        ),
      }}
      richColors
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "color-mix(in oklch, var(--foreground) 13%, transparent)",
          "--border-radius": "1rem",
        } as React.CSSProperties
      }
      toastOptions={{
        classNames: {
          toast:
            "cn-toast !rounded-2xl !border-foreground/[0.10] !backdrop-blur-2xl !shadow-[inset_0_1px_0_0_color-mix(in_oklch,var(--foreground)_16%,transparent),inset_0_-1px_0_0_oklch(0_0_0/0.35),0_8px_32px_-8px_oklch(0_0_0/0.7),0_0_40px_-12px_color-mix(in_oklch,var(--glow)_18%,transparent)]",
          title: "!font-medium !text-sm !tracking-tight",
          description: "!text-xs !text-muted-foreground",
          actionButton: "!rounded-lg !text-xs !font-medium",
          cancelButton: "!rounded-lg !text-xs !font-medium",
          closeButton:
            "!rounded-full !border-foreground/10 !bg-foreground/[0.06] hover:!bg-foreground/[0.12]",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
