import { useState } from "react";

import type { RemoteAccessAdapter } from "../api/remote-access";
import {
  choiceHost,
  initialChoice,
  type ListenerChoice,
  type ListenerProblem,
  listenerProblem,
  parsePort,
  publicUrlProblem,
  type RemoteListener,
} from "./devices";

const portProblem: ListenerProblem = {
  field: "port",
  message: "Enter a port between 1 and 65535.",
};

export type ListenerControls = ReturnType<typeof useListener>;

export function useListener({
  listener,
  here,
  adapter,
  applyListener,
}: {
  listener: RemoteListener;
  here: string;
  adapter: RemoteAccessAdapter;
  applyListener(listener: RemoteListener): void;
}) {
  const [choice, setChoice] = useState<ListenerChoice>(() => initialChoice(listener));
  const [portText, setPortText] = useState(String(choice.port));
  const [publicUrl, setPublicUrl] = useState(choice.publicUrl);
  const [problem, setProblem] = useState<ListenerProblem | null>(null);
  const [pending, setPending] = useState(false);

  const run = async (change: () => Promise<RemoteListener>): Promise<boolean> => {
    setPending(true);
    setProblem(null);

    try {
      applyListener(await change());

      return true;
    } catch (cause) {
      setProblem(listenerProblem(cause));
      void adapter.readListener().then(applyListener, () => undefined);

      return false;
    } finally {
      setPending(false);
    }
  };

  const enable = async (next: ListenerChoice = choice): Promise<boolean> => {
    const port = parsePort(portText);

    if (port === null) {
      setProblem(portProblem);

      return false;
    }

    const host = choiceHost(next, listener);

    if (!host) {
      setProblem({ field: "listener", message: `This network isn't available on ${here}.` });

      return false;
    }

    const url = next.option === "loopback" ? publicUrl.trim() : "";
    const urlProblem = publicUrlProblem(url);

    if (urlProblem) {
      setProblem({ field: "publicUrl", message: urlProblem });

      return false;
    }

    return run(() => adapter.enableListener({ host, port, publicUrl: url === "" ? null : url }));
  };

  const retry = async () => {
    const host = listener.host ?? listener.saved?.host;
    const port = listener.port ?? listener.saved?.port;

    if (!host || port === undefined) return;
    await run(() =>
      adapter.enableListener({
        host,
        port,
        publicUrl: listener.publicUrl ?? listener.saved?.publicUrl ?? null,
      }),
    );
  };

  const commitPort = () => {
    const port = parsePort(portText);

    if (port === null) {
      setProblem(portProblem);

      return;
    }

    if (problem?.field === "port") setProblem(null);
    const next = { ...choice, port };

    setChoice(next);

    if (listener.state !== "off" && port !== listener.port) void enable(next);
  };

  return {
    choice,
    choose: (option: ListenerChoice["option"]) => {
      const next = { ...choice, option };

      setChoice(next);
      setProblem(null);

      return next;
    },
    portText,
    setPortText,
    commitPort,
    publicUrl,
    setPublicUrl,
    requirePublicUrl: () =>
      setProblem({
        field: "publicUrl",
        message: "Enter the https address other devices open, like https://studio.tail1234.ts.net.",
      }),
    problem,
    pending,
    enable,
    disable: () => run(() => adapter.disableListener()),
    retry,
  };
}
