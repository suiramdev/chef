import { Button } from "@chef/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@chef/ui/components/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@chef/ui/components/input-group";
import { Tabs, TabsList, TabsTrigger } from "@chef/ui/components/tabs";
import { IconSearch } from "@pixilui/icons/react/search";
import type { ReactNode } from "react";

type Tab = "browse" | "installed";

export function MarketplacePageView({
  title,
  description,
  tab,
  onTabChange,
  installedCount,
  query,
  onQueryChange,
  add,
  children,
}: {
  title: string;
  description: string;
  tab: Tab;
  onTabChange(tab: Tab): void;
  installedCount: number | undefined;
  query: string;
  onQueryChange(query: string): void;
  add: ReactNode;
  children: ReactNode;
}) {
  const searchLabel =
    tab === "browse" ? "Search the Marketplace" : `Search installed ${title.toLowerCase()}`;

  return (
    <div className="mx-auto w-full max-w-4xl px-6 pt-10 pb-16 sm:pt-12">
      <h1 className="text-display weight-bold">{title}</h1>
      <p className="mt-0.5 text-body text-muted-foreground">{description}</p>
      <div className="mt-6 flex flex-wrap items-center gap-3">
        <Tabs
          value={tab}
          onValueChange={(next) => onTabChange(next === "installed" ? "installed" : "browse")}
        >
          <TabsList aria-label={title}>
            <TabsTrigger value="browse">Browse</TabsTrigger>
            <TabsTrigger value="installed">
              Installed
              {installedCount !== undefined && (
                <span className="tabular-nums">{installedCount}</span>
              )}
            </TabsTrigger>
          </TabsList>
        </Tabs>
        <InputGroup className="min-w-48 flex-1">
          <InputGroupAddon>
            <IconSearch aria-hidden="true" />
          </InputGroupAddon>
          <InputGroupInput
            type="text"
            role="searchbox"
            value={query}
            spellCheck={false}
            aria-label={searchLabel}
            placeholder={searchLabel}
            onChange={(event) => onQueryChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape" && query) {
                event.preventDefault();
                onQueryChange("");
              }
            }}
          />
        </InputGroup>
        {add}
      </div>
      <div className="mt-6 flex flex-col gap-8">{children}</div>
    </div>
  );
}

export function NothingFoundView({
  query,
  hint,
  onClear,
}: {
  query: string;
  hint: string;
  onClear(): void;
}) {
  return (
    <div className="rounded-control border border-dashed">
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <IconSearch />
          </EmptyMedia>
          <EmptyTitle>Nothing matches “{query}”</EmptyTitle>
          <EmptyDescription>{hint}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button type="button" variant="outline" size="sm" onClick={onClear}>
            Clear search
          </Button>
        </EmptyContent>
      </Empty>
    </div>
  );
}
