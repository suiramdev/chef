import type { ForgeItemAction, ForgeItemTarget, ForgeReviewComment } from "@chef/domain";
import type { OpenPullRequestCommand } from "@chef/protocol";
import { Effect, Match, Result, Schema } from "effect";

import { RepositoryError } from "../../projects/repositories";
import type { OpenedItem } from "../adapter";
import { httpsUrl } from "../remote";
import { glabMessage, mergeCurrent, movedHead } from "./actions";
import { glabApi, glabFailureKind, glabJson, type JsonBody } from "./glab";
import { MergeRequest, Project, projectPath } from "./merge-requests";

type Review = Extract<ForgeItemAction, { type: "review" }>;

const Users = Schema.Array(Schema.Struct({ id: Schema.Int, username: Schema.String }));

const Milestones = Schema.Array(Schema.Struct({ id: Schema.Int, title: Schema.String }));

const People = Schema.Array(Schema.Struct({ username: Schema.String }));

const ReviewedMergeRequest = Schema.Struct({
  sha: Schema.NullOr(Schema.String),
  diff_refs: Schema.optional(
    Schema.NullOr(
      Schema.Struct({
        base_sha: Schema.String,
        start_sha: Schema.String,
        head_sha: Schema.String,
      }),
    ),
  ),
});

const OpenedMergeRequest = Schema.Struct({
  iid: Schema.Int,
  web_url: Schema.optional(Schema.String),
  assignees: Schema.optional(People),
  reviewers: Schema.optional(People),
});

const refuse = (message: string) => Effect.fail(new RepositoryError(message, "repository"));

export const itemPath = ({ repository, kind, number }: ForgeItemTarget) =>
  `${projectPath(repository)}/${kind === "pull-request" ? "merge_requests" : "issues"}/${number}`;

export function gitlabFailure(cause: unknown, hostname: string, doing: string): string {
  if (cause instanceof RepositoryError) return cause.message;
  const message = glabMessage(cause);

  return Match.value(glabFailureKind(cause)).pipe(
    Match.when("missing-cli", () => `Install GitLab CLI (glab) to ${doing}.`),
    Match.when("sign-in", () => `Sign in with glab auth login --hostname ${hostname} to ${doing}.`),
    Match.when(
      "not-found",
      () => "GitLab can't find this with your glab sign-in. Check your access.",
    ),
    Match.when("forbidden", () => `You don't have permission on GitLab to ${doing}.`),
    Match.orElse(() =>
      message
        ? `GitLab couldn't ${doing}: ${message}`
        : `GitLab couldn't ${doing}. Check your connection, then try again.`,
    ),
  );
}

const refusedAs =
  (message: string) =>
  <A>(effect: Effect.Effect<A, unknown>): Effect.Effect<A, unknown> =>
    effect.pipe(
      Effect.catchIf(
        (cause) => glabFailureKind(cause) === "sign-in",
        () => refuse(message),
      ),
    );

function userId(hostname: string, username: string) {
  return glabJson(Users, hostname, `users?username=${encodeURIComponent(username)}`).pipe(
    Effect.flatMap((users) => {
      const user = users.find((item) => item.username.toLowerCase() === username.toLowerCase());

      return user ? Effect.succeed(user.id) : refuse(`GitLab has no user named ${username}.`);
    }),
  );
}

const userIds = (hostname: string, usernames: ReadonlyArray<string>) =>
  Effect.forEach(usernames, (username) => userId(hostname, username), { concurrency: 4 }).pipe(
    Effect.map((ids) => (ids.length ? ids : [0])),
  );

function milestoneId(hostname: string, repository: string, title: string) {
  return glabJson(
    Milestones,
    hostname,
    `${projectPath(repository)}/milestones?title=${encodeURIComponent(title)}&include_ancestors=true`,
  ).pipe(
    Effect.flatMap((milestones) => {
      const milestone = milestones.find((item) => item.title === title);

      return milestone
        ? Effect.succeed(milestone.id)
        : refuse(`${repository} has no milestone named ${title}.`);
    }),
  );
}

