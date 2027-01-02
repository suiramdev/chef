import { IconHourglass } from "@pixilui/icons/react/hourglass";
import { useMemo } from "react";

import { qrMatrix } from "../lib/qr";

export function PairingQr({ link, expired }: { link: string; expired: boolean }) {
  const { size, path } = useMemo(() => qrMatrix(link), [link]);
  const modules = `transition-opacity duration-200 motion-reduce:transition-none ${expired ? "opacity-30" : ""}`;

  return (
    <div
      className={`relative size-52 shrink-0 overflow-hidden rounded-container ${expired ? "bg-muted" : ""}`}
      data-testid="pairing-qr"
    >
      <svg
        role="img"
        aria-label={expired ? "Expired pairing QR code" : "Pairing QR code"}
        viewBox={`0 0 ${size} ${size}`}
        shapeRendering="crispEdges"
        className="size-full"
      >
        {!expired && (
          // oxlint-disable-next-line shadcn/no-raw-colors -- cameras need dark modules on a white tile in every theme
          <rect width={size} height={size} fill="white" />
        )}
        {/* oxlint-disable-next-line shadcn/no-raw-colors -- cameras need dark modules on a white tile in every theme */}
        <path d={path} fill="black" className={modules} />
      </svg>
      {expired && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-body weight-semibold text-foreground">
          <IconHourglass aria-hidden="true" className="size-6" />
          Expired
        </div>
      )}
    </div>
  );
}
