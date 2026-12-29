import { Loading } from "../ui/feedback";
import { Heading, StepScreen } from "../ui/pairing/steps-view";

export function CheckingStepView({
  host,
  onBack,
}: {
  readonly host: string;
  readonly onBack: () => void;
}) {
  return (
    <StepScreen onBack={onBack}>
      <Heading title={`Asking ${host}`} lead="Checking the code before anything is stored." />
      <Loading label="Waiting for an answer" />
    </StepScreen>
  );
}
