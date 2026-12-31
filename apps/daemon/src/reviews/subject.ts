import { resolve } from "node:path";

import type { Database } from "@chef/database";
import type { ForgeItemDetail, ForgeItemTarget, Repository } from "@chef/domain";
import { Option, Schema } from "effect";

import type { AgentRequest } from "../agents/request";
import { forgeItem } from "../forge/items";
import { inside } from "../threads/approvals/path-guards";
import { ThreadError } from "../threads/errors";
import type { ReviewedPullRequest } from "./checkout";

export interface ReviewSubject {
  readonly detail: ForgeItemDetail;
  readonly repository: Repository;
  readonly pullRequest: ReviewedPullRequest;
}

export const readingTools = ["Read", "Grep", "Glob"] as const;

export const itemKey = ({ provider, hostname, repository, number }: ForgeItemTarget) =>
  `${provider}:${hostname}/${repository}#${number}`.toLowerCase();

export async function openSubject(
  database: Database,
  item: ForgeItemTarget,
): Promise<ReviewSubject> {
  const [detail, { projects }] = await Promise.all([
    forgeItem(database, item),
    database.snapshot(),
  ]);

  const { pullRequest } = detail;

  if (!pullRequest) throw new ThreadError("Only a pull or merge request has changes to read.");

  if (detail.state !== "open")
    throw new ThreadError("This change is no longer open, so Chef can't check it out.");

  const repository = projects
    .flatMap((project) => project.repositories)
    .find(({ id }) => id === detail.repositoryId);

  if (!repository)
    throw new ThreadError(
      "Add this repository to a project first, so Chef can check out the change.",
      "repository",
    );

  return { detail, repository, pullRequest };
}

const decodePath = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Struct({ path: Schema.optional(Schema.String) })),
);

export const onlyInside =
  (directory: string, cwd: string, askUser: AgentRequest["onApproval"]): typeof askUser =>
  async (request) => {
    if (request.action) return askUser(request);
    const input = Option.getOrUndefined(decodePath(request.input));

    return input && inside(directory, resolve(cwd, input.path ?? "."))
      ? { decision: "allow" }
      : { decision: "deny", message: "Only the files of the change's checkout can be read." };
  };
