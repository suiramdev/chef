import { ForgeRepositoryTarget, type Repository } from "@chef/domain";
import { Option, Schema } from "effect";

export function forgeRepositoryTarget({
  remoteUrl,
  provider,
  owner,
}: Pick<Repository, "remoteUrl" | "provider" | "owner">): Option.Option<ForgeRepositoryTarget> {
  if (!remoteUrl || !provider) return Option.none();
  const scp = /^(?:[^@/\s]+@)?([^:/\s]+):(?!\/)(.+)$/.exec(remoteUrl);
  const url = scp ? `ssh://${scp[1]}/${scp[2]}` : remoteUrl;

  if (!URL.canParse(url)) return Option.none();
  const { hostname, pathname } = new URL(url);
  const path = pathname.replace(/^\/+|\/+$/g, "").replace(/\.git$/, "");
  const name = path.split("/").at(-1);

  return Schema.decodeUnknownOption(ForgeRepositoryTarget)({
    provider,
    hostname,
    repository: owner ? `${owner}/${name}` : path,
  });
}

export const forgeRepositoryKey = ({
  hostname,
  repository,
}: Pick<ForgeRepositoryTarget, "hostname" | "repository">): string =>
  `${hostname}/${repository}`.toLowerCase();
