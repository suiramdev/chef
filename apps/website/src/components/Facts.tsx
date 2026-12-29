import { FactsView, FactView } from "./FactsView";

export function Facts({
  title,
  facts,
}: {
  title: string;
  facts: ReadonlyArray<{ name: string; detail: string }>;
}) {
  return (
    <FactsView title={title}>
      {facts.map(({ name, detail }) => (
        <FactView key={name} name={name} detail={detail} />
      ))}
    </FactsView>
  );
}
