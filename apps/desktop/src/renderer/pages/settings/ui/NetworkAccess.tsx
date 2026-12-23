import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from "@chef/ui/components/alert-dialog";
import { Button } from "@chef/ui/components/button";
import { Input } from "@chef/ui/components/input";
import { RadioGroup, RadioGroupItem } from "@chef/ui/components/radio-group";
import { Spinner } from "@chef/ui/components/spinner";
import { Switch } from "@chef/ui/components/switch";
import { IconLock } from "@pixilui/icons/react/lock";
import { IconRadioTower } from "@pixilui/icons/react/radio-tower";
import { IconWarning } from "@pixilui/icons/react/warning";
import { type ReactNode, useId, useState } from "react";

import type { RemoteAccessAdapter } from "../api/remote-access";
import {
  type ListenerChoice,
  type ListenerProblem,
  type RemoteAccess,
  type RemoteListener,
  address,
  choiceHost,
  initialChoice,
  listenerProblem,
  listenerSummary,
  networkOptions,
  parsePort,
  publicUrlProblem,
  stopListeningWarning,
} from "../model/devices";
import { Mono, StatusDot, Tag } from "./device-parts";
import { SettingsCard } from "./SettingsLayout";

function FieldError({ id, children }: { id: string; children: string }) {
  return (
    <p id={id} role="alert" className="mt-1.5 flex gap-1.5 text-xs text-destructive">
      <IconWarning aria-hidden="true" className="mt-px size-3.5 shrink-0" />
      <span>{withCommand(children)}</span>
    </p>
  );
}

const command = "tailscale serve";

function withCommand(message: string): ReactNode {
  const at = message.indexOf(command);

  if (at < 0) return message;

  return (
    <>
      {message.slice(0, at)}
      <span className="font-mono">{command}</span>
      {message.slice(at + command.length)}
    </>
  );
}

