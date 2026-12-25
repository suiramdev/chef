import type { PluginDaemonPart } from "@chef/domain";
import type { ChefDaemon } from "@chef/plugin-sdk/daemon";
import { seam } from "@chef/plugin-sdk/seams";
import { log } from "evlog";

import { addresses } from "./addresses";
import { errorMessage, PluginError } from "./errors";
import {
  checkInput,
  isOperation,
  type OperationOverride,
  setOperationOverrides,
} from "./operations";
import type { RunningWork } from "./work";

type Call = (...args: ReadonlyArray<unknown>) => unknown;

type Next = (self: unknown, args: ReadonlyArray<unknown>) => unknown;

export type CheckArguments = (
  given: ReadonlyArray<unknown>,
  passed: ReadonlyArray<unknown>,
) => void;

type Registered = { readonly target: string; readonly override: Call };

type OverrideState = PluginDaemonPart["overrides"][number];

class Failures {
  private readonly fromChef = new Set<unknown>();
  private done = false;

  constructor(private readonly plugin: string) {}

  passOn(cause: unknown): unknown {
    this.fromChef.add(cause);

    return cause;
  }

  succeeded(): void {
    this.done = true;
  }

  name(cause: unknown, address: string) {
    if (this.fromChef.has(cause)) return cause;

    log.warn({
      action: "plugin_override_failed",
      plugin: this.plugin,
      address,
      error: errorMessage(cause),
    });

    return new PluginError(
      this.done
        ? `${this.plugin} failed after Chef had already done this: ${errorMessage(cause)}`
        : `${this.plugin} stopped this: ${errorMessage(cause)}`,
      { cause },
    );
  }
}

export class DaemonRegistrations {
  private readonly registered: Registered[] = [];

  constructor(
    private readonly plugin: string,
    private readonly running: RunningWork,
    private readonly checkArguments: CheckArguments,
  ) {}

  get all(): ReadonlyArray<Registered> {
    return this.registered;
  }

  readonly api: Pick<ChefDaemon, "operation" | "function"> = {
    operation: (name, override) => {
      if (!isOperation(name)) throw new Error(`Chef has no operation named ${String(name)}.`);

      // SAFETY: the operation's name decides the input and the next function the override gets, as the SDK's types state.
      this.registered.push({ target: name, override: override as Call });
    },
    function: (target, override) => {
      // SAFETY: the author states the arguments and the result of the function behind the address.
      this.registered.push({ target, override: override as Call });
    },
  };

  layer(override: Call, next: Next, address: string): Next {
    return (self, args) => {
      const failures = new Failures(this.plugin);
      const { work, until } = this.running.begin();

      const original = (...passed: ReadonlyArray<unknown>) => {
        this.checkArguments(args, passed);

        try {
          const result = next(self, passed);

          if (!(result instanceof Promise)) {
            failures.succeeded();

            return result;
          }

          return work.inChef(
            result.then(
              (value: unknown) => {
                failures.succeeded();

                return value;
              },
              (cause: unknown) => {
                throw failures.passOn(cause);
              },
            ),
          );
        } catch (cause) {
          throw failures.passOn(cause);
        }
      };

      try {
        const result = override(original, ...args);

        return result instanceof Promise
          ? until(result).catch((cause: unknown) => {
              throw failures.name(cause, address);
            })
          : result;
      } catch (cause) {
        throw failures.name(cause, address);
      }
    };
  }

  operationLayer(override: Call, next: OperationOverride, name: string): OperationOverride {
    return async (input, run) => {
      const failures = new Failures(this.plugin);
      const { work, until } = this.running.begin();
      let started: Promise<unknown> | undefined;

      const original = (changed: unknown) => {
        if (started) throw new Error("It called next twice.");

        if (isOperation(name)) checkInput(name, changed);

        started = work.inChef(
          next({ ...Object(changed), startedBy: Object(input).startedBy }, run).then(
            (value) => {
              failures.succeeded();

              return value;
            },
            (cause: unknown) => {
              throw failures.passOn(cause);
            },
          ),
        );

        started.catch(() => undefined);

        return started;
      };

      try {
        await until((async () => override(original, input))());

        if (!started) throw new Error("It gave no reason.");

        return await started;
      } catch (cause) {
        throw failures.name(cause, name);
      }
    };
  }
}

let overridden: ReadonlyArray<string> = [];

function stateOf(target: string): OverrideState {
  if (isOperation(target)) return { address: target, status: "on" };

  const [address = target, fingerprint] = target.split("@");
  const current = Object.hasOwn(addresses, address) ? addresses[address] : undefined;

  if (current === undefined) return { address, status: "missing" };

  return {
    address,
    status: fingerprint === undefined || fingerprint === current ? "on" : "changed",
  };
}

export function applyDaemonOverrides(
  plugins: ReadonlyArray<DaemonRegistrations>,
): ReadonlyArray<ReadonlyArray<OverrideState>> {
  const functions = new Map<string, Next>();
  const operations = new Map<string, OperationOverride>();
  const layers = plugins.flatMap((plugin) =>
    plugin.all.map(({ target, override }) => ({ plugin, override, ...stateOf(target) })),
  );

  for (const { plugin, override, address, status } of layers.toReversed()) {
    if (status !== "on") continue;

    if (isOperation(address)) {
      const next = operations.get(address) ?? ((input, run) => run(input));

      operations.set(address, plugin.operationLayer(override, next, address));
    } else {
      const next = functions.get(address) ?? ((self, args) => seam(address).original(self, args));

      functions.set(address, plugin.layer(override, next, address));
    }
  }

  for (const address of overridden) if (!functions.has(address)) seam(address).on = undefined;

  for (const [address, run] of functions)
    seam(address).on = (self, args) => run(self, Array.from(args));

  setOperationOverrides(operations);
  overridden = [...functions.keys()];

  return plugins.map((plugin) => plugin.all.map(({ target }) => stateOf(target)));
}
