import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import type { ReactNode } from "react";

import { ResponseMarkdown } from "../../../shared/ui/markdown";
import { Person } from "./item-parts";

export function DraftCommentView({
  author,
  body,
  onEdit,
  onRemove,
}: {
  author: string;
  body: string;
  onEdit(): void;
  onRemove(): void;
}) {
  return (
    <article aria-label="Comment not sent yet" className="flex flex-col gap-2 px-4 py-3 text-body">
      <header className="flex flex-wrap items-center gap-2 text-caption">
        <Person name={author} />
        <Badge variant="outline">Not sent yet</Badge>
        <span className="ms-auto flex gap-1">
          <Button variant="ghost" size="xs" onClick={onEdit}>
            Edit
          </Button>
          <Button variant="ghost" size="xs" onClick={onRemove}>
            Remove
          </Button>
        </span>
      </header>
      <ResponseMarkdown text={body} />
    </article>
  );
}

export function LineWriteBoxView({ children }: { children: ReactNode }) {
  return <div className="p-4">{children}</div>;
}

export function LineCommentsView({ children }: { children: ReactNode }) {
  return (
    <div className="divide-y border-y bg-background font-sans whitespace-normal text-foreground">
      {children}
    </div>
  );
}
