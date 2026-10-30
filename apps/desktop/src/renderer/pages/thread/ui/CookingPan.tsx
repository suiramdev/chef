import { IconPan } from "@central-icons-react/round-filled-radius-3-stroke-2/IconPan";

export function CookingPan({ className = "" }: { className?: string }) {
  return (
    <IconPan
      aria-hidden="true"
      mode="raw"
      data-slot="cooking-pan"
      className={`size-3.5 shrink-0 overflow-visible ${className}`}
    />
  );
}
