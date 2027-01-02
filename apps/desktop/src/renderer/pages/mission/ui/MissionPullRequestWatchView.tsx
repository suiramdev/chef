import { Button } from "@chef/ui/components/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@chef/ui/components/collapsible";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@chef/ui/components/select";
import { IconForward } from "@pixilui/icons/react/forward";
import type { ReactNode } from "react";

export type WatchChoice = "default" | "on" | "off";

export function WatchStatusView({
  unavailable,
  children,
}: {
  unavailable: boolean;
  children: ReactNode;
}) {
  return <li className={unavailable ? "text-destructive" : "text-muted-foreground"}>{children}</li>;
}

export function MissionPullRequestWatchView({
  choice,
  defaultOn,
  watching,
  archived,
  answerer,
  error,
  announcement,
  children,
  onChoose,
}: {
  choice: WatchChoice;
  defaultOn: boolean;
  watching: boolean;
  archived: boolean;
  answerer: string | null;
  error?: string;
  announcement: string;
  children?: ReactNode;
  onChoose(choice: WatchChoice): void;
}) {
  const items = [
    { value: "default", label: `Default (${defaultOn ? "On" : "Off"})` },
    { value: "on", label: "On" },
    { value: "off", label: "Off" },
  ] as const;

  return (
    <Collapsible render={<section aria-label="Watch pull requests" />}>
      <CollapsibleTrigger render={<Button type="button" variant="ghost" size="sm" />}>
        Watch pull requests · {watching ? "On" : "Off"}
        <IconForward aria-hidden="true" />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="mx-3 mt-1 mb-2 flex flex-col gap-2">
          <Select
            items={items}
            value={choice}
            disabled={archived}
            onValueChange={(value) => {
              const next = items.find((item) => item.value === value)?.value;

              if (next) onChoose(next);
            }}
          >
            <SelectTrigger className="w-36 shrink-0" aria-label="Watch pull requests">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {items.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-caption text-muted-foreground">
            {watching
              ? `Chef checks this mission's GitHub pull requests every 2 minutes and ${answerer === null ? "continues the work" : `wakes ${answerer}`} when a check fails, a reviewer comments or the branch conflicts.`
              : !archived
                ? "Chef doesn't check this mission's pull requests."
                : "Chef doesn't watch the pull requests of archived missions."}
          </p>
          {watching && children && (
            <ul aria-label="Pull request watch status" className="flex flex-col gap-1 text-caption">
              {children}
            </ul>
          )}
          {error && (
            <p role="alert" className="text-body text-destructive">
              {error}
            </p>
          )}
        </div>
      </CollapsibleContent>
      <p role="status" className="sr-only">
        {announcement}
      </p>
    </Collapsible>
  );
}
