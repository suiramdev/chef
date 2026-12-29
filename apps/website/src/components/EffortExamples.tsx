import { EffortExamplesView, EffortExampleView } from "./EffortExamplesView";

const examples = [
  { request: "Rename this button to “Servings”", effort: "Low", level: 1 },
  { request: "Find the line that breaks the scaling test", effort: "Medium", level: 2 },
  { request: "Choose how people share a recipe by link", effort: "High", level: 3 },
  { request: "Login fails sometimes, and nobody knows why", effort: "Extra high", level: 4 },
];

export function EffortExamples() {
  return (
    <EffortExamplesView>
      {examples.map(({ request, effort, level }) => (
        <EffortExampleView key={effort} request={request} effort={effort} level={level} />
      ))}
    </EffortExamplesView>
  );
}