function linePosition(
  comment: ForgeReviewComment,
  refs: { base_sha: string; start_sha: string; head_sha: string },
) {
  const [newLine, oldLine] =
    comment.side === "new" ? [comment.line, comment.otherLine] : [comment.otherLine, comment.line];

  return {
    ...refs,
    position_type: "text",
    old_path: comment.originalPath ?? comment.path,
    new_path: comment.path,
    new_line: newLine ?? undefined,
    old_line: oldLine ?? undefined,
  };
}

function sendReview(target: ForgeItemTarget, review: Review): Effect.Effect<void, unknown> {
  const { hostname, number } = target;
  const path = itemPath(target);
  const body = review.body.trim();

  if (review.verdict === "comment" && !body && review.comments.length === 0)
    return refuse("Write a comment or add one on a line before you send this review.");

  if (review.comments.some((comment) => !comment.body.trim()))
    return refuse("One of the line comments is empty. Write it or remove it.");

  return Effect.gen(function* () {
    const current = yield* glabJson(ReviewedMergeRequest, hostname, path);

    if (current.sha !== review.headCommit)
      return yield* Effect.fail(movedHead(number, "send your review"));

    const refs = current.diff_refs;

    if (!refs && review.comments.length > 0)
      return yield* refuse(
        "GitLab is still preparing this merge request's changes. Try again in a moment.",
      );

    const note =
      review.verdict === "request-changes"
        ? [body, "/request_changes"].filter(Boolean).join("\n\n")
        : body;

    const parts = [
      ...(refs
        ? review.comments.map((comment) =>
            glabApi(hostname, `${path}/discussions`, {
              method: "POST",
              body: { body: comment.body, position: linePosition(comment, refs) },
            }),
          )
        : []),
      ...(note
        ? [glabApi(hostname, `${path}/notes`, { method: "POST", body: { body: note } })]
        : []),
      ...(review.verdict === "approve"
        ? [
            glabApi(hostname, `${path}/approve`, {
              method: "POST",
              body: { sha: review.headCommit },
            }).pipe(
              refusedAs(
                `GitLab won't let you approve !${number}. You may have approved it already, or its approval rules exclude you.`,
              ),
            ),
          ]
        : []),
    ];

    for (const [index, part] of parts.entries())
      yield* part.pipe(
        Effect.catch((cause) =>
          index === 0
            ? Effect.fail(cause)
            : refuse(
                `Only the first ${index} of ${parts.length} parts of this review reached GitLab. ${gitlabFailure(cause, hostname, "send the rest of your review")}`,
              ),
        ),
      );
  });
}

function merge(target: ForgeItemTarget, action: Extract<ForgeItemAction, { type: "merge" }>) {
  const { hostname, repository, number } = target;

  return Effect.gen(function* () {
    const [project, current] = yield* Effect.all(
      [
        glabJson(Project, hostname, projectPath(repository)),
        glabJson(MergeRequest, hostname, itemPath(target)),
      ],
      { concurrency: "unbounded" },
    );

    yield* mergeCurrent(hostname, project, current, {
      number,
      headCommit: action.headCommit,
      method: action.method,
    }).pipe(refusedAs(`GitLab won't let you merge !${number} into ${current.target_branch}.`));
  });
}

function retryChecks(target: ForgeItemTarget) {
  return Effect.gen(function* () {
    const node = yield* glabJson(MergeRequest, target.hostname, itemPath(target));
    const pipeline = node.head_pipeline;

    if (!pipeline) return yield* refuse(`!${target.number} has no pipeline to retry.`);

    yield* glabApi(
      target.hostname,
      `projects/${pipeline.project_id ?? node.target_project_id}/pipelines/${pipeline.id}/retry`,
      { method: "POST" },
    );
  });
}

const draftPrefix = /^\s*(?:(?:\[(?:draft|wip)\]|\(draft\)|(?:draft|wip):)\s*)+/i;

