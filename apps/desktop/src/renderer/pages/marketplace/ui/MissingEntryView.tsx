import { Button } from "@chef/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@chef/ui/components/empty";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

export function LoadingEntryView({ children }: { children: ReactNode }) {
  return <div className="mx-auto w-full max-w-4xl px-6 pt-12">{children}</div>;
}

export function MissingEntryView({
  section,
}: {
  section: "agents" | "skills" | "connectors" | "plugins";
}) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>
          <h1>Not in the Marketplace</h1>
        </EmptyTitle>
        <EmptyDescription>It was removed, or its name changed.</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button variant="outline" render={<Link to={`/marketplace/${section}`} />}>
          Browse the Marketplace
        </Button>
      </EmptyContent>
    </Empty>
  );
}
