import {
  type SetupStep,
  setupSteps,
  useSetupProgress,
  useSetupStore,
} from "../../../features/setup";

export function useSetupNavigation(step: SetupStep) {
  const progress = useSetupProgress();
  const pass = useSetupStore((state) => state.pass);
  const open = useSetupStore((state) => state.open);

  return {
    next: () => pass(step, progress.mission),
    back: () => open(setupSteps[setupSteps.indexOf(step) - 1] ?? "welcome"),
  };
}
