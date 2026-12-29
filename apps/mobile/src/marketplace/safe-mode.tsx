import type { DaemonSafeMode } from "@chef/domain";

import { safeModeText } from "./plugin-state";
import { SafeModeBannerView } from "./safe-mode-view";
import type { Market } from "./use-marketplace";

export function SafeModeBanner({
  market,
  safeMode,
  server,
  editable,
}: {
  readonly market: Market;
  readonly safeMode: DaemonSafeMode;
  readonly server: string;
  readonly editable: boolean;
}) {
  return (
    <SafeModeBannerView
      server={server}
      detail={safeModeText(safeMode, server)}
      busy={market.pending === "safe-mode"}
      onTurnOn={
        editable && safeMode.reason === "failed-start"
          ? () =>
              void market.run("safe-mode", { type: "set-plugin-safe-mode", on: false }, "plugins")
          : undefined
      }
    />
  );
}
