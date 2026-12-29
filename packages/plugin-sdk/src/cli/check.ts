import path from "node:path";

import { satisfies, validRange } from "semver";

import { callKind, type FoundTarget, scanCode } from "../scan";
import { type Addresses, splitTarget, targetKind, targetStatus } from "../targets";
import { type BuiltPart, compile } from "./build";
import type { OverridePoints } from "./points";
import { partNames, type Project } from "./project";

export interface CheckedOverride {
  readonly target: string;
  readonly problem: string | null;
}

export interface CheckReport {
  readonly overrides: ReadonlyArray<CheckedOverride>;
  readonly problems: ReadonlyArray<string>;
  readonly unreadable: ReadonlyArray<string>;
  readonly unbuilt: ReadonlyArray<string>;
}

function elsewhere(address: string, others: Addresses): string {
  return Object.hasOwn(others, address)
    ? "It belongs to the other part of the plug-in: only that part can change it."
    : "This Chef has nothing at this address. Look for its new one with chef-plugin find.";
}

function overrideProblem(
  { target, call }: FoundTarget,
  { part }: BuiltPart,
  points: OverridePoints,
): string | null {
  if (call === "operation")
    return points.operations.includes(target) ? null : "This Chef has no operation with this name.";

  const { address, fingerprint } = splitTarget(target);
  const addresses = points[part];
  const status = targetStatus(target, addresses, callKind(call));

  if (status === "on") return null;

  if (status === "missing")
    return Object.hasOwn(addresses, address)
      ? `chef.${call} can't change it: ${targetKind(address) === "element" ? "use chef.press or chef.element" : "use chef.component or chef.function"}.`
      : elsewhere(address, points[part === "app" ? "daemon" : "app"]);

  return fingerprint === undefined
    ? `Several parts share this address. Add its fingerprint: ${address}@${addresses[address]}`
    : `This Chef changed it. Check that the override still does the right thing, then use ${address}@${addresses[address]}`;
}

const importProblems = ({ part, imports }: BuiltPart, { modules }: OverridePoints) =>
  [...new Set(imports)]
    .filter((name) =>
      part === "app"
        ? !modules.includes(name)
        : /^@(?:use)?chef\//.test(name) && name !== "@usechef/plugin-sdk/daemon",
    )
    .map((name) => `Its ${partNames[part]} imports ${name}, which this Chef doesn't provide.`);

export async function check(project: Project, points: OverridePoints): Promise<CheckReport> {
  const { sdk } = project.manifest;
  const parts = await compile(project);

  const sdkProblem =
    validRange(sdk) === null
      ? `Its SDK version, ${sdk}, isn't a valid range.`
      : satisfies(points.sdk, sdk)
        ? null
        : `It needs version ${sdk} of the plug-in SDK, and this Chef has ${points.sdk}.`;

  const scans = parts.map((part) => ({ part, ...scanCode(part.code) }));

  return {
    overrides: scans.flatMap(({ part, targets }) =>
      targets.map((found) => ({
        target: found.target,
        problem: overrideProblem(found, part, points),
      })),
    ),
    problems: [
      ...(sdkProblem === null ? [] : [sdkProblem]),
      ...(parts.length === 0 ? ['Its "chef" section names no part: add "app" or "daemon".'] : []),
      ...parts.flatMap((part) => importProblems(part, points)),
    ],
    unbuilt: parts.flatMap(({ built, output }) =>
      built ? [] : [path.relative(project.folder, output)],
    ),
    unreadable: scans.flatMap(({ unreadable }) => unreadable),
  };
}
