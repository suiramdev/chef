import { Option, Schema } from "effect";
import { create } from "zustand";

export const setupSteps = ["provider", "project", "agent", "permissions", "mission"] as const;

const SetupStep = Schema.Literals(setupSteps);

export type SetupStep = typeof SetupStep.Type;

const StoredSetup = Schema.Struct({
  phase: Schema.Literals(["running", "left", "closed"]),
  step: Schema.Literals(["welcome", ...setupSteps]),
  passed: Schema.Array(SetupStep),
});

type StoredSetup = typeof StoredSetup.Type;

type SetupState = Omit<StoredSetup, "phase"> & {
  readonly phase: StoredSetup["phase"] | "unknown";
  meet(firstLaunch: boolean): void;
  open(step: StoredSetup["step"]): void;
  pass(step: SetupStep, missionStarted: boolean): void;
  leave(): void;
  close(): void;
};

const storageKey = "chef.setup";

function read(): StoredSetup | undefined {
  const stored = localStorage.getItem(storageKey);

  return stored === null
    ? undefined
    : Option.getOrUndefined(Schema.decodeUnknownOption(Schema.fromJsonString(StoredSetup))(stored));
}

export function nextSetupStep(step: SetupStep, passed: ReadonlyArray<SetupStep>): SetupStep {
  return (
    setupSteps.slice(setupSteps.indexOf(step) + 1).find((later) => !passed.includes(later)) ??
    "mission"
  );
}

export const useSetupStore = create<SetupState>()((set, get) => {
  const change = (next: Partial<StoredSetup>) => {
    const { phase, step, passed } = get();

    const stored: StoredSetup = {
      phase: phase === "unknown" ? "running" : phase,
      step,
      passed,
      ...next,
    };

    localStorage.setItem(storageKey, JSON.stringify(stored));
    set(stored);
  };

  return {
    phase: "unknown",
    step: "welcome",
    passed: [],
    ...read(),

    meet: (firstLaunch) => {
      if (get().phase === "unknown") change({ phase: firstLaunch ? "running" : "closed" });
    },
    open: (step) => change({ phase: "running", step }),
    pass: (step, missionStarted) => {
      const passed = [...get().passed.filter((other) => other !== step), step];
      const next = nextSetupStep(step, passed);

      change(
        next === "mission" && missionStarted ? { passed, phase: "left" } : { passed, step: next },
      );
    },
    leave: () => change({ phase: "left" }),
    close: () => change({ phase: "closed" }),
  };
});
