import { useState } from "react";

import type { RemoteAccessAdapter } from "../api/remote-access";
import {
  initialChoice,
  type ListenerProblem,
  networkOptions,
  type RemoteListener,
} from "../model/devices";
import { useListener } from "../model/use-listener";
import { PairingNetworkOption, PairingNetworkView } from "./PairingNetworkView";

export function PairingNetwork({
  listener,
  here,
  adapter,
  applyListener,
  onReady,
}: {
  listener: RemoteListener;
  here: string;
  adapter: RemoteAccessAdapter;
  applyListener(listener: RemoteListener): void;
  onReady(listener: RemoteListener): void;
}) {
  const options = networkOptions(listener, here);
  const detected = options.filter((option) => option.badge === "Detected");
  const [folded] = useState(
    () => detected.length === 1 && initialChoice(listener).option === detected[0]?.key,
  );

  const controls = useListener({
    listener,
    here,
    adapter,
    applyListener: (next) => {
      applyListener(next);

      if (next.state === "listening") onReady(next);
    },
  });

  const { choice, problem, pending } = controls;
  const chosen = options.find((option) => option.key === choice.option);
  const messageFor = (field: ListenerProblem["field"]) =>
    problem?.field === field ? problem.message : null;

  return (
    <PairingNetworkView
      here={here}
      detected={detected.length > 0}
      folded={folded}
      option={choice.option}
      chosenLabel={chosen?.label}
      chosenBadge={chosen?.badge}
      chosenDescription={chosen?.description}
      publicUrl={controls.publicUrl}
      portText={controls.portText}
      portProblem={messageFor("port")}
      publicUrlProblem={messageFor("publicUrl")}
      listenerProblem={messageFor("listener")}
      pending={pending}
      onOptionChange={(value) => {
        const option = options.find((entry) => entry.key === value);

        if (option?.selectable) controls.choose(option.key);
      }}
      onPublicUrlChange={controls.setPublicUrl}
      onPortTextChange={controls.setPortText}
      onSubmit={() => {
        if (choice.option === "loopback" && controls.publicUrl.trim() === "") {
          controls.requirePublicUrl();

          return;
        }

        void controls.enable();
      }}
    >
      {options.map((option) => (
        <PairingNetworkOption
          key={option.key}
          value={option.key}
          label={option.label}
          description={
            folded && option.badge === "Detected" ? `Found on ${here}.` : option.description
          }
          badge={option.badge}
          selectable={option.selectable}
          chosen={choice.option === option.key}
        />
      ))}
    </PairingNetworkView>
  );
}
