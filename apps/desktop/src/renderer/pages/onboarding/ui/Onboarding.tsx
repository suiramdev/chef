import { useSetupStore } from "../../../features/setup";
import { useWallpaper } from "../../../shared/model";
import { DitherHero } from "../../../widgets/dither-hero";
import { AgentStep } from "./AgentStep";
import { PermissionsStep } from "./PermissionsStep";
import { ProjectStep } from "./ProjectStep";
import { ProviderStep } from "./ProviderStep";
import { OnboardingView } from "./SetupPageView";
import { Welcome } from "./Welcome";

export function Onboarding() {
  const { wallpaper } = useWallpaper();

  return (
    <OnboardingView sky={<DitherHero wallpaper={wallpaper} cover />}>
      <CurrentStep />
    </OnboardingView>
  );
}

function CurrentStep() {
  const step = useSetupStore((state) => state.step);

  switch (step) {
    case "provider":
      return <ProviderStep />;
    case "project":
      return <ProjectStep />;
    case "agent":
      return <AgentStep />;
    case "permissions":
      return <PermissionsStep />;
    default:
      return <Welcome />;
  }
}
