import type {
  ForgeItemAction,
  ForgeItemTarget,
  ForgeRepositoryTarget,
  PullRequestMergeMethod,
} from "@chef/domain";
import type { OpenPullRequestCommand } from "@chef/protocol";
import { Effect, Match, Schema } from "effect";

import { RepositoryError } from "../../projects/repositories";
import { PooledForgeCalls } from "../../shared/processes";
import type { OpenedItem } from "../adapter";
import { httpsUrl } from "../remote";
import { mergeMutation } from "./actions";
import { graphql } from "./graphql";
import { PullRequestFields, pullRequestFieldList } from "./lookup";
import { type JsonBody, repositoryPath, rest, restJson } from "./rest";

type ActionOf<T extends ForgeItemAction["type"]> = Extract<ForgeItemAction, { type: T }>;

const titleLimit = 256;

const mergeLabels: Record<PullRequestMergeMethod, string> = {
  squash: "squash",
  merge: "merge commit",
  rebase: "rebase",
};

const reviewEvents = {
  comment: "COMMENT",
  approve: "APPROVE",
  "request-changes": "REQUEST_CHANGES",
} as const;

const replyMutation = `mutation($threadId: ID!, $body: String!) {
  addPullRequestReviewThreadReply(input: { pullRequestReviewThreadId: $threadId, body: $body }) { comment { id } }
}`;

const resolveMutation = `mutation($threadId: ID!) {
  resolveReviewThread(input: { threadId: $threadId }) { thread { id } }
}`;

const unresolveMutation = `mutation($threadId: ID!) {
  unresolveReviewThread(input: { threadId: $threadId }) { thread { id } }
}`;

const readyMutation = `mutation($id: ID!) {
  markPullRequestReadyForReview(input: { pullRequestId: $id }) { pullRequest { id } }
}`;

const CurrentPullRequest = Schema.fromJsonString(
  Schema.Struct({
    data: Schema.Struct({
      repository: Schema.Struct({ pullRequest: Schema.Struct(PullRequestFields) }),
    }),
  }),
);

const RequestedReviewers = Schema.Struct({
  users: Schema.Array(Schema.Struct({ login: Schema.String })),
  teams: Schema.Array(Schema.Struct({ slug: Schema.String })),
});

const Milestones = Schema.Array(Schema.Struct({ number: Schema.Int, title: Schema.String }));

const Assigned = Schema.Struct({
  assignees: Schema.Array(Schema.Struct({ login: Schema.String })),
});

const WorkflowRuns = Schema.Struct({
  workflow_runs: Schema.Array(
    Schema.Struct({ id: Schema.Int, conclusion: Schema.NullOr(Schema.String) }),
  ),
});

const Created = Schema.Struct({ number: Schema.Int, html_url: Schema.optional(Schema.String) });

const refuse = (message: string) => Effect.fail(new RepositoryError(message));

const same = (left: string, right: string) => left.toLowerCase() === right.toLowerCase();

const names = (values: ReadonlyArray<string>) =>
  new Intl.ListFormat("en", { type: "conjunction" }).format(values);

const issuePath = (target: Pick<ForgeItemTarget, "repository" | "number">) =>
  `${repositoryPath(target.repository)}/issues/${target.number}`;

const pullPath = (target: Pick<ForgeItemTarget, "repository" | "number">) =>
  `${repositoryPath(target.repository)}/pulls/${target.number}`;

const itemPath = (target: ForgeItemTarget) =>
  target.kind === "issue" ? issuePath(target) : pullPath(target);

const editIssue = (
  target: Pick<ForgeItemTarget, "hostname" | "repository" | "number">,
  body: JsonBody,
) => rest(target.hostname, "PATCH", issuePath(target), body);

function validTitle(title: string): Effect.Effect<string, RepositoryError> {
  const trimmed = title.trim();

  return trimmed && trimmed.length <= titleLimit
    ? Effect.succeed(trimmed)
    : refuse(`Enter a title of ${titleLimit} characters or fewer.`);
}

const writtenBody = (body: string): Effect.Effect<string, RepositoryError> =>
  body.trim() ? Effect.succeed(body) : refuse("Write a comment first.");

function currentPullRequest(target: ForgeItemTarget) {
  const [owner = "", name = ""] = target.repository.split("/");

  return graphql(target.hostname, [
    `query=query($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) { pullRequest(number: ${target.number}) { ${pullRequestFieldList} } }
}`,
    `owner=${owner}`,
    `name=${name}`,
  ]).pipe(
    Effect.flatMap((stdout) => Schema.decodeUnknownEffect(CurrentPullRequest)(stdout)),
    Effect.map(({ data }) => data.repository.pullRequest),
  );
}

function reply(target: ForgeItemTarget, action: ActionOf<"reply">) {
  return writtenBody(action.body).pipe(
    Effect.flatMap((body) =>
      rest(target.hostname, "POST", "graphql", {
        query: replyMutation,
        variables: { threadId: action.threadId, body },
      }),
    ),
  );
}

