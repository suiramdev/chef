import { Button } from "@chef/ui/components/button";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@chef/ui/components/sidebar";
import { Outlet, useLocation } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { desktop, DesktopStateContext, type DesktopView } from "../shared/api";
import { useEnvironmentStore } from "../shared/model";
import { Navigation } from "./Navigation";

export function Layout() {
  const isNewThread = useLocation({ select: (location) => location.pathname === "/" });
  const [view, setView] = useState<DesktopView>({ status: "loading" });
  const [connectionLost, setConnectionLost] = useState(false);
  const hadConnected = useRef(false);
  const disconnected = useRef(false);
  const generation = useRef(0);
  const refresh = useCallback(async () => {
    const request = ++generation.current;
    setView((current) => (current.status === "ready" ? current : { status: "loading" }));

    try {
      const snapshot = await desktop.request({ type: "snapshot" });

      if (request !== generation.current) return;
      hadConnected.current = true;
      setConnectionLost(false);
      useEnvironmentStore
        .getState()
        .syncAccounts(snapshot.agentAccounts.map((account) => account.id));

      setView({ status: "ready", snapshot });
    } catch {
      if (request === generation.current) {
        setConnectionLost(true);
        setView((current) => (current.status === "ready" ? current : { status: "error" }));
      }
    }
  }, []);

  useEffect(() => {
    const unsubscribeSnapshot = desktop.onSnapshotChange((snapshot) => {
      generation.current++;
      hadConnected.current = true;
      setConnectionLost(false);
      useEnvironmentStore
        .getState()
        .syncAccounts(snapshot.agentAccounts.map((account) => account.id));

      setView({ status: "ready", snapshot });
    });

    const unsubscribeConnection = desktop.onConnectionChange(({ connected }) => {
      if (!connected) {
        if (hadConnected.current && !disconnected.current) {
          disconnected.current = true;
          toast.error("Connection to the local service lost", { id: "service-connection" });
        }

        generation.current++;
        setConnectionLost(true);
        setView((current) => (current.status === "ready" ? current : { status: "error" }));
      } else if (disconnected.current) {
        disconnected.current = false;
        toast.success("Local service reconnected", { id: "service-connection" });
        void refresh();
        useEnvironmentStore.getState().revalidate();
      }
    });

    void refresh();

    return () => {
      generation.current++;
      unsubscribeSnapshot();
      unsubscribeConnection();
    };
  }, [refresh]);

  return (
    <DesktopStateContext.Provider value={{ view, refresh }}>
      <SidebarProvider className="h-svh">
        <button
          type="button"
          onClick={() => document.getElementById("main-content")?.focus()}
          className="sr-only fixed z-50 rounded-md bg-background p-3 focus:not-sr-only"
        >
          Skip to content
        </button>
        <Navigation view={view} />
        <SidebarInset className="min-h-0 min-w-0">
          <header className="flex h-10 shrink-0 items-center gap-2 px-2">
            <SidebarTrigger aria-label="Toggle sidebar" />
          </header>
          <div
            id="main-content"
            tabIndex={-1}
            aria-busy={view.status === "loading"}
            className={`mx-2 mb-2 flex min-h-0 flex-1 flex-col overflow-y-auto rounded-xl border outline-none md:ml-0 ${isNewThread ? "bg-background" : "bg-muted/50"}`}
          >
            {view.status === "ready" && connectionLost && (
              <section
                aria-label="Service connection"
                className="flex flex-wrap items-center gap-3 border-b p-3"
              >
                <p role="status" className="text-sm">
                  Connection lost. Reconnect to refresh your workspace and terminal status.
                </p>
                <Button type="button" size="sm" variant="outline" onClick={() => void refresh()}>
                  Reconnect
                </Button>
              </section>
            )}
            {view.status === "loading" ? (
              <p
                role="status"
                className="grid flex-1 place-items-center p-8 text-sm text-muted-foreground"
              >
                Connecting to your local workspace…
              </p>
            ) : view.status === "error" ? (
              <section className="m-auto max-w-md px-8 py-12 text-center">
                <h1 className="text-base font-semibold">Connection lost</h1>
                <p className="mt-2 text-sm text-muted-foreground">
                  The local service isn’t available. Your data stays on this computer.
                </p>
                <Button type="button" size="sm" onClick={() => void refresh()} className="mt-5">
                  Retry
                </Button>
              </section>
            ) : (
              <Outlet />
            )}
          </div>
        </SidebarInset>
      </SidebarProvider>
    </DesktopStateContext.Provider>
  );
}
