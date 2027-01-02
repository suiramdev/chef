import { useSetupProgress } from "../model/progress";
import { type SetupStep, setupSteps, useSetupStore } from "../model/store";
import { SetupStepsView, SetupStepView } from "./SetupStepsView";

const labels: Record<SetupStep, string> = {
  provider: "Provider",
  project: "Project",
  agent: "Agent",
  permissions: "Permissions",
  mission: "Mission",
};

export function SetupSteps() {
  const step = useSetupStore((state) => state.step);
  const passed = useSetupStore((state) => state.passed);
  const open = useSetupStore((state) => state.open);
  const progress = useSetupProgress();

  return (
    <SetupStepsView>
      {setupSteps.map((item) => (
        <SetupStepView
          key={item}
          label={labels[item]}
          current={item === step}
          state={progress[item] ? "done" : passed.includes(item) ? "skipped" : "todo"}
          onOpen={() => open(item)}
        />
      ))}
    </SetupStepsView>
  );
}
