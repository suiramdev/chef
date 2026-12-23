import { InlineSelectTrigger } from "@chef/ui/components/inline-select";
import { Select, SelectContent, SelectItem, SelectValue } from "@chef/ui/components/select";
import { IconMonitor } from "@pixilui/icons/react/monitor";
import { IconServer } from "@pixilui/icons/react/server";

import { localServerId, serverStatusLabels, type ServerView } from "../../../shared/api";

const localServerName = "This computer";

export function ServerSelect({
  value,
  servers,
  disabled,
  onValueChange,
}: {
  value: string;
  servers: ReadonlyArray<ServerView>;
  disabled: boolean;
  onValueChange(serverId: string): void;
}) {
  return (
    <Select
      items={[
        { value: localServerId, label: localServerName },
        ...servers.map(({ info }) => ({ value: info.id, label: info.name })),
      ]}
      value={value}
      disabled={disabled}
      onValueChange={(next) => {
        if (next !== null && next !== value) onValueChange(next);
      }}
    >
      <InlineSelectTrigger aria-label="Server">
        <SelectValue />
      </InlineSelectTrigger>
      <SelectContent align="center" alignItemWithTrigger={false} sideOffset={8}>
        <SelectItem value={localServerId}>
          <IconMonitor aria-hidden="true" />
          <span className="truncate">{localServerName}</span>
          <span className="ml-auto pl-4 text-xs">{serverStatusLabels.connected}</span>
        </SelectItem>
        {servers.map(({ info, snapshot }) => {
          const status =
            info.status === "connected" && snapshot === null ? "connecting" : info.status;

          return (
            <SelectItem key={info.id} value={info.id} disabled={status !== "connected"}>
              <IconServer aria-hidden="true" />
              <span className="truncate">{info.name}</span>
              <span className="ml-auto pl-4 text-xs">{serverStatusLabels[status]}</span>
            </SelectItem>
          );
        })}
      </SelectContent>
    </Select>
  );
}
