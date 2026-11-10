import { Schema } from "effect";

import {
  PullRequestFields,
  PullRequestNode,
  DefaultBranch,
  pullRequestFieldList,
  pullRequestFragment,
} from "./lookup";

export const RepositoryTarget = Schema.fromJsonString(
  Schema.Struct({
    data: Schema.Struct({
      repository: Schema.Struct({
        id: Schema.String,
        defaultBranchRef: Schema.NullOr(Schema.Struct({ name: Schema.String })),
        parent: Schema.NullOr(
          Schema.Struct({
            id: Schema.String,
            nameWithOwner: Schema.String,
            defaultBranchRef: Schema.NullOr(Schema.Struct({ name: Schema.String })),
          }),
        ),
      }),
    }),
  }),
);

export const CreatedPullRequest = Schema.fromJsonString(
  Schema.Struct({
    data: Schema.Struct({
      createPullRequest: Schema.Struct({ pullRequest: Schema.Struct(PullRequestFields) }),
    }),
  }),
);

export const UpdatedPullRequest = Schema.fromJsonString(
  Schema.Struct({
    data: Schema.Struct({
      updatePullRequest: Schema.Struct({ pullRequest: PullRequestNode }),
    }),
  }),
);

export const MergedPullRequest = Schema.fromJsonString(
  Schema.Struct({
    data: Schema.Struct({
      mergePullRequest: Schema.Struct({ pullRequest: PullRequestNode }),
    }),
  }),
);

export const BaseBranches = Schema.fromJsonString(
  Schema.Struct({
    data: Schema.Struct({
      repository: Schema.Struct({
        defaultBranchRef: DefaultBranch,
        refs: Schema.Struct({ nodes: Schema.Array(Schema.Struct({ name: Schema.String })) }),
      }),
    }),
  }),
);

export const repositoryQuery = `query($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) {
    id
    defaultBranchRef { name }
    parent { id nameWithOwner defaultBranchRef { name } }
  }
}`;

export const createMutation = `mutation($repositoryId: ID!, $baseRefName: String!, $headRefName: String!, $headRepositoryId: ID, $title: String!, $body: String!) {
  createPullRequest(input: { repositoryId: $repositoryId, baseRefName: $baseRefName, headRefName: $headRefName, headRepositoryId: $headRepositoryId, title: $title, body: $body }) {
    pullRequest { ${pullRequestFieldList} }
  }
}`;

export const updateMutation = `mutation($id: ID!, $title: String!, $body: String!, $base: String!) {
  updatePullRequest(input: { pullRequestId: $id, title: $title, body: $body, baseRefName: $base }) {
    pullRequest { ...pullRequest }
  }
}
${pullRequestFragment}`;

export const mergeMutation = `mutation($id: ID!, $method: PullRequestMergeMethod!, $expected: GitObjectID!) {
  mergePullRequest(input: { pullRequestId: $id, mergeMethod: $method, expectedHeadOid: $expected }) {
    pullRequest { ...pullRequest }
  }
}
${pullRequestFragment}`;

export const branchesQuery = `query($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) {
    defaultBranchRef { name }
    refs(refPrefix: "refs/heads/", first: 100, orderBy: { field: TAG_COMMIT_DATE, direction: DESC }) { nodes { name } }
  }
}`;
