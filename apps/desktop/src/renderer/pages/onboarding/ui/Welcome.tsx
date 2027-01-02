import { useNavigate } from "@tanstack/react-router";

import { useSetupStore } from "../../../features/setup";
import { WelcomeView } from "./WelcomeView";

export function Welcome() {
  const navigate = useNavigate();
  const open = useSetupStore((state) => state.open);
  const leave = useSetupStore((state) => state.leave);

  return (
    <WelcomeView
      onStart={() => open("provider")}
      onSkip={leave}
      onConnect={() => {
        leave();
        void navigate({ to: "/settings/connections" });
      }}
    />
  );
}
