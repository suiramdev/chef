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

export function PluginPageNoticeView({
  title,
  description,
  children,
  onClose,
}: {
  title: string;
  description: string;
  children?: ReactNode;
  onClose(): void;
}) {
  return (
    <Empty role="region" aria-label={title}>
      <EmptyHeader>
        <EmptyTitle>
          <h1>{title}</h1>
        </EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <div className="flex gap-2">
          {children}
          <Button
            variant="outline"
            render={<Link to="/marketplace/plugins" search={{ view: "installed" }} />}
          >
            Open plug-ins
          </Button>
          <Button type="button" variant="outline" onClick={onClose}>
            Close tab
          </Button>
        </div>
      </EmptyContent>
    </Empty>
  );
}
