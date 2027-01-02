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
import { LoadingText } from "@chef/ui/components/spinner";
import type { ReactNode } from "react";

export function LayoutView({
  status,
  connectionLost,
  navigation,
  tabs,
  children,
  footer,
  onReconnect,
}: {
  status: "loading" | "error" | "ready";
  connectionLost: boolean;
  navigation: ReactNode;
  tabs: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  onReconnect(): void;
}) {
  return (
    <SidebarProvider className="h-svh">
      <button
        type="button"
        onClick={() => document.getElementById("main-content")?.focus()}
        className="sr-only fixed z-(--z-overlay) rounded-control bg-background p-3 focus:not-sr-only"
      >
        Skip to content
      </button>
      {navigation}
      <SidebarInset className="min-h-0 min-w-0">
        <header
          data-title-bar
          className="flex h-10 min-w-0 shrink-0 items-center gap-2 px-2 mac:max-md:pl-20 mac:md:[.peer[data-collapsible=icon]~*_&]:pl-8"
        >
          <SidebarTrigger aria-label="Toggle sidebar" />
          {status === "ready" && tabs}
        </header>
        <div
          id="main-content"
          tabIndex={-1}
          aria-busy={status === "loading"}
          className="relative mx-2 mb-2 flex min-h-0 flex-1 flex-col overflow-hidden rounded-container border bg-muted/50 outline-none md:ml-0"
        >
          {status === "ready" && connectionLost && (
            <section aria-label="Service connection">
              <Alert role="status">
                <AlertTitle>Connection lost</AlertTitle>
                <AlertDescription>
                  <p>
                    Reconnect to refresh your workspace and terminal status. The agent may still be
                    running.
                  </p>
                  <Button type="button" size="sm" variant="outline" onClick={onReconnect}>
                    Reconnect
                  </Button>
                </AlertDescription>
              </Alert>
            </section>
          )}
          <div
            role="status"
            className={
              status === "loading" ? "flex flex-1 items-center justify-center p-8" : "sr-only"
            }
          >
            {status === "loading" && <LoadingText>Connecting to your local workspace…</LoadingText>}
          </div>
          {status === "loading" ? null : status === "error" ? (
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
                <Button type="button" onClick={onReconnect}>
                  Reconnect
                </Button>
              </EmptyContent>
            </Empty>
          ) : (
            children
          )}
          {status === "ready" && footer}
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}
