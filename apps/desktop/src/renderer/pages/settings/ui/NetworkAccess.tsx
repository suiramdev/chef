import type { RemoteAccessAdapter } from "../api/remote-access";
import {
  type ListenerProblem,
  listenerSummary,
  networkOptions,
  type RemoteAccess,
  type RemoteListener,
  stopConnectionsWarning,
} from "../model/devices";
import { useListener } from "../model/use-listener";
import { NetworkAccessOption, NetworkAccessView } from "./NetworkAccessView";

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
  const fromEnvironment = listener.source === "env";
  const options = networkOptions(listener, here);
  const selected = options.find((option) => option.key === choice.option);

  const settingsShown =
    problem?.field === "port" ||
    problem?.field === "publicUrl" ||
    (settingsOpen ?? (choice.option === "loopback" && !listener.publicUrl));

  const messageFor = (field: ListenerProblem["field"]) =>
    problem?.field === field ? problem.message : null;

  return (
    <NetworkAccessView
      on={listener.state !== "off"}
      supported={access.supported}
      fromEnvironment={fromEnvironment}
      editable={listener.state === "listening" && !fromEnvironment}
      summary={listenerSummary(access, here).text}
      warning={stopConnectionsWarning(access.devices)}
      port={listener.port}
      portText={controls.portText}
      publicUrl={controls.publicUrl}
      network={choice.option}
      networkLabel={selected?.label}
      networkReach={selected?.reach}
      portProblem={messageFor("port")}
      publicUrlProblem={messageFor("publicUrl")}
      listenerProblem={messageFor("listener")}
      pending={pending}
      settingsShown={settingsShown}
      onSettingsOpenChange={onSettingsOpenChange}
      onEnable={() => void controls.enable()}
      onDisable={async () => {
        await controls.disable();
      }}
      onNetworkChange={(value) => {
        const option = options.find((entry) => entry.key === value);

        if (!option?.selectable) return;
        const next = controls.choose(option.key);

        if (option.key !== "loopback") void controls.enable(next);
      }}
      onPublicUrlChange={controls.setPublicUrl}
      onPortTextChange={controls.setPortText}
      onPortCommit={controls.commitPort}
    >
      {options.map((option) => (
        <NetworkAccessOption
          key={option.key}
          value={option.key}
          label={option.label}
          selectable={option.selectable}
          running={option.badge !== "Not running"}
        />
      ))}
    </NetworkAccessView>
  );
}
