import { Alert, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import { Button } from "@chef/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@chef/ui/components/empty";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@chef/ui/components/sidebar";
import { Spinner } from "@chef/ui/components/spinner";
import { useCallback, useEffect, useRef, useState } from "react";

import { desktop, DesktopStateContext, type DesktopView } from "../shared/api";
import { useEnvironmentStore } from "../shared/model";
import { SubscriptionQuotaWidget } from "../widgets/subscription-quota";
import { Navigation } from "./Navigation";
import { PageTabBar, PageTabPanels, usePageTabsSync } from "./PageTabs";

export function Layout() {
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
        }

        generation.current++;
        setConnectionLost(true);
        setView((current) => (current.status === "ready" ? current : { status: "error" }));
      } else if (disconnected.current) {
        disconnected.current = false;
        void refresh();
        useEnvironmentStore.getState().revalidate();
      }
    });

    const unsubscribeLogin = desktop.onAgentAccountLogin((login) =>
      useEnvironmentStore.getState().receiveLogin(login),
    );

    void refresh();

    return () => {
      generation.current++;
      unsubscribeSnapshot();
      unsubscribeConnection();
      unsubscribeLogin();
    };
  }, [refresh]);

  usePageTabsSync(view);

  return (
    <DesktopStateContext.Provider value={{ view, refresh, connectionLost }}>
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
          <header
            data-title-bar
            className="flex h-10 min-w-0 shrink-0 items-center gap-2 px-2 mac:max-md:pl-20 mac:md:[.peer[data-collapsible=icon]~*_&]:pl-8"
          >
            <SidebarTrigger aria-label="Toggle sidebar" />
            {view.status === "ready" && <PageTabBar view={view} />}
          </header>
          <div
            id="main-content"
            tabIndex={-1}
            aria-busy={view.status === "loading"}
            className="relative mx-2 mb-2 flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border bg-muted/50 outline-none md:ml-0"
          >
            {view.status === "ready" && connectionLost && (
              <section aria-label="Service connection">
                <Alert role="status">
                  <AlertTitle>Connection lost</AlertTitle>
                  <AlertDescription>
                    <p>
                      Reconnect to refresh your workspace and terminal status. The agent may still
                      be running.
                    </p>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => void refresh()}
                    >
                      Reconnect
                    </Button>
                  </AlertDescription>
                </Alert>
              </section>
            )}
            {view.status === "loading" ? (
              <div role="status" className="flex flex-1 items-center justify-center gap-2 p-8">
                <span className="motion-reduce:hidden">
                  <Spinner aria-hidden="true" />
                </span>
                Connecting to your local workspace…
              </div>
            ) : view.status === "error" ? (
              <Empty>
                <EmptyHeader>
                  <EmptyTitle>
                    <h1>Connection lost</h1>
                  </EmptyTitle>
                  <EmptyDescription>
                    The local service isn’t available. Your data stays on this computer.
                  </EmptyDescription>
                </EmptyHeader>
                <EmptyContent>
                  <Button type="button" onClick={() => void refresh()}>
                    Reconnect
                  </Button>
                </EmptyContent>
              </Empty>
            ) : (
              <PageTabPanels />
            )}
          </div>
          {view.status === "ready" && (
            <SubscriptionQuotaWidget
              accounts={view.snapshot.agentAccounts}
              connected={!connectionLost}
            />
          )}
        </SidebarInset>
      </SidebarProvider>
    </DesktopStateContext.Provider>
  );
}