function edit(target: ForgeItemTarget, action: ActionOf<"edit">) {
  return validTitle(action.title).pipe(
    Effect.flatMap((title) =>
      rest(target.hostname, "PATCH", itemPath(target), { title, body: action.body }),
    ),
  );
}

function setAssignees(
  target: Pick<ForgeItemTarget, "hostname" | "repository" | "number">,
  assignees: ReadonlyArray<string>,
) {
  return restJson(Assigned, target.hostname, "PATCH", issuePath(target), { assignees }).pipe(
    Effect.flatMap((saved) => {
      const missing = assignees.filter(
        (login) => !saved.assignees.some((assignee) => same(assignee.login, login)),
      );

      return missing.length
        ? refuse(
            `GitHub couldn't assign ${names(missing)}. Check that they can work on ${target.repository}.`,
          )
        : Effect.void;
    }),
  );
}

function reviewerBody(reviewers: ReadonlyArray<string>) {
  return {
    reviewers: reviewers.filter((reviewer) => !reviewer.includes("/")),
    team_reviewers: reviewers.flatMap((reviewer) =>
      reviewer.includes("/") ? [reviewer.slice(reviewer.lastIndexOf("/") + 1)] : [],
    ),
  };
}

const requestReviewers = (
  target: Pick<ForgeItemTarget, "hostname" | "repository" | "number">,
  method: "POST" | "DELETE",
  reviewers: ReadonlyArray<string>,
) =>
  reviewers.length
    ? rest(
        target.hostname,
        method,
        `${pullPath(target)}/requested_reviewers`,
        reviewerBody(reviewers),
      )
    : Effect.void;

function setReviewers(target: ForgeItemTarget, wanted: ReadonlyArray<string>) {
  return Effect.gen(function* () {
    const requested = yield* restJson(
      RequestedReviewers,
      target.hostname,
      "GET",
      `${pullPath(target)}/requested_reviewers`,
    );

    const [owner = ""] = target.repository.split("/");
    const current = [
      ...requested.users.map(({ login }) => login),
      ...requested.teams.map(({ slug }) => `${owner}/${slug}`),
    ];

    const without = (reviewers: ReadonlyArray<string>, excluded: ReadonlyArray<string>) =>
      reviewers.filter((reviewer) => !excluded.some((other) => same(other, reviewer)));

    yield* requestReviewers(target, "POST", without(wanted, current));
    yield* requestReviewers(target, "DELETE", without(current, wanted));
  });
}

function setMilestone(
  target: Pick<ForgeItemTarget, "hostname" | "repository" | "number">,
  title: string | null,
) {
  return Effect.gen(function* () {
    if (title === null) return yield* editIssue(target, { milestone: null });

    const milestones = yield* restJson(
      Milestones,
      target.hostname,
      "GET",
      `${repositoryPath(target.repository)}/milestones?state=open&per_page=100`,
    );

    const milestone = milestones.find((candidate) => candidate.title === title);

    if (!milestone)
      return yield* refuse(`${target.repository} has no open milestone named ${title}.`);

    return yield* editIssue(target, { milestone: milestone.number });
  });
}

function review(target: ForgeItemTarget, action: ActionOf<"review">) {
  const body = action.body.trim();

  if (action.verdict !== "approve" && !body && !action.comments.length)
    return refuse("Write a comment or add one on a line before you submit this review.");

  if (action.comments.some((comment) => !comment.body.trim()))
    return refuse("One of your line comments is empty. Write it or remove it, then submit.");

  const submitted = {
    commit_id: action.headCommit,
    event: reviewEvents[action.verdict],
    comments: action.comments.map((comment) => ({
      path: comment.path,
      line: comment.line,
      side: comment.side === "old" ? "LEFT" : "RIGHT",
      body: comment.body,
    })),
  };

  return rest(
    target.hostname,
    "POST",
    `${pullPath(target)}/reviews`,
    body ? { ...submitted, body } : submitted,
  );
}

function merge(target: ForgeItemTarget, action: ActionOf<"merge">) {
  return Effect.gen(function* () {
    const current = yield* currentPullRequest(target);

    if (current.headRefOid !== action.headCommit)
      return yield* refuse(
        `New commits reached #${target.number} since you loaded it. Refresh and review them, then merge.`,
      );

    const allowed = {
      squash: current.baseRepository?.squashMergeAllowed,
      merge: current.baseRepository?.mergeCommitAllowed,
      rebase: current.baseRepository?.rebaseMergeAllowed,
    }[action.method];

    if (!allowed)
      return yield* refuse(
        `${current.baseRepository?.nameWithOwner ?? "The base repository"} doesn't allow ${mergeLabels[action.method]} merges. Choose another merge method.`,
      );

    return yield* graphql(target.hostname, [
      `query=${mergeMutation}`,
      `id=${current.id}`,
      `method=${action.method.toUpperCase()}`,
      `expected=${action.headCommit}`,
    ]);
  });
}