const mergeRequestActions = new Set<ForgeItemAction["type"]>([
  "mark-ready",
  "set-reviewers",
  "review",
  "merge",
  "retry-checks",
]);

export function actOnGitlabItem(
  target: ForgeItemTarget,
  action: ForgeItemAction,
): Effect.Effect<void, unknown> {
  const { hostname, repository } = target;
  const path = itemPath(target);
  const post = (endpoint: string, body: JsonBody) =>
    glabApi(hostname, `${path}/${endpoint}`, { method: "POST", body });

  const put = (body: JsonBody, endpoint = path) =>
    glabApi(hostname, endpoint, { method: "PUT", body });

  if (target.kind === "issue" && mergeRequestActions.has(action.type))
    return refuse("This only works on merge requests, and this is an issue.");

  return Match.value(action).pipe(
    Match.withReturnType<Effect.Effect<unknown, unknown>>(),
    Match.discriminatorsExhaustive("type")({
      comment: ({ body }) =>
        body.trim() ? post("notes", { body }) : refuse("Write a comment first."),
      reply: ({ threadId, body }) =>
        body.trim()
          ? post(`discussions/${encodeURIComponent(threadId)}/notes`, { body })
          : refuse("Write a reply first."),
      "resolve-thread": ({ threadId, resolved }) =>
        put({ resolved }, `${path}/discussions/${encodeURIComponent(threadId)}`),
      "set-open": ({ open }) => put({ state_event: open ? "reopen" : "close" }),
      "mark-ready": () =>
        glabJson(MergeRequest, hostname, path).pipe(
          Effect.flatMap(({ title }) => {
            const ready = title.replace(draftPrefix, "").trim();

            if (!ready) return refuse("Give this merge request a title before you mark it ready.");

            return ready === title ? Effect.void : put({ title: ready });
          }),
        ),
      edit: ({ title, body }) =>
        title.trim()
          ? put({ title: title.trim(), description: body })
          : refuse("Write a title first."),
      "set-labels": ({ labels }) =>
        labels.some((label) => label.includes(","))
          ? refuse("GitLab label names can't contain commas.")
          : put({ labels: labels.join(",") }),
      "set-assignees": ({ assignees }) =>
        userIds(hostname, assignees).pipe(Effect.flatMap((assignee_ids) => put({ assignee_ids }))),
      "set-reviewers": ({ reviewers }) =>
        userIds(hostname, reviewers).pipe(Effect.flatMap((reviewer_ids) => put({ reviewer_ids }))),
      "set-milestone": ({ milestone }) =>
        (milestone === null
          ? Effect.succeed(0)
          : milestoneId(hostname, repository, milestone)
        ).pipe(Effect.flatMap((milestone_id) => put({ milestone_id }))),
      review: (review) => sendReview(target, review),
      merge: (command) => merge(target, command),
      "retry-checks": () => retryChecks(target),
    }),
    Effect.asVoid,
  );
}

type Extra = { fields: JsonBody; problems: ReadonlyArray<string> };

const reviewProblem = (username: string) => `Couldn't request a review from ${username}.`;

const assignProblem = (username: string) => `Couldn't assign ${username}.`;

function peopleExtra(
  hostname: string,
  usernames: ReadonlyArray<string>,
  field: "assignee_ids" | "reviewer_ids",
  problem: (username: string) => string,
) {
  return Effect.forEach(usernames, (username) => userId(hostname, username).pipe(Effect.result), {
    concurrency: 4,
  }).pipe(
    Effect.map((results): Extra => {
      const ids = results.filter(Result.isSuccess).map(({ success }) => success);

      return {
        fields: ids.length ? { [field]: ids } : {},
        problems: usernames
          .filter((_, index) => {
            const result = results[index];

            return !result || Result.isFailure(result);
          })
          .map(problem),
      };
    }),
  );
}

