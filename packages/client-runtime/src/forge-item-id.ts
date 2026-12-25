import { ForgeItemTarget } from "@chef/domain";
import { Option, Schema } from "effect";

const kinds = { "pull-request": "p", issue: "i" } as const;

const kindOf: Partial<Record<string, ForgeItemTarget["kind"]>> = { p: "pull-request", i: "issue" };

export function forgeItemId(item: ForgeItemTarget): string {
  return [
    item.provider,
    item.hostname,
    ...item.repository.split("/"),
    kinds[item.kind],
    item.number,
  ]
    .map((part) => encodeURIComponent(part).replaceAll("~", "%7E"))
    .join("~");
}

export function parseForgeItemId(id: string): Option.Option<ForgeItemTarget> {
  const parts = Option.getOrElse(
    Option.liftThrowable(() => id.split("~").map(decodeURIComponent))(),
    () => [],
  );

  const [provider, hostname, ...rest] = parts;
  const number = Number(rest.at(-1));

  return Schema.decodeUnknownOption(ForgeItemTarget)({
    provider,
    hostname,
    repository: rest.slice(0, -2).join("/"),
    kind: kindOf[rest.at(-2) ?? ""],
    number,
  });
}

export function forgeItemTarget(item: ForgeItemTarget): ForgeItemTarget {
  const { provider, hostname, repository, kind, number } = item;

  return { provider, hostname, repository, kind, number };
}

export function forgeItemReference(item: Pick<ForgeItemTarget, "kind" | "provider" | "number">) {
  return `${item.kind === "pull-request" && item.provider === "gitlab" ? "!" : "#"}${item.number}`;
}
