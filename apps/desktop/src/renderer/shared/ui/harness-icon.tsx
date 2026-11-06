import type { AgentHarnessId } from "@chef/domain";
import type { SVGProps } from "react";

type IconProps = Pick<SVGProps<SVGSVGElement>, "className" | "aria-hidden">;

// SAFETY: brand mark, Pi's own from pi.dev/favicon.svg, the pixel logo of earendil-works/pi-mono (MIT), scaled to a 24px grid.
function IconPi(props: IconProps) {
  return (
    <svg width="24" height="24" viewBox="-3 -3 30 30" fill="currentColor" {...props}>
      <path d="M18 12h-6V6H0V0h18v12Z" />
      <path d="M24 24h-6V12h6v12Z" />
      <path d="M6 24H0V6h6v6h6v6H6v6Z" />
    </svg>
  );
}

export function HarnessIcon({ harnessId, ...props }: IconProps & { harnessId: AgentHarnessId }) {
  switch (harnessId) {
    case "pi":
      return <IconPi {...props} />;
  }
}
