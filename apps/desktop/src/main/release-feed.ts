import { Schema } from "effect";

const Release = Schema.Struct({
  version: Schema.String.check(
    Schema.isPattern(/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/),
  ),
  files: Schema.Record(Schema.String, Schema.String.check(Schema.isPattern(/^[0-9a-f]{64}$/))),
});

export type Release = typeof Release.Type;

export const decodeRelease = Schema.decodeUnknownSync(Schema.fromJsonString(Release));

export function releaseFile(platform: NodeJS.Platform, arch: string): string {
  return `Chef-${platform}-${arch}.${platform === "darwin" ? "zip" : "tar.gz"}`;
}

export function isNewerVersion(candidate: string, current: string): boolean {
  const [candidateCore = "", ...candidatePre] = candidate.split("-");
  const [currentCore = "", ...currentPre] = current.split("-");
  const core = candidateCore.localeCompare(currentCore, "en", { numeric: true });

  if (core !== 0) return core > 0;
  if (candidatePre.length === 0 || currentPre.length === 0)
    return candidatePre.length === 0 && currentPre.length > 0;

  return candidatePre.join("-").localeCompare(currentPre.join("-"), "en", { numeric: true }) > 0;
}
