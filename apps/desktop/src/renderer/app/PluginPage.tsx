import { Button } from "@chef/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@chef/ui/components/empty";
import { Link, useRouter } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";

import { usePageTab } from "../shared/model";
import { type AddedPage, PluginPart, usePluginHost } from "../shared/plugins";
import { usePageTabsStore } from "./page-tabs";

type PluginPlace = { readonly pluginId?: string; readonly splat?: string };

export function usePluginPages() {
  const { pages } = usePluginHost((state) => state.additions);

  return ({ pluginId, splat = "" }: PluginPlace): { page?: AddedPage; path: string } => {
    const [id = "", ...rest] = splat.split("/");
    const page = pages.find((item) =>
      pluginId === undefined
        ? item.path === `/${id}`
        : item.pluginId === pluginId && item.id === id,
    );

    return { page, path: rest.join("/") };
  };
}

export function PluginPage({ pluginId, splat }: PluginPlace) {
  const [attempt, setAttempt] = useState(0);
  const { page, path } = usePluginPages()({ pluginId, splat });

  if (!page) return pluginId === undefined ? <NoPage /> : <MissingPluginPage pluginId={pluginId} />;

  const Page = page.component;

  return (
    <PluginPart
      key={attempt}
      onFailure={page.onFailure}
      fallback={
        <Notice
          title={`${page.title} stopped working`}
          description={`The rest of Chef still works. The error is on ${page.pluginName}’s row in Marketplace › Plug-ins.`}
        >
          <Button type="button" onClick={() => setAttempt(attempt + 1)}>
            Try again
          </Button>
        </Notice>
      }
    >
      <Page path={path} />
    </PluginPart>
  );
}

function NoPage() {
  const safeMode = usePluginHost((state) => state.safeMode);

  return (
    <Notice
      title="Page not found"
      description={
        safeMode
          ? "Chef is in safe mode, where pages from plug-ins are off. If this is one of them, leave safe mode to open it."
          : "Nothing is at this address. If the page comes from a plug-in, turn the plug-in on to open it."
      }
    />
  );
}

function MissingPluginPage({ pluginId }: { pluginId: string }) {
  const safeMode = usePluginHost((state) => state.safeMode);
  const running = usePluginHost((state) => state.running).find((plugin) => plugin.id === pluginId);

  return safeMode ? (
    <Notice
      title="Chef is in safe mode"
      description={`Plug-in interfaces are off, so this page from “${pluginId}” is too. Leave safe mode to open it.`}
    />
  ) : running ? (
    <Notice
      title="Page not found"
      description={
        running.problem
          ? `The plug-in “${pluginId}” has a problem. ${running.problem}`
          : `The plug-in “${pluginId}” is on, but it has no page here.`
      }
    />
  ) : (
    <Notice
      title="This plug-in is off"
      description={`This page comes from the plug-in “${pluginId}”. Turn it on to open the page again.`}
    />
  );
}

function Notice({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children?: ReactNode;
}) {
  const router = useRouter();
  const tab = usePageTab();

  function close() {
    const { tabs, close } = usePageTabsStore.getState();

    if (tab === null || tabs.length === 1)
      void router.navigate({ to: "/", state: { replacesTab: tab ?? undefined } });
    else {
      const next = close([tab]);

      if (next) void router.navigate({ href: next.href });
    }
  }

  return (
    <Empty role="region" aria-label={title}>
      <EmptyHeader>
        <EmptyTitle>
          <h1>{title}</h1>
        </EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <div className="flex gap-2">
          {children}
          <Button
            variant="outline"
            render={<Link to="/marketplace/plugins" search={{ view: "installed" }} />}
          >
            Open plug-ins
          </Button>
          <Button type="button" variant="outline" onClick={close}>
            Close tab
          </Button>
        </div>
      </EmptyContent>
    </Empty>
  );
}