export function NetworkAccess({
  access,
  here,
  machineName,
  adapter,
  applyListener,
}: {
  access: RemoteAccess;
  here: string;
  machineName: string;
  adapter: RemoteAccessAdapter;
  applyListener(listener: RemoteListener): void;
}) {
  const { listener } = access;
  const [choice, setChoice] = useState<ListenerChoice>(() => initialChoice(listener));
  const [portText, setPortText] = useState(String(choice.port));
  const [publicUrl, setPublicUrl] = useState(choice.publicUrl);
  const [problem, setProblem] = useState<ListenerProblem | null>(null);
  const [pending, setPending] = useState(false);
  const [confirmingStop, setConfirmingStop] = useState(false);
  const id = useId();
  const summary = listenerSummary(access, here);
  const fromEnvironment = listener.source === "env";
  const on = listener.state !== "off";
  const options = networkOptions(listener, here);
  const warning = stopListeningWarning(access.devices, machineName);

  const resync = () => void adapter.readListener().then(applyListener, () => undefined);

  const enable = async (next: ListenerChoice, url: string) => {
    const port = parsePort(portText);

    if (port === null) {
      setProblem({ field: "port", message: "Enter a port between 1 and 65535." });

      return;
    }

    const host = choiceHost(next, listener);

    if (!host) {
      setProblem({ field: "listener", message: `This address is not available on ${here}.` });

      return;
    }

    const urlProblem = next.option === "loopback" ? publicUrlProblem(url) : null;

    if (urlProblem) {
      setProblem({ field: "publicUrl", message: urlProblem });

      return;
    }

    setPending(true);
    setProblem(null);

    try {
      applyListener(
        await adapter.enableListener({
          host,
          port,
          publicUrl: next.option === "loopback" && url.trim() !== "" ? url.trim() : null,
        }),
      );
    } catch (cause) {
      setProblem(listenerProblem(cause));
      resync();
    } finally {
      setPending(false);
    }
  };

  const retry = async () => {
    const host = listener.host ?? listener.saved?.host;
    const port = listener.port ?? listener.saved?.port;

    if (!host || port === undefined) return;
    setPending(true);
    setProblem(null);

    try {
      applyListener(
        await adapter.enableListener({
          host,
          port,
          publicUrl: listener.publicUrl ?? listener.saved?.publicUrl ?? null,
        }),
      );
    } catch (cause) {
      setProblem(listenerProblem(cause));
      resync();
    } finally {
      setPending(false);
    }
  };

  const disable = async () => {
    setPending(true);
    setProblem(null);

    try {
      applyListener(await adapter.disableListener());
      setConfirmingStop(false);
    } catch (cause) {
      setProblem(listenerProblem(cause));
      resync();
    } finally {
      setPending(false);
    }
  };

  const commitPort = () => {
    const port = parsePort(portText);

    if (port === null) {
      setProblem({ field: "port", message: "Enter a port between 1 and 65535." });

      return;
    }

    if (problem?.field === "port") setProblem(null);
    const next = { ...choice, port };

    setChoice(next);

    if (on && port !== listener.port) void enable(next, publicUrl);
  };

  const status =
    summary.kind === "listening" ? (
      <>
        <StatusDot tone="online" />
        {summary.address ? (
          <>
            Listening on <Mono>{summary.address}</Mono>
          </>
        ) : (
          "Listening on the address set by CHEF_DAEMON_TCP"
        )}
      </>
    ) : summary.kind === "unreachable" ? (
      <>
        <StatusDot tone="warning" />
        {summary.text}
      </>
    ) : summary.kind === "off" ? (
      <>
        <StatusDot tone="offline" />
        {summary.text}
        {summary.address && <Mono>{summary.address}</Mono>}
      </>
    ) : (
      <>
        <StatusDot tone="offline" />
        {summary.text}
      </>
    );

  const portRow = (
    <div className="flex items-start gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <label htmlFor={`${id}-port`} className="text-sm font-medium">
          Port
        </label>
        {problem?.field === "port" ? (
          <FieldError id={`${id}-port-error`}>{problem.message}</FieldError>
        ) : (
          <p className="mt-0.5 text-xs text-muted-foreground">
            Set <span className="font-mono">CHEF_DAEMON_TCP</span> and it wins over these settings.
          </p>
        )}
      </div>
      <Input
        id={`${id}-port`}
        inputMode="numeric"
        autoComplete="off"
        className="w-18"
        value={portText}
        disabled={pending}
        aria-invalid={problem?.field === "port"}
        aria-describedby={problem?.field === "port" ? `${id}-port-error` : undefined}
        onChange={(event) => setPortText(event.target.value)}
        onBlur={commitPort}
        onKeyDown={(event) => {
          if (event.key === "Enter") commitPort();
        }}
      />
    </div>
  );

  return (
    <>
      <SettingsCard data-testid="network-access">
        <div className="flex min-h-14 items-center gap-3 px-4 py-3">
          <span
            aria-hidden="true"
            className="grid size-8 shrink-0 place-items-center rounded-md border bg-muted/40 text-muted-foreground [&_svg]:size-4"
          >
            <IconRadioTower />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
              <span id={`${id}-listen`}>Listen on the network</span>
              {summary.kind === "unreachable" && <Tag tone="warning">Unreachable</Tag>}
              {fromEnvironment && <Tag tone="muted">From CHEF_DAEMON_TCP</Tag>}
            </div>
            <div
              id={`${id}-listen-status`}
              className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground"
              data-testid="listener-status"
            >
              {status}
            </div>
          </div>
          {pending && <Spinner aria-hidden />}
          <Switch
            checked={on}
            disabled={pending || fromEnvironment || !access.supported}
            aria-labelledby={`${id}-listen`}
            aria-describedby={`${id}-listen-status`}
            onCheckedChange={(checked) => {
              if (checked) void enable(choice, publicUrl);
              else if (warning) setConfirmingStop(true);
              else void disable();
            }}
          />
        </div>
        {problem?.field === "listener" && (
          <div className="px-4 py-3">
            <FieldError id={`${id}-listener-error`}>{problem.message}</FieldError>
          </div>
        )}
        {summary.kind === "unreachable" && (
          <div className="flex items-center gap-3 px-4 py-3">
            <p className="min-w-0 flex-1 text-sm text-muted-foreground">
              Paired devices can't reach the daemon until {summary.network} is back. Chef listens
              again on its own when the address returns.
            </p>
            <Button type="button" variant="outline" disabled={pending} onClick={() => void retry()}>
              Retry now
            </Button>
          </div>
        )}
        {fromEnvironment && (
          <p className="px-4 py-3 text-xs text-muted-foreground">
            <span className="font-mono">CHEF_DAEMON_TCP</span> is set, so it wins over these
            settings. Unset it and restart Chef to choose the address here.
          </p>
        )}
        {listener.state === "listening" && !fromEnvironment && (
          <RadioGroup
            aria-label="Address"
            value={choice.option}
            disabled={pending}
            onValueChange={(value) => {
              const option = options.find((entry) => entry.key === value);

              if (!option?.selectable || option.key === "lan") return;
              const next = { ...choice, option: option.key };

              setChoice(next);
              setProblem(null);

              if (option.key !== "loopback") void enable(next, publicUrl);
            }}
          >
            {options.map((option) => {
              const selected = choice.option === option.key;

              return (
                <div
                  key={option.key}
                  className={`flex items-start gap-3 border-t px-4 pt-3 pb-1 first:border-t-0 last:pb-3 ${option.selectable ? "" : "opacity-60"}`}
                >
                  <RadioGroupItem
                    id={`${id}-${option.key}`}
                    value={option.key}
                    className="mt-0.5"
                    disabled={!option.selectable}
                    aria-describedby={`${id}-${option.key}-help`}
                  />
                  <div className="min-w-0 flex-1">
                    <label
                      htmlFor={`${id}-${option.key}`}
                      className="flex flex-wrap items-center gap-2 text-sm font-medium"
                    >
                      {option.label}
                      {option.host && (
                        <span className="font-mono text-xs font-normal text-muted-foreground">
                          {option.host}
                        </span>
                      )}
                      {option.badge && (
                        <Tag
                          tone={option.badge === "Detected" ? "success" : "muted"}
                          icon={
                            option.badge === "Not offered" ? (
                              <IconLock aria-hidden="true" />
                            ) : undefined
                          }
                        >
                          {option.badge}
                        </Tag>
                      )}
                    </label>
                    <p
                      id={`${id}-${option.key}-help`}
                      className="mt-0.5 text-xs text-muted-foreground"
                    >
                      {option.key === "loopback" ? (
                        selected ? (
                          <>
                            The phone gets this URL. The proxy forwards to{" "}
                            <span className="font-mono">
                              {address("127.0.0.1", parsePort(portText) ?? choice.port)}
                            </span>
                            .
                          </>
                        ) : (
                          <>
                            For <span className="font-mono">tailscale serve</span> or a reverse
                            proxy with a certificate. The phone gets the https URL.
                          </>
                        )
                      ) : (
                        option.description
                      )}
                    </p>
                    {option.key === "loopback" && selected && (
                      <form
                        className="mt-2 flex gap-2"
                        onSubmit={(event) => {
                          event.preventDefault();
                          void enable(choice, publicUrl);
                        }}
                      >
                        <Input
                          aria-label="Public https URL"
                          placeholder="https://studio.tail1234.ts.net"
                          autoComplete="off"
                          className="flex-1"
                          value={publicUrl}
                          disabled={pending}
                          aria-invalid={problem?.field === "publicUrl"}
                          aria-describedby={
                            problem?.field === "publicUrl" ? `${id}-url-error` : undefined
                          }
                          onChange={(event) => setPublicUrl(event.target.value)}
                        />
                        <Button type="submit" variant="outline" disabled={pending}>
                          Use this URL
                        </Button>
                      </form>
                    )}
                    {option.key === "loopback" && selected && problem?.field === "publicUrl" && (
                      <FieldError id={`${id}-url-error`}>{problem.message}</FieldError>
                    )}
                  </div>
                </div>
              );
            })}
          </RadioGroup>
        )}
        {((listener.state === "listening" && !fromEnvironment) || problem?.field === "port") &&
          portRow}
      </SettingsCard>
      {!on && (
        <p className="mt-3 text-xs text-muted-foreground">
          The phone needs the Chef app, and NetBird or Tailscale on the same network. Without an
          overlay, use an https proxy.
        </p>
      )}
      <AlertDialog
        open={confirmingStop}
        onOpenChange={(next) => !pending && setConfirmingStop(next)}
      >
        <AlertDialogContent className="data-[size=default]:sm:max-w-125">
          <AlertDialogHeader>
            <AlertDialogMedia>
              <IconRadioTower className="text-diff-modified-foreground" />
            </AlertDialogMedia>
            <AlertDialogTitle>Stop listening on the network?</AlertDialogTitle>
            <AlertDialogDescription>{warning}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
            <Button type="button" disabled={pending} onClick={() => void disable()}>
              {pending && <Spinner data-icon="inline-start" aria-hidden />}
              Stop listening
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
