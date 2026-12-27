import { forgeItemId } from "@chef/client-runtime/forge-item-id";
import { forgeRepositoryTarget } from "@chef/client-runtime/forge-repository";
import type { Project, PullRequest } from "@chef/domain";
import { Option } from "effect";
import { router } from "expo-router";
import { openBrowserAsync } from "expo-web-browser";

import type { EnvironmentView } from "../model/environments";
import { environmentParam } from "../model/use-environments";

export function openPullRequest(
  environment: EnvironmentView,
  project: Project | null,
  repositoryId: string,
  { number, url }: Pick<PullRequest, "number" | "url">,
): void {
  const repository = project?.repositories.find((entry) => entry.id === repositoryId);
  const target = repository ? Option.getOrUndefined(forgeRepositoryTarget(repository)) : undefined;

  if (target)
    router.push({
      pathname: "/env/[environmentId]/item/[itemId]",
      params: {
        environmentId: environmentParam(environment),
        itemId: forgeItemId({ ...target, kind: "pull-request", number }),
      },
    });
  else void openBrowserAsync(url);
}
