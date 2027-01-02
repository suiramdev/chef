import { localServerId, serverStatusLabels, type ServerView } from "../../../shared/api";
import { ServerOption, ServerSelectView } from "./ServerSelectView";

const localServerName = "This computer";
const localServerInHeadline = "this computer";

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
    <ServerSelectView
      value={value}
      name={
        value === localServerId
          ? localServerInHeadline
          : servers.find(({ info }) => info.id === value)?.info.name
      }
      disabled={disabled}
      onValueChange={onValueChange}
    >
      <ServerOption
        local
        value={localServerId}
        name={localServerName}
        status={serverStatusLabels.connected}
      />
      {servers.map(({ info, snapshot }) => {
        const status =
          info.status === "connected" && snapshot === null ? "connecting" : info.status;

        return (
          <ServerOption
            key={info.id}
            value={info.id}
            name={info.name}
            status={serverStatusLabels[status]}
            disabled={status !== "connected"}
          />
        );
      })}
    </ServerSelectView>
  );
}
