import { ExamplesView, ExampleView } from "./ExamplesView";

export function Examples({
  examples,
}: {
  examples: ReadonlyArray<{ name: string; detail: string }>;
}) {
  return (
    <ExamplesView>
      {examples.map(({ name, detail }) => (
        <ExampleView key={name} name={name} detail={detail} />
      ))}
    </ExamplesView>
  );
}
