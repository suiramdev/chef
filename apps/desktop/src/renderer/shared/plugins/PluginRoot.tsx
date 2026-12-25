import { LoadingText } from "@chef/ui/components/spinner";
import { Fragment, type ReactNode, useEffect } from "react";
import { toast } from "sonner";

import { desktop } from "../api";
import { startPlugins, usePluginHost } from "./host";

export function PluginRoot({
  chefPaths,
  children,
}: {
  chefPaths: ReadonlySet<string>;
  children: ReactNode;
}) {
  const ready = usePluginHost((state) => state.ready);
  const syncs = usePluginHost((state) => state.syncs);
  const drawing = usePluginHost((state) => state.drawing);
  const daemonSafeMode = usePluginHost((state) => state.daemonSafeMode?.reason);
  const safeMode = usePluginHost((state) => state.safeMode);

  useEffect(() => startPlugins(chefPaths), [chefPaths]);

  useEffect(() => {
    if (ready) desktop.pluginsReady();
  }, [ready, syncs]);

  useEffect(() => {
    if (daemonSafeMode === "failed-start")
      toast.warning("Plug-ins are off in Chef’s local service", {
        description:
          "It didn’t finish starting with them twice in a row. Check them in Marketplace › Plug-ins.",
        duration: Number.POSITIVE_INFINITY,
        closeButton: true,
      });
  }, [daemonSafeMode]);

  useEffect(() => {
    if (safeMode === "failed-start")
      toast.warning("Chef started in safe mode", {
        description:
          "Chef didn’t finish starting with your plug-ins, so their interfaces are off. Check them in Marketplace › Plug-ins.",
        duration: Number.POSITIVE_INFINITY,
        closeButton: true,
      });
  }, [safeMode]);

  if (!ready)
    return (
      <div role="status" className="flex h-svh items-center justify-center p-8">
        <LoadingText>Connecting to your local workspace…</LoadingText>
      </div>
    );

  return <Fragment key={drawing}>{children}</Fragment>;
}