function retryChecks(target: ForgeItemTarget) {
  return Effect.gen(function* () {
    const { headRefOid } = yield* currentPullRequest(target);
    const runs = `${repositoryPath(target.repository)}/actions/runs`;
    const { workflow_runs } = yield* restJson(
      WorkflowRuns,
      target.hostname,
      "GET",
      `${runs}?head_sha=${encodeURIComponent(headRefOid)}&per_page=100`,
    );

    const failed = workflow_runs.filter(({ conclusion }) =>
      ["failure", "timed_out", "cancelled"].includes(conclusion ?? ""),
    );

    if (!failed.length)
      return yield* refuse(
        "This pull request's latest commit has no failed GitHub Actions runs to retry.",
      );

    return yield* Effect.forEach(
      failed,
      ({ id }) => rest(target.hostname, "POST", `${runs}/${id}/rerun-failed-jobs`),
      { discard: true },
    );
  });
}

const pullRequestActions: ReadonlySet<ForgeItemAction["type"]> = new Set([
  "reply",
  "resolve-thread",
  "mark-ready",
  "set-reviewers",
  "review",
  "merge",
  "retry-checks",
]);

export function actOnGithubItem(
  target: ForgeItemTarget,
  action: ForgeItemAction,
): Effect.Effect<void, unknown> {
  if (target.kind === "issue" && pullRequestActions.has(action.type))
    return refuse("Only pull requests support this action.");

  return Match.value(action).pipe(
    Match.withReturnType<Effect.Effect<unknown, unknown>>(),
    Match.discriminatorsExhaustive("type")({
      comment: ({ body }) =>
        writtenBody(body).pipe(
          Effect.flatMap((written) =>
            rest(target.hostname, "POST", `${issuePath(target)}/comments`, { body: written }),
          ),
        ),
      reply: (command) => reply(target, command),
      "resolve-thread": ({ threadId, resolved }) =>
        graphql(target.hostname, [
          `query=${resolved ? resolveMutation : unresolveMutation}`,
          `threadId=${threadId}`,
        ]),
      "set-open": ({ open }) =>
        rest(target.hostname, "PATCH", itemPath(target), { state: open ? "open" : "closed" }),
      "mark-ready": () =>
        currentPullRequest(target).pipe(
          Effect.flatMap(({ id }) =>
            graphql(target.hostname, [`query=${readyMutation}`, `id=${id}`]),
          ),
        ),
      edit: (command) => edit(target, command),
      "set-labels": ({ labels }) => editIssue(target, { labels }),
      "set-assignees": ({ assignees }) => setAssignees(target, assignees),
      "set-reviewers": ({ reviewers }) => setReviewers(target, reviewers),
      "set-milestone": ({ milestone }) => setMilestone(target, milestone),
      review: (command) => review(target, command),
      merge: (command) => merge(target, command),
      "retry-checks": () => retryChecks(target),
    }),
    Effect.asVoid,
    Effect.provideService(PooledForgeCalls, false),
  );
}

export function openGithubPullRequest(
  command: OpenPullRequestCommand,
): Effect.Effect<OpenedItem, unknown> {
  const { hostname, repository }: ForgeRepositoryTarget = command.repository;

  return Effect.gen(function* () {
    const title = yield* validTitle(command.title);

    if (command.base === command.head)
      return yield* refuse("Choose two different branches to open a pull request.");

    const { number, html_url: url = null } = yield* restJson(
      Created,
      hostname,
      "POST",
      `${repositoryPath(repository)}/pulls`,
      {
        title,
        body: command.body,
        base: command.base,
        head: command.head,
        draft: command.draft,
      },
    );

    const target = { hostname, repository, number };

    const extras = [
      {
        wanted: command.reviewers.length > 0,
        request: requestReviewers(target, "POST", command.reviewers),
        problem: `Couldn't request a review from ${names(command.reviewers)}.`,
      },
      {
        wanted: command.assignees.length > 0,
        request: setAssignees(target, command.assignees),
        problem: `Couldn't assign ${names(command.assignees)}.`,
      },
      {
        wanted: command.labels.length > 0,
        request: rest(hostname, "POST", `${issuePath(target)}/labels`, { labels: command.labels }),
        problem: `Couldn't add the ${command.labels.length === 1 ? "label" : "labels"} ${names(command.labels)}.`,
      },
      {
        wanted: command.milestone !== null,
        request: setMilestone(target, command.milestone),
        problem: `Couldn't set the milestone ${command.milestone ?? ""}.`,
      },
    ].filter(({ wanted }) => wanted);

    const problems = yield* Effect.forEach(extras, ({ request, problem }) =>
      Effect.match(request, { onSuccess: () => [], onFailure: () => [problem] }),
    );

    return { number, url: httpsUrl(url), problems: problems.flat() };
  }).pipe(Effect.provideService(PooledForgeCalls, false));
}
