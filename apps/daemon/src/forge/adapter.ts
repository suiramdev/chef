import type {
  ForgeComparison,
  ForgeItem,
  ForgeItemAction,
  ForgeItemDetail,
  ForgeItemFile,
  ForgeItemKind,
  ForgeItems,
  ForgeItemScope,
  ForgeItemTarget,
  ForgeRepositoryChoices,
  ForgeRepositoryTarget,
} from "@chef/domain";
import type { OpenPullRequestCommand } from "@chef/protocol";
import type { Effect } from "effect";

export type ListedItem = Omit<ForgeItem, "missionIds">;

export type ItemList = {
  readonly items: ReadonlyArray<ListedItem>;
  readonly problem?: ForgeItems["problems"][number];
};

export type ItemContent = Omit<ForgeItemDetail, "projectId" | "repositoryId" | "missions">;

export type OpenedItem = {
  readonly number: number;
  readonly url: string | null;
  readonly problems: ReadonlyArray<string>;
};

export interface ForgeAdapter {
  list(
    hostname: string,
    projects: ReadonlyMap<string, string>,
    scope: ForgeItemScope,
  ): Effect.Effect<ItemList>;
  search(
    hostname: string,
    projects: ReadonlyMap<string, string>,
    query: string,
    kind?: ForgeItemKind,
  ): Effect.Effect<ItemList>;
  item(target: ForgeItemTarget): Effect.Effect<ItemContent, unknown>;
  files(
    target: ForgeItemTarget,
  ): Effect.Effect<{ files: ReadonlyArray<ForgeItemFile>; truncated: boolean }, unknown>;
  checkLog(target: ForgeItemTarget, url: string): Effect.Effect<string | null, unknown>;
  act(target: ForgeItemTarget, action: ForgeItemAction): Effect.Effect<void, unknown>;
  choices(repository: ForgeRepositoryTarget): Effect.Effect<ForgeRepositoryChoices, unknown>;
  compare(
    repository: ForgeRepositoryTarget,
    base: string,
    head: string,
  ): Effect.Effect<Omit<ForgeComparison, "missionId" | "unpublished">, unknown>;
  open(command: OpenPullRequestCommand): Effect.Effect<OpenedItem, unknown>;
  failure(cause: unknown, hostname: string, doing: string): string;
}