function milestoneExtra(hostname: string, repository: string, title: string | null) {
  if (title === null) return Effect.succeed<Extra>({ fields: {}, problems: [] });

  return milestoneId(hostname, repository, title).pipe(
    Effect.map((milestone_id): Extra => ({ fields: { milestone_id }, problems: [] })),
    Effect.orElseSucceed((): Extra => ({
      fields: {},
      problems: [`Couldn't set the milestone ${title}.`],
    })),
  );
}

function labelsExtra(labels: ReadonlyArray<string>): Extra {
  const possible = labels.filter((label) => !label.includes(","));

  return {
    fields: possible.length ? { labels: possible.join(",") } : {},
    problems: labels
      .filter((label) => label.includes(","))
      .map((label) => `Couldn't add the label ${label}.`),
  };
}

const extraProblems: Record<string, string> = {
  assignee_ids: "Couldn't assign anyone.",
  reviewer_ids: "Couldn't request reviews.",
  milestone_id: "Couldn't set the milestone.",
  labels: "Couldn't add the labels.",
};

function dropped(
  wanted: ReadonlyArray<string>,
  kept: typeof People.Type | undefined,
  problem: (username: string) => string,
): ReadonlyArray<string> {
  if (!kept) return [];
  const names = new Set(kept.map(({ username }) => username.toLowerCase()));

  return wanted.filter((username) => !names.has(username.toLowerCase())).map(problem);
}

const isRejected = (cause: unknown) =>
  glabMessage(cause) !== undefined &&
  ["failed", "forbidden", "not-found"].includes(glabFailureKind(cause)) &&
  !/already exists/i.test(glabMessage(cause) ?? "");

export function openGitlabMergeRequest(
  command: OpenPullRequestCommand,
): Effect.Effect<OpenedItem, unknown> {
  const { hostname, repository } = command.repository;
  const title = command.title.trim();

  if (!title) return refuse("Write a title first.");

  if (command.base === command.head)
    return refuse("Choose two different branches for this merge request.");

  const endpoint = `${projectPath(repository)}/merge_requests`;

  const required = {
    source_branch: command.head,
    target_branch: command.base,
    title: command.draft && !draftPrefix.test(title) ? `Draft: ${title}` : title,
    description: command.body,
  };

  const create = (fields: JsonBody) =>
    glabJson(OpenedMergeRequest, hostname, endpoint, {
      method: "POST",
      body: { ...required, ...fields },
    });

  return Effect.gen(function* () {
    const extras = [
      ...(yield* Effect.all(
        [
          peopleExtra(hostname, command.assignees, "assignee_ids", assignProblem),
          peopleExtra(hostname, command.reviewers, "reviewer_ids", reviewProblem),
          milestoneExtra(hostname, repository, command.milestone),
        ],
        { concurrency: "unbounded" },
      )),
      labelsExtra(command.labels),
    ];

    const fields: JsonBody = Object.assign({}, ...extras.map((extra) => extra.fields));
    const problems = extras.flatMap((extra) => extra.problems);
    const withExtras = yield* create(fields).pipe(Effect.result);

    if (Result.isSuccess(withExtras)) {
      const { iid, web_url: url = null, assignees, reviewers } = withExtras.success;

      return {
        number: iid,
        url: httpsUrl(url),
        problems: [
          ...new Set([
            ...problems,
            ...dropped(command.assignees, assignees, assignProblem),
            ...dropped(command.reviewers, reviewers, reviewProblem),
          ]),
        ],
      };
    }

    if (Object.keys(fields).length === 0 || !isRejected(withExtras.failure))
      return yield* Effect.fail(withExtras.failure);

    const { iid, web_url: url = null } = yield* create({});
    const failed = yield* Effect.forEach(Object.entries(fields), ([field, value]) =>
      glabApi(hostname, `${endpoint}/${iid}`, { method: "PUT", body: { [field]: value } }).pipe(
        Effect.as<ReadonlyArray<string>>([]),
        Effect.orElseSucceed(() => [extraProblems[field] ?? `Couldn't set ${field}.`]),
      ),
    );

    return { number: iid, url: httpsUrl(url), problems: [...problems, ...failed.flat()] };
  });
}
