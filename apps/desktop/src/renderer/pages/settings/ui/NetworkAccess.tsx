import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import { Input } from "@chef/ui/components/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@chef/ui/components/select";
import { Spinner } from "@chef/ui/components/spinner";
import { Switch } from "@chef/ui/components/switch";
import { useId, useState } from "react";

import type { RemoteAccessAdapter } from "../api/remote-access";
import {
  listenerSummary,
  networkOptions,
  type RemoteAccess,
  type RemoteListener,
  stopConnectionsWarning,
} from "../model/devices";
import { useListener } from "../model/use-listener";
import { ConfirmDialog } from "./ConfirmDialog";
import { Disclosure } from "./Disclosure";
import { SettingsCard } from "./SettingsLayout";

function Problem({ id, children }: { id: string; children: string }) {
  return (
    <p id={id} role="alert" className="mt-0.5 text-xs text-destructive">
      {children}
    </p>
  );
}

const row = "flex min-h-14 items-center gap-3 px-4 py-3";

export function NetworkAccess({
  access,
  here,
  adapter,
  applyListener,
  settingsOpen,
  onSettingsOpenChange,
}: {
  access: RemoteAccess;
  here: string;
  adapter: RemoteAccessAdapter;
  applyListener(listener: RemoteListener): void;
  settingsOpen: boolean | null;
  onSettingsOpenChange(open: boolean): void;
}) {
  const { listener } = access;
  const controls = useListener({ listener, here, adapter, applyListener });
  const { choice, problem, pending } = controls;
  const [confirmingStop, setConfirmingStop] = useState(false);
  const id = useId();
  const summary = listenerSummary(access, here);
  const fromEnvironment = listener.source === "env";
  const on = listener.state !== "off";
  const editable = listener.state === "listening" && !fromEnvironment;
  const options = networkOptions(listener, here);
  const selected = options.find((option) => option.key === choice.option);
  const warning = stopConnectionsWarning(access.devices);

  const settingsShown =
    problem?.field === "port" ||
    problem?.field === "publicUrl" ||
    (settingsOpen ?? (choice.option === "loopback" && !listener.publicUrl));

  const portRow = (
    <div className={row}>
      <div className="min-w-0 flex-1">
        <label htmlFor={`${id}-port`} className="text-sm font-medium">
          Port
        </label>
        {problem?.field === "port" ? (
          <Problem id={`${id}-port-help`}>{problem.message}</Problem>
        ) : (
          <p id={`${id}-port-help`} className="mt-0.5 text-xs text-muted-foreground">
            Change it if another app uses this one.
          </p>
        )}
      </div>
      <Input
        id={`${id}-port`}
        inputMode="numeric"
        autoComplete="off"
        className="w-18"
        value={controls.portText}
        disabled={pending}
        aria-invalid={problem?.field === "port"}
        aria-describedby={`${id}-port-help`}
        onChange={(event) => controls.setPortText(event.target.value)}
        onBlur={controls.commitPort}
        onKeyDown={(event) => {
          if (event.key === "Enter") controls.commitPort();
        }}
      />
    </div>
  );

  return (
    <>
      <SettingsCard data-testid="network-access">
        <div className={row}>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
              <span id={`${id}-listen`}>Let paired devices connect</span>
              {fromEnvironment && (
                <Badge variant="outline" size="sm">
                  From CHEF_DAEMON_TCP
                </Badge>
              )}
            </div>
            <p
              id={`${id}-listen-status`}
              className="mt-0.5 text-xs break-words text-muted-foreground"
              data-testid="listener-status"
            >
              {problem?.field === "port" && !on
                ? `Off. Port ${controls.portText} isn't available.`
                : summary.text}
            </p>
            {problem?.field === "listener" && (
              <Problem id={`${id}-listener-error`}>{problem.message}</Problem>
            )}
            {fromEnvironment && (
              <p className="mt-0.5 text-xs text-muted-foreground">
                To choose the address here, unset CHEF_DAEMON_TCP and restart Chef.
              </p>
            )}
          </div>
          {pending && <Spinner aria-hidden />}
          <Switch
            checked={on}
            disabled={pending || fromEnvironment || !access.supported}
            aria-labelledby={`${id}-listen`}
            aria-describedby={`${id}-listen-status`}
            onCheckedChange={(checked) => {
              if (checked) void controls.enable();
              else if (warning) setConfirmingStop(true);
              else void controls.disable();
            }}
          />
        </div>
        {editable && (
          <Disclosure
            label="Connection settings"
            value={`${selected?.label ?? "Custom address"}, port ${listener.port}`}
            open={settingsShown}
            onOpenChange={onSettingsOpenChange}
          >
            <div className="divide-y">
              <div className={row}>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium">Network</div>
                  <p id={`${id}-network-help`} className="mt-0.5 text-xs text-muted-foreground">
                    {selected?.reach}
                  </p>
                </div>
                <Select
                  value={choice.option}
                  disabled={pending}
                  onValueChange={(value) => {
                    const option = options.find((entry) => entry.key === value);

                    if (!option?.selectable) return;
                    const next = controls.choose(option.key);

                    if (option.key !== "loopback") void controls.enable(next);
                  }}
                >
                  <SelectTrigger
                    aria-label="Network"
                    aria-describedby={`${id}-network-help`}
                    className="w-56 max-w-1/2 shrink-0"
                  >
                    <SelectValue>{selected?.label}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {options.map((option) => (
                      <SelectItem key={option.key} value={option.key} disabled={!option.selectable}>
                        {option.label}
                        {option.badge === "Not running" && ", not running"}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {choice.option === "loopback" && (
                <form
                  className="px-4 py-3"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void controls.enable();
                  }}
                >
                  <label htmlFor={`${id}-url`} className="text-sm font-medium">
                    Https address
                  </label>
                  <div className="mt-1.5 flex gap-2">
                    <Input
                      id={`${id}-url`}
                      placeholder="https://studio.tail1234.ts.net"
                      autoComplete="off"
                      spellCheck={false}
                      className="flex-1"
                      value={controls.publicUrl}
                      disabled={pending}
                      aria-invalid={problem?.field === "publicUrl"}
                      aria-describedby={`${id}-url-help`}
                      onChange={(event) => controls.setPublicUrl(event.target.value)}
                    />
                    <Button type="submit" variant="outline" disabled={pending}>
                      Use this address
                    </Button>
                  </div>
                  {problem?.field === "publicUrl" ? (
                    <Problem id={`${id}-url-help`}>{problem.message}</Problem>
                  ) : (
                    <p id={`${id}-url-help`} className="mt-1.5 text-xs text-muted-foreground">
                      The address other devices open. It must forward to 127.0.0.1:{listener.port}.
                    </p>
                  )}
                </form>
              )}
              {portRow}
            </div>
          </Disclosure>
        )}
        {!editable && problem?.field === "port" && !fromEnvironment && portRow}
      </SettingsCard>
      <ConfirmDialog
        open={confirmingStop}
        onOpenChange={setConfirmingStop}
        title="Stop letting devices connect?"
        description={warning ?? ""}
        action="Turn off"
        confirm={async () => {
          await controls.disable();
        }}
      />
    </>
  );
}
