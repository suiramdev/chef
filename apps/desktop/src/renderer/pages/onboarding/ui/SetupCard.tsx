import { IconConnector } from "@pixilui/icons/react/connector";
import { IconEdit } from "@pixilui/icons/react/edit";
import { IconSmartphone } from "@pixilui/icons/react/smartphone";

import {
  type SetupStep,
  setupSteps,
  useSetupProgress,
  useSetupProviders,
  useSetupStore,
} from "../../../features/setup";
import { NextLinkView, SetupCardView, SetupTaskView } from "./SetupCardView";

const tasks: Record<SetupStep, string> = {
  provider: "Connect a provider",
  project: "Add a project",
  agent: "Add an agent",
  permissions: "Choose permissions",
  mission: "Run a mission",
};

export function SetupCard() {
  const phase = useSetupStore((state) => state.phase);

  return phase === "left" ? <OpenSetupCard /> : null;
}

function OpenSetupCard() {
  const open = useSetupStore((state) => state.open);
  const close = useSetupStore((state) => state.close);
  const progress = useSetupProgress();
  const { providers, error } = useSetupProviders();
  const left = setupSteps.filter((step) => !progress[step]).length;

  if (!providers && !error) return null;

  if (left === 0)
    return (
      <SetupCardView title="You’re all set. Next:" onDismiss={close}>
        <NextLinkView to="/settings/connections" icon={<IconSmartphone aria-hidden="true" />}>
          Pair your phone
        </NextLinkView>
        <NextLinkView to="/marketplace/connectors" icon={<IconConnector aria-hidden="true" />}>
          Connect your tools
        </NextLinkView>
        <NextLinkView to="/" icon={<IconEdit aria-hidden="true" />}>
          Start another mission
        </NextLinkView>
      </SetupCardView>
    );

  return (
    <SetupCardView title={`Finish setup, ${left} left`} onDismiss={close}>
      {setupSteps.map((step) => (
        <SetupTaskView
          key={step}
          label={tasks[step]}
          done={progress[step]}
          onOpen={() => open(step)}
        />
      ))}
    </SetupCardView>
  );
}
