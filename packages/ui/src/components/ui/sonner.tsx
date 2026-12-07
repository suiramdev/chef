import { useTheme } from "next-themes"
import { Toaster as Sonner, type ToasterProps } from "sonner"
import { IconCircleCheck } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCircleCheck"
import { IconCircleInfo } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCircleInfo"
import { IconCircleX } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCircleX"
import { IconExclamationTriangle } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconExclamationTriangle"
import { SpinningLoader } from "./spinner"

const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme()

  return (
    <Sonner
      theme={theme as ToasterProps["theme"]}
      className="toaster group"
      icons={{
        success: (
          <IconCircleCheck className="size-4" />
        ),
        info: (
          <IconCircleInfo className="size-4" />
        ),
        warning: (
          <IconExclamationTriangle className="size-4" />
        ),
        error: (
          <IconCircleX className="size-4" />
        ),
        loading: (
          <SpinningLoader className="size-4" />
        ),
      }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "var(--radius)",
        } as React.CSSProperties
      }
      toastOptions={{
        classNames: {
          toast: "cn-toast",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
