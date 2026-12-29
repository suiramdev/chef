import { sdkVersion } from "@usechef/plugin-sdk/version";
import { satisfies, validRange } from "semver";

export function sdkProblem(sdk: string): string | null {
  if (validRange(sdk) === null) return `Its SDK version, ${sdk}, isn't a valid range.`;

  return satisfies(sdkVersion, sdk)
    ? null
    : `It needs version ${sdk} of the plug-in SDK, and this Chef has ${sdkVersion}.`;
}
