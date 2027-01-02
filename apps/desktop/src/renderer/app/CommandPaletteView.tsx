import { Badge } from "@chef/ui/components/badge";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "@chef/ui/components/command";
import type { ComponentProps, ReactNode } from "react";

export function CommandPaletteView(
  props: Pick<
    ComponentProps<typeof CommandDialog>,
    "open" | "children" | "finalFocus" | "onOpenChange" | "onOpenChangeComplete"
  >,
) {
  return (
    <CommandDialog
      title="Command palette"
      description="Search missions, messages, agents, pages and actions"
      {...props}
    />
  );
}

export function CommandPaletteSearchView({
  query,
  empty = true,
  children,
  onQueryChange,
}: {
  query: string;
  empty?: boolean;
  children?: ReactNode;
  onQueryChange(query: string): void;
}) {
  return (
    <Command label="Search commands" shouldFilter={false} vimBindings={false}>
      <CommandInput
        placeholder="Search missions, messages, agents, pages and actions…"
        onValueChange={onQueryChange}
      />
      <CommandList label="Commands" className="max-h-none flex-1">
        {empty && <CommandEmpty>No results for “{query.trim()}”</CommandEmpty>}
        {children}
      </CommandList>
    </Command>
  );
}

export function CommandPaletteGroupView({
  heading,
  children,
}: {
  heading: string;
  children: ReactNode;
}) {
  return <CommandGroup heading={heading}>{children}</CommandGroup>;
}

export function CommandPaletteStatusView({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="px-2 py-1.5 text-body text-muted-foreground">
      {children}
    </p>
  );
}

export function CommandPaletteMatchView({ children }: { children: ReactNode }) {
  return (
    <mark className="bg-transparent text-foreground underline underline-offset-2 weight-semibold">
      {children}
    </mark>
  );
}

export function CommandPaletteMessageView({
  value,
  excerpt,
  author,
  sentAt,
  place,
  archived,
  icon,
  onSelect,
}: {
  value: string;
  excerpt: ReactNode;
  author: string;
  sentAt: { label: string; timestamp: string };
  place: string;
  archived: boolean;
  icon: ReactNode;
  onSelect(): void;
}) {
  return (
    <CommandItem value={value} className="h-auto" onSelect={onSelect}>
      {icon}
      <span className="my-1.5 flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate">{excerpt}</span>
        <span className="truncate text-caption text-muted-foreground">
          {author} · <time dateTime={sentAt.timestamp}>{sentAt.label}</time> · {place}
        </span>
      </span>
      {archived && <Badge variant="secondary">Archived</Badge>}
    </CommandItem>
  );
}

export function CommandPaletteItemView({
  value,
  label,
  detail,
  icon,
  onSelect,
}: {
  value: string;
  label: string;
  detail?: string;
  icon: ReactNode;
  onSelect(): void;
}) {
  return (
    <CommandItem value={value} onSelect={onSelect}>
      {icon}
      <span className="min-w-0 truncate">{label}</span>
      {detail && (
        <CommandShortcut className="max-w-2/5 shrink-0">
          <span className="block truncate">{detail}</span>
        </CommandShortcut>
      )}
    </CommandItem>
  );
}
