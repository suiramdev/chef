import { Button } from "@chef/ui/components/button";
import { ScrollArea } from "@chef/ui/components/scroll-area";
import { Tooltip, TooltipContent, TooltipTrigger, WithTooltip } from "@chef/ui/components/tooltip";
import { IconClose } from "@pixilui/icons/react/close";
import { Activity, type DragEvent, type KeyboardEvent, type ReactNode } from "react";

import { TabContextMenu } from "../shared/ui/tab-context-menu";

export function PageTabView({
  tabs,
  tabId,
  title,
  active,
  icon,
  dragging,
  drop,
  draggable,
  describedBy,
  onShow,
  onClose,
  onReorderKeyDown,
  onDragStart,
  onDragEnd,
}: {
  tabs: ReadonlyArray<string>;
  tabId: string;
  title: string;
  active: boolean;
  icon: ReactNode;
  dragging?: boolean;
  drop?: "before" | "after";
  draggable: boolean;
  describedBy?: string;
  onShow(tabId: string): void;
  onClose(tabIds: ReadonlyArray<string>): void;
  onReorderKeyDown(event: KeyboardEvent<HTMLElement>): void;
  onDragStart?(event: DragEvent<HTMLElement>): void;
  onDragEnd?(): void;
}) {
  const index = tabs.indexOf(tabId);

  return (
    <div
      data-tab
      data-dragging={dragging}
      data-drop={drop}
      className={`relative flex max-w-56 shrink-0 items-center rounded-control ${active ? "bg-muted text-foreground" : "text-muted-foreground"}`}
    >
      <Tooltip>
        <TabContextMenu tabs={tabs} tab={tabId} closable={tabs.length > 1} onClose={onClose}>
          <TooltipTrigger
            render={
              <button
                role="tab"
                id={`page-tab-${tabId}`}
                aria-controls={`page-panel-${tabId}`}
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                type="button"
                className="flex h-7 min-w-0 items-center gap-1.5 rounded-control px-2.5 text-caption weight-semibold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-ring"
                draggable={draggable}
                aria-describedby={describedBy}
                onDragStart={onDragStart}
                onDragEnd={onDragEnd}
                onClick={() => onShow(tabId)}
                onAuxClick={(event) => {
                  if (event.button === 1 && tabs.length > 1) onClose([tabId]);
                }}
                onKeyDown={(event) => {
                  onReorderKeyDown(event);

                  if (
                    event.defaultPrevented ||
                    !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)
                  )
                    return;

                  event.preventDefault();
                  const next =
                    tabs[
                      event.key === "Home"
                        ? 0
                        : event.key === "End"
                          ? tabs.length - 1
                          : (index + (event.key === "ArrowRight" ? 1 : tabs.length - 1)) %
                            tabs.length
                    ]!;

                  onShow(next);
                  requestAnimationFrame(() => document.getElementById(`page-tab-${next}`)?.focus());
                }}
              />
            }
          >
            {icon}
            <span className="truncate">{title}</span>
          </TooltipTrigger>
        </TabContextMenu>
        <TooltipContent>{title}</TooltipContent>
      </Tooltip>
      {tabs.length > 1 && (
        <div data-tab-close className="absolute inset-y-0 right-0 flex items-center">
          <WithTooltip label={`Close tab: ${title}`}>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Close tab: ${title}`}
              onClick={() => onClose([tabId])}
            >
              <IconClose aria-hidden="true" />
            </Button>
          </WithTooltip>
        </div>
      )}
    </div>
  );
}

export function PageTabPanelView({
  tabId,
  active,
  children,
}: {
  tabId: string;
  active: boolean;
  children: ReactNode;
}) {
  return (
    <Activity mode={active ? "visible" : "hidden"}>
      <ScrollArea
        role="tabpanel"
        id={`page-panel-${tabId}`}
        aria-labelledby={`page-tab-${tabId}`}
        className="min-h-0 flex-1"
      >
        <div className="flex h-full flex-col">{children}</div>
      </ScrollArea>
    </Activity>
  );
}
