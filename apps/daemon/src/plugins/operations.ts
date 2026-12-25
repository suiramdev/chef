import type { ChefOperations, OperationName } from "@chef/plugin-sdk/daemon";
import { StartMissionCommand } from "@chef/protocol";
import { Result, Schema } from "effect";

type Input<Name extends OperationName> = ChefOperations[Name]["input"];

type Run = (input: unknown) => Promise<unknown>;

export type OperationOverride = (input: unknown, original: Run) => Promise<unknown>;

const decodeMissionStart = Schema.decodeUnknownResult(StartMissionCommand);

const operations = {
  "mission.start": {
    check: (input: unknown) =>
      Result.map(
        decodeMissionStart({ ...Object(input), type: "start-mission" }),
        ({ type: _type, draftId: _draftId, ...mission }) => mission,
      ),
  },
};

export const isOperation = (name: string): name is OperationName => Object.hasOwn(operations, name);

type CheckedInputs = {
  readonly "mission.start": Omit<StartMissionCommand, "type" | "draftId">;
};

export type CheckedInput<Name extends OperationName> = CheckedInputs[Name];

export function checkInput(name: OperationName, input: unknown): unknown {
  const checked = operations[name].check(input);

  if (Result.isFailure(checked)) throw new Error(checked.failure.message);

  return checked.success;
}

const overrides = new Map<string, OperationOverride>();

export function setOperationOverrides(next: ReadonlyMap<string, OperationOverride>): void {
  overrides.clear();

  for (const [name, override] of next) overrides.set(name, override);
}

export async function runOperation<Name extends OperationName, Value>(
  name: Name,
  input: Input<Name>,
  original: (input: CheckedInput<Name>) => Promise<Value>,
): Promise<Value> {
  const override = overrides.get(name);

  // SAFETY: Chef's own input already passed this operation's schema when its command was decoded or built.
  if (!override) return original(input as CheckedInput<Name>);

  // SAFETY: checkInput returns the input this operation's schema decoded, and an override can only return what the original returned.
  return (await override(input, (given) =>
    original(checkInput(name, given) as CheckedInput<Name>),
  )) as Value;
}
