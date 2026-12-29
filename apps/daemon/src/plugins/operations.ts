import { CommitAction, MissionId } from "@chef/domain";
import { OpenPullRequestCommand, SendMessageCommand, StartMissionCommand } from "@chef/protocol";
import type { ChefOperations, OperationName } from "@usechef/plugin-sdk/daemon";
import { Result, Schema, Struct } from "effect";

type Input<Name extends OperationName> = ChefOperations[Name]["input"];

type InputField<Name extends OperationName> =
  Input<Name> extends infer Shape ? (Shape extends object ? keyof Shape : never) : never;

type Run = (input: unknown) => Promise<unknown>;

export type OperationOverride = (input: unknown, original: Run) => Promise<unknown>;

const MissionStart = StartMissionCommand.mapFields(Struct.omit(["type", "draftId"]));

const MissionArchive = Schema.Struct({ missionId: MissionId });

const MessageSend = Schema.Struct({ text: SendMessageCommand.fields.prompt });

const ChangesCommit = CommitAction.mapFields(Struct.omit(["kind"]));

const PullRequestOpen = Schema.Union([
  Schema.Struct({
    from: Schema.Literal("mission"),
    title: Schema.String,
    body: Schema.String,
  }),
  OpenPullRequestCommand.mapFields(Struct.omit(["type", "repository"])).pipe(
    Schema.fieldsAssign({ from: Schema.Literal("branch") }),
  ),
]);

export type CheckedInputs = {
  readonly "mission.start": typeof MissionStart.Type;
  readonly "mission.archive": typeof MissionArchive.Type;
  readonly "message.send": typeof MessageSend.Type;
  readonly "changes.commit": typeof ChangesCommit.Type;
  readonly "pull-request.open": typeof PullRequestOpen.Type;
};

export type CheckedInput<Name extends OperationName> = CheckedInputs[Name];

type Operation<Name extends OperationName> = {
  readonly fixed: ReadonlyArray<InputField<Name>>;
  readonly check: (input: unknown) => Result.Result<CheckedInput<Name>, Schema.SchemaError>;
};

const operations: { readonly [Name in OperationName]: Operation<Name> } = {
  "mission.start": {
    fixed: ["startedBy"],
    check: Schema.decodeUnknownResult(MissionStart),
  },
  "mission.archive": { fixed: [], check: Schema.decodeUnknownResult(MissionArchive) },
  "message.send": { fixed: ["to", "sentBy"], check: Schema.decodeUnknownResult(MessageSend) },
  "changes.commit": {
    fixed: ["missionId", "repositoryId"],
    check: Schema.decodeUnknownResult(ChangesCommit),
  },
  "pull-request.open": {
    fixed: ["from", "missionId", "repositoryId", "repository"],
    check: Schema.decodeUnknownResult(PullRequestOpen),
  },
};

export const isOperation = (name: string): name is OperationName => Object.hasOwn(operations, name);

export function changedInput(name: OperationName, given: unknown, input: unknown) {
  const asked = Object(input);

  return {
    ...Object(given),
    ...Object.fromEntries(
      operations[name].fixed.flatMap((field) =>
        Object.hasOwn(asked, field) ? [[field, asked[field]]] : [],
      ),
    ),
  };
}

export function checkInput<Name extends OperationName>(
  name: Name,
  input: unknown,
): CheckedInput<Name> {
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
  resultOf: (value: Value) => ChefOperations[Name]["result"],
): Promise<Value> {
  const override = overrides.get(name);

  // SAFETY: Chef's own input already passed this operation's schema when its command was decoded or built.
  if (!override) return original(input as CheckedInput<Name>);

  const outcomes: Value[] = [];

  await override(input, async (given) => {
    const value = await original(checkInput(name, given));

    outcomes.push(value);

    return resultOf(value);
  });

  const [outcome] = outcomes;

  // SAFETY: an override that resolves without Chef's part having run is refused before it gets here, so there is an outcome, which can be undefined itself.
  return outcome as Value;
}
