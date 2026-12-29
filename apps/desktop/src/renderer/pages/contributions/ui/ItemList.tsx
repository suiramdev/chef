import type { ItemGroup } from "@chef/client-runtime/forge-item-groups";
import { forgeItemId } from "@chef/client-runtime/forge-item-id";
import type { ForgeItem } from "@chef/domain";
import { useLayoutEffect, useRef, type RefObject } from "react";

import { enter } from "../lib/motion";
import { rememberList } from "../model/list-position";
import { ItemGroupView, ItemListView, ItemRowsView } from "./ItemListView";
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

  const rows = (items: ReadonlyArray<ForgeItem>, name?: string) => (
    <ItemRowsView label={name}>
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
    </ItemRowsView>
  );

  return (
    <ItemListView ref={list}>
      {flat
        ? rows(flat, label)
        : groups?.map((group) => (
            <ItemGroupView
              key={group.relation}
              relation={group.relation}
              title={group.title}
              count={group.items.length}
            >
              {rows(group.items)}
            </ItemGroupView>
          ))}
    </ItemListView>
  );
}
