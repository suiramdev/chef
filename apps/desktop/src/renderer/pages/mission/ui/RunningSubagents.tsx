import { IconAgents } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconAgents";
import { IconShield } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconShield";
import { Button } from "@chef/ui/components/button";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@chef/ui/components/item";
import { Spinner } from "@chef/ui/components/spinner";
import { useEffect, useState } from "react";

import type { Delegation } from "../model/thread-projection";

const statusLabels: Partial<Record<Delegation["status"], string>> = {
  preparing: "Starting",
  running: "Running",
  "awaiting-approval": "Waiting for your approval",
};

export const delegationEntryId = (delegationId: string) => `delegation-${delegationId}`;

function formatElapsed(milliseconds: number): string {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));

  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600)
    return `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, "0")}s`;

  return `${Math.floor(seconds / 3600)}h ${String(Math.floor(seconds / 60) % 60).padStart(2, "0")}m`;
}

function currentStep(delegation: Delegation): string {
  const tool = delegation.latestTool;

  if (!tool) return "No tool calls yet";
  const target = tool.operation.command ?? tool.operation.path ?? tool.operation.pattern;
  const step = target ? `${tool.toolName} ${target.split("\n", 1)[0]}` : tool.toolName;
  const calls = `${delegation.toolCalls} ${delegation.toolCalls === 1 ? "tool call" : "tool calls"}`;

  return `${step} · ${calls}`;
}

function useSecondClock(): number {
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);

    return () => window.clearInterval(timer);
  }, []);

  return now;
}

export function RunningSubagents({ delegations }: { delegations: ReadonlyArray<Delegation> }) {
  const now = useSecondClock();
  const count = `${delegations.length} ${delegations.length === 1 ? "subagent" : "subagents"} running`;

  return (
    <section aria-label="Running subagents" className="mb-2 space-y-1.5">
      <p
        role="status"
        className="flex items-center gap-1.5 px-1 text-xs font-medium text-muted-foreground"
      >
        <IconAgents aria-hidden="true" className="size-3.5" />
        {count}
      </p>
      <ItemGroup>
        {delegations.map((delegation) => (
          <Item key={delegation.id} role="listitem" variant="outline" size="xs">
            <ItemMedia variant="icon">
              {delegation.status === "awaiting-approval" ? (
                <IconShield aria-hidden="true" />
              ) : (
                <Spinner aria-hidden="true" />
              )}
            </ItemMedia>
            <ItemContent className="min-w-0">
              <ItemTitle className="max-w-full">
                <span className="truncate">{delegation.mission.trim().split("\n", 1)[0]}</span>
              </ItemTitle>
              <ItemDescription>
                {[
                  statusLabels[delegation.status],
                  currentStep(delegation),
                  formatElapsed(now - Date.parse(delegation.startedAt)),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </ItemDescription>
            </ItemContent>
            <ItemActions>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                aria-label={`Show delegated mission: ${delegation.mission.trim().split("\n", 1)[0]}`}
                onClick={() => {
                  const entry = document.getElementById(delegationEntryId(delegation.id));
                  entry?.scrollIntoView({ block: "nearest" });
                  entry?.focus({ preventScroll: true });
                }}
              >
                Show
              </Button>
            </ItemActions>
          </Item>
        ))}
      </ItemGroup>
    </section>
  );
}
