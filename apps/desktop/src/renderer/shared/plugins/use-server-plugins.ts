import { useCallback, useEffect, useState } from "react";

import { desktop, localServerId, type ServerPlugins, useDesktopState, userMessage } from "../api";

type Asked =
  | ({ readonly status: "ready" } & ServerPlugins)
  | { readonly status: "error"; readonly message: string };

type Found = ReadonlyMap<string, Asked>;

const askServer = (id: string): Promise<Asked> =>
  desktop.serverPlugins(id).then(
    (plugins) => ({ status: "ready", ...plugins }),
    (cause: unknown) => ({ status: "error", message: userMessage(cause) }),
  );

export function useServerPlugins(wanted: ReadonlyArray<string>): {
  readonly found: Found;
  refresh(): void;
} {
  const { servers } = useDesktopState();
  const [found, setFound] = useState<Found>(new Map());
  const [asked, ask] = useState(0);
  const refresh = useCallback(() => ask((count) => count + 1), []);
  const reachable = wanted
    .filter(
      (id) =>
        id === localServerId ||
        servers.some(({ info }) => info.id === id && info.status === "connected"),
    )
    .join(" ");

  useEffect(() => {
    let active = true;
    const ids = reachable.split(" ").filter(Boolean);

    void Promise.all(ids.map(async (id) => [id, await askServer(id)] as const)).then((results) => {
      if (active) setFound(new Map(results));
    });

    return () => {
      active = false;
    };
  }, [reachable, asked]);

  useEffect(() => {
    window.addEventListener("focus", refresh);

    return () => window.removeEventListener("focus", refresh);
  }, [refresh]);

  useEffect(() => desktop.onAnyPluginsChanged(refresh), [refresh]);

  return { found, refresh };
}
