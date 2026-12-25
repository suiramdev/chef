import type { ItemGroup } from "@chef/client-runtime/forge-item-groups";
import { forgeItemId } from "@chef/client-runtime/forge-item-id";
import type { ForgeItem } from "@chef/domain";
import { useLayoutEffect, useRef, type KeyboardEvent, type RefObject } from "react";

import { enter } from "../lib/motion";
import { rememberList } from "../model/list-position";
import { ItemRow } from "./ItemRow";

const staggered = 8;
const noItems: ReadonlyArray<ForgeItem> = [];

export function ItemList({
  groups,
  flat,
  label,
  now,
  introduced,
}: {
  groups?: ReadonlyArray<ItemGroup>;
  flat?: ReadonlyArray<ForgeItem>;
  label: string;
  now: number;
  introduced: RefObject<boolean>;
}) {
  const list = useRef<HTMLDivElement>(null);
  const shown = flat ?? groups?.flatMap((group) => group.items) ?? noItems;
  const ids = shown.map(forgeItemId);

  useLayoutEffect(() => {
    if (introduced.current) return;
    introduced.current = true;
    list.current
      ?.querySelectorAll<HTMLElement>("[data-item-row]")
      .forEach((row, index) => index < staggered && enter(row, index * 30));
  }, [introduced]);

  function move(event: KeyboardEvent<HTMLDivElement>) {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    const rows = Array.from(list.current?.querySelectorAll<HTMLElement>("[data-item-row]") ?? []);
    const at = rows.findIndex((row) => row === document.activeElement);

    if (at === -1) return;
    event.preventDefault();
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? rows.length - 1
          : Math.min(rows.length - 1, Math.max(0, at + (event.key === "ArrowDown" ? 1 : -1)));

    rows[next]?.focus();
    rows[next]?.scrollIntoView({ block: "nearest" });
  }

  const rows = (items: ReadonlyArray<ForgeItem>, name?: string) => (
    <ul aria-label={name} className="flex flex-col">
      {items.map((item) => {
        const id = forgeItemId(item);

        return (
          <ItemRow
            key={id}
            item={item}
            now={now}
            focusable={id === ids[0]}
            onOpen={() => rememberList(ids)}
          />
        );
      })}
    </ul>
  );

  return (
    <div ref={list} onKeyDown={move} className="@container flex flex-col gap-6">
      {flat
        ? rows(flat, label)
        : groups?.map((group) => (
            <section key={group.relation} aria-labelledby={`forge-group-${group.relation}`}>
              <h2
                id={`forge-group-${group.relation}`}
                className="mb-1 flex items-center gap-1.5 px-3 text-xs font-medium text-muted-foreground"
              >
                {group.title}
                <span className="tabular-nums">{group.items.length}</span>
              </h2>
              {rows(group.items)}
            </section>
          ))}
    </div>
  );
}
