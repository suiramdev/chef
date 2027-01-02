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
import { Speck } from "@chef/ui/components/speck";
import { Switch } from "@chef/ui/components/switch";
import { type ReactNode, useId, useState } from "react";

import { ConfirmDialog } from "./ConfirmDialog";
import { Disclosure } from "./Disclosure";
import { SettingsCard } from "./SettingsLayout";

function Problem({ id, children }: { id: string; children: string }) {
  return (
    <p id={id} role="alert" className="mt-0.5 text-caption text-destructive">
      {children}
    </p>
  );
}

const row = "flex min-h-14 items-center gap-3 px-4 py-3";

export function NetworkAccessOption({
  value,
  label,
  selectable,
  running,
}: {
  value: string;
  label: string;
  selectable: boolean;
  running: boolean;
}) {
  return (
    <SelectItem value={value} disabled={!selectable}>
      {label}
      {!running && ", not running"}
    </SelectItem>
  );
}

export function NetworkAccessView({
  on,
  supported,
  fromEnvironment,
  editable,
  summary,
  warning,
  port,
  portText,
  publicUrl,
  network,
  networkLabel,
  networkReach,
  portProblem,
  publicUrlProblem,
  listenerProblem,
  pending,
  settingsShown,
  onSettingsOpenChange,
  onEnable,
  onDisable,
  onNetworkChange,
  onPublicUrlChange,
  onPortTextChange,
  onPortCommit,
  children,
}: {
  on: boolean;
  supported: boolean;
  fromEnvironment: boolean;
  editable: boolean;
  summary: string;
  warning: string | null;
  port: number | null;
  portText: string;
  publicUrl: string;
  network: string;
  networkLabel: string | undefined;
  networkReach: string | undefined;
  portProblem: string | null;
  publicUrlProblem: string | null;
  listenerProblem: string | null;
  pending: boolean;
  settingsShown: boolean;
  onSettingsOpenChange(open: boolean): void;
  onEnable(): void;
  onDisable(): Promise<void>;
  onNetworkChange(network: string): void;
  onPublicUrlChange(publicUrl: string): void;
  onPortTextChange(portText: string): void;
  onPortCommit(): void;
  children: ReactNode;
}) {
  const [confirmingStop, setConfirmingStop] = useState(false);
  const id = useId();

  const portRow = (
    <div className={row}>
      <div className="min-w-0 flex-1">
        <label htmlFor={`${id}-port`} className="text-body weight-semibold">
          Port
        </label>
        {portProblem !== null ? (
          <Problem id={`${id}-port-help`}>{portProblem}</Problem>
        ) : (
          <p id={`${id}-port-help`} className="mt-0.5 text-caption text-muted-foreground">
            Change it if another app uses this one.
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
        aria-invalid={portProblem !== null}
        aria-describedby={`${id}-port-help`}
        onChange={(event) => onPortTextChange(event.target.value)}
        onBlur={onPortCommit}
        onKeyDown={(event) => {
          if (event.key === "Enter") onPortCommit();
        }}
      />
    </div>
  );

  return (
    <>
      <SettingsCard data-testid="network-access">
        <div className={row}>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-body weight-semibold">
              <span id={`${id}-listen`}>Let paired devices connect</span>
              {fromEnvironment && (
                <Badge variant="outline" size="sm">
                  From CHEF_DAEMON_TCP
                </Badge>
              )}
            </div>
            <p
              id={`${id}-listen-status`}
              className="mt-0.5 text-caption break-words text-muted-foreground"
              data-testid="listener-status"
            >
              {portProblem !== null && !on ? `Off. Port ${portText} isn't available.` : summary}
            </p>
            {listenerProblem !== null && (
              <Problem id={`${id}-listener-error`}>{listenerProblem}</Problem>
            )}
            {fromEnvironment && (
              <p className="mt-0.5 text-caption text-muted-foreground">
                To choose the address here, unset CHEF_DAEMON_TCP and restart Chef.
              </p>
            )}
          </div>
          {pending && <Speck state="busy" />}
          <Switch
            checked={on}
            disabled={pending || fromEnvironment || !supported}
            aria-labelledby={`${id}-listen`}
            aria-describedby={`${id}-listen-status`}
            onCheckedChange={(checked) => {
              if (checked) onEnable();
              else if (warning) setConfirmingStop(true);
              else void onDisable();
            }}
          />
        </div>
        {editable && (
          <Disclosure
            label="Connection settings"
            value={`${networkLabel ?? "Custom address"}, port ${port}`}
            open={settingsShown}
            onOpenChange={onSettingsOpenChange}
          >
            <div className="divide-y">
              <div className={row}>
                <div className="min-w-0 flex-1">
                  <div className="text-body weight-semibold">Network</div>
                  <p
                    id={`${id}-network-help`}
                    className="mt-0.5 text-caption text-muted-foreground"
                  >
                    {networkReach}
                  </p>
                </div>
                <Select
                  value={network}
                  disabled={pending}
                  onValueChange={(value) => {
                    if (value !== null) onNetworkChange(value);
                  }}
                >
                  <SelectTrigger
                    aria-label="Network"
                    aria-describedby={`${id}-network-help`}
                    className="w-56 max-w-1/2 shrink-0"
                  >
                    <SelectValue>{networkLabel}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>{children}</SelectContent>
                </Select>
              </div>
              {network === "loopback" && (
                <form
                  className="px-4 py-3"
                  onSubmit={(event) => {
                    event.preventDefault();
                    onEnable();
                  }}
                >
                  <label htmlFor={`${id}-url`} className="text-body weight-semibold">
                    Https address
                  </label>
                  <div className="mt-1.5 flex gap-2">
                    <Input
                      id={`${id}-url`}
                      placeholder="https://studio.tail1234.ts.net"
                      autoComplete="off"
                      spellCheck={false}
                      className="flex-1"
                      value={publicUrl}
                      disabled={pending}
                      aria-invalid={publicUrlProblem !== null}
                      aria-describedby={`${id}-url-help`}
                      onChange={(event) => onPublicUrlChange(event.target.value)}
                    />
                    <Button type="submit" variant="outline" disabled={pending}>
                      Use this address
                    </Button>
                  </div>
                  {publicUrlProblem !== null ? (
                    <Problem id={`${id}-url-help`}>{publicUrlProblem}</Problem>
                  ) : (
                    <p id={`${id}-url-help`} className="mt-1.5 text-caption text-muted-foreground">
                      The address other devices open. It must forward to 127.0.0.1:{port}.
                    </p>
                  )}
                </form>
              )}
              {portRow}
            </div>
          </Disclosure>
        )}
        {!editable && portProblem !== null && !fromEnvironment && portRow}
      </SettingsCard>
      <ConfirmDialog
        open={confirmingStop}
        onOpenChange={setConfirmingStop}
        title="Stop letting devices connect?"
        description={warning ?? ""}
        action="Turn off"
        confirm={onDisable}
      />
    </>
  );
}
