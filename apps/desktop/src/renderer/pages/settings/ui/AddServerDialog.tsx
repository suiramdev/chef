import { Button } from "@chef/ui/components/button";
import { Checkbox } from "@chef/ui/components/checkbox";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@chef/ui/components/dialog";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@chef/ui/components/field";
import { Input } from "@chef/ui/components/input";
import { Spinner } from "@chef/ui/components/spinner";
import { useId, useRef, useState } from "react";

import {
  desktop,
  type ServerInfo,
  type ServerPreview,
  useDesktopState,
  userMessage,
} from "../../../shared/api";
import { CommandError } from "../../../shared/ui/command-error";
import { accessSummary, thisComputer } from "../model/devices";
import {
  connectionLabel,
  isPairLink,
  needsAddress,
  privateHttpHost,
} from "../model/server-address";
import { CommandLine, Summary } from "./device-parts";
import { ServerSetup } from "./ServerSetup";

type FoundServer = Extract<ServerPreview, { type: "found" }>;

type Problem = { readonly field: "code" | "address" | null; readonly message: string };

type Step =
  | { readonly name: "link" }
  | { readonly name: "setup" }
  | { readonly name: "check"; readonly found: FoundServer };

const platformNames: Partial<Record<string, string>> = {
  darwin: "macOS",
  linux: "Linux",
  win32: "Windows",
};

export function AddServerDialog({
  open,
  onOpenChange,
  pairAgain,
  onAdded,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  pairAgain: ServerInfo | null;
  onAdded(server: ServerInfo): void;
}) {
  const busy = useRef(false);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!busy.current) onOpenChange(next);
      }}
    >
      <DialogContent className="max-h-full overflow-y-auto sm:max-w-lg" showCloseButton={false}>
        <AddServer
          pairAgain={pairAgain}
          onBusy={(next) => {
            busy.current = next;
          }}
          onAdded={(server) => {
            onAdded(server);
            onOpenChange(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

function AddServer({
  pairAgain,
  onBusy,
  onAdded,
}: {
  pairAgain: ServerInfo | null;
  onBusy(busy: boolean): void;
  onAdded(server: ServerInfo): void;
}) {
  const id = useId();
  const { view } = useDesktopState();
  const [step, setStep] = useState<Step>({ name: "link" });
  const [code, setCode] = useState("");
  const [address, setAddress] = useState(pairAgain?.address ?? "");
  const [name, setName] = useState("");
  const [netbirdHost, setNetbirdHost] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const linked = isPairLink(code);
  const typed = needsAddress(code);
  const confirmable = linked ? privateHttpHost(code) : typed ? privateHttpHost(address) : null;
  const confirmed = confirmable !== null && confirmable === netbirdHost;
  const here = thisComputer(view.status === "ready" ? view.snapshot.machine.platform : "");

  const target = {
    address: linked ? "" : address,
    code,
    netbirdHost: confirmed ? confirmable : undefined,
  };

  const run = async (work: () => Promise<void>) => {
    setPending(true);
    onBusy(true);
    setProblem(null);

    try {
      await work();
    } catch (cause) {
      setProblem({ field: null, message: userMessage(cause) });
    } finally {
      setPending(false);
      onBusy(false);
    }
  };

  const check = () => {
    if (code.trim() === "") {
      setProblem({ field: "code", message: "Paste the link, or type the code." });

      return;
    }

    if (!linked && address.trim() === "") {
      setProblem({ field: "address", message: "Enter the server's address." });

      return;
    }

    if (confirmable && !confirmed) {
      setProblem({
        field: null,
        message: `Confirm that ${confirmable} is the server's NetBird address, or use https.`,
      });

      return;
    }

    void run(async () => {
      const preview = await desktop.previewServer(target);

      if (preview.type === "refused") {
        setProblem({ field: preview.field, message: preview.message });

        return;
      }

      setName(preview.name);
      setStep({ name: "check", found: preview });
    });
  };

  const add = () => {
    if (name.trim() === "") {
      setProblem({ field: null, message: "Enter a name between 1 and 64 characters." });

      return;
    }

    void run(async () => onAdded(await desktop.addServer({ ...target, name })));
  };

  const show = (next: Step) => {
    setProblem(null);
    setStep(next);
  };

  if (step.name === "setup")
    return (
      <ServerSetup onBack={() => show({ name: "link" })} onDone={() => show({ name: "link" })} />
    );

  if (step.name === "check") {
    const { found } = step;

    return (
      <form
        className="contents"
        onSubmit={(event) => {
          event.preventDefault();
          add();
        }}
      >
        <DialogHeader>
          <DialogTitle>
            {found.known ? `Pair ${found.name} again?` : `Add ${found.machineName}?`}
          </DialogTitle>
          <DialogDescription>
            It answered with these details. Add it only if you recognize them.
          </DialogDescription>
        </DialogHeader>
        <Summary
          rows={[
            {
              label: "Computer",
              value: `${found.machineName}, ${platformNames[found.platform] ?? found.platform}`,
            },
            { label: "Address", value: found.url, mono: true },
            { label: "Connection", value: connectionLabel(found.url) },
            {
              label: `${here === "this Mac" ? "This Mac" : "This computer"} gets`,
              value: accessSummary(found.scopes),
            },
          ]}
        />
        <Field>
          <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
          <Input
            id={`${id}-name`}
            autoFocus
            autoComplete="off"
            maxLength={64}
            value={name}
            disabled={pending}
            onChange={(event) => setName(event.target.value)}
          />
          <FieldDescription>Shown in this app only.</FieldDescription>
        </Field>
        {problem && <CommandError message={problem.message} />}
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() => show({ name: "link" })}
          >
            Back
          </Button>
          <Button type="submit" disabled={pending}>
            {pending && <Spinner data-icon="inline-start" aria-hidden />}
            {found.known ? "Pair again" : "Add server"}
          </Button>
        </DialogFooter>
      </form>
    );
  }

  const addressProblem = typed && problem?.field === "address" ? problem.message : null;
  const codeProblem =
    problem?.field === "code" || (problem?.field === "address" && !typed) ? problem.message : null;

  return (
    <form
      className="contents"
      onSubmit={(event) => {
        event.preventDefault();
        check();
      }}
    >
      <DialogHeader>
        <DialogTitle>{pairAgain ? `Pair ${pairAgain.name} again` : "Add a server"}</DialogTitle>
        <DialogDescription>
          {pairAgain
            ? "It keeps its name and its missions. You need a new link from it."
            : "Pair with a computer that already runs Chef."}
        </DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">Get a link from the server</span>
        <CommandLine label="command" command="chef-daemon pair" />
        <p className="text-xs text-muted-foreground">
          Run this on the server. If it has the Chef app, open Connections in its settings and
          choose Pair a device.
        </p>
      </div>
      <FieldGroup>
        <Field data-invalid={codeProblem ? true : undefined}>
          <FieldLabel htmlFor={`${id}-code`}>Link or code</FieldLabel>
          <Input
            id={`${id}-code`}
            autoFocus
            autoComplete="off"
            spellCheck={false}
            placeholder="chef://pair?…"
            aria-invalid={codeProblem !== null}
            value={code}
            disabled={pending}
            onChange={(event) => {
              setCode(event.target.value);
              setProblem(null);
            }}
          />
          {codeProblem ? (
            <FieldError>{codeProblem}</FieldError>
          ) : (
            !typed && (
              <FieldDescription>
                The link holds the address. If you type a code, Chef asks for the address too.
              </FieldDescription>
            )
          )}
        </Field>
        {typed && (
          <Field data-invalid={addressProblem ? true : undefined}>
            <FieldLabel htmlFor={`${id}-address`}>Address</FieldLabel>
            <Input
              id={`${id}-address`}
              autoComplete="off"
              spellCheck={false}
              placeholder="https://chef.example.com"
              aria-invalid={addressProblem !== null}
              value={address}
              disabled={pending}
              onChange={(event) => {
                setAddress(event.target.value);
                setProblem(null);
              }}
            />
            {addressProblem ? (
              <FieldError>{addressProblem}</FieldError>
            ) : (
              <FieldDescription>
                Use https. Plain http only works on a private network like Tailscale.
              </FieldDescription>
            )}
          </Field>
        )}
        {confirmable && (
          <label htmlFor={`${id}-netbird`} className="flex items-start gap-3">
            <Checkbox
              id={`${id}-netbird`}
              className="mt-0.5"
              checked={confirmed}
              disabled={pending}
              aria-describedby={`${id}-netbird-help`}
              onCheckedChange={(checked) => {
                setNetbirdHost(checked ? confirmable : null);
                setProblem(null);
              }}
            />
            <span className="min-w-0 flex-1">
              <span className="text-sm font-medium">This is the server's NetBird address</span>
              <span
                id={`${id}-netbird-help`}
                className="mt-0.5 block text-xs text-muted-foreground"
              >
                Chef will use http with {confirmable}. Keep NetBird on when you use this server: on
                another network, its token could be read.
              </span>
            </span>
          </label>
        )}
      </FieldGroup>
      {problem?.field === null && <CommandError message={problem.message} />}
      {!pairAgain && (
        <div className="flex flex-wrap items-center gap-x-1 text-sm text-muted-foreground">
          Chef isn't on the server yet?
          <Button
            type="button"
            variant="link"
            size="sm"
            disabled={pending}
            onClick={() => show({ name: "setup" })}
          >
            Set up a new server
          </Button>
        </div>
      )}
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" disabled={pending} />}>
          Cancel
        </DialogClose>
        <Button type="submit" disabled={pending}>
          {pending && <Spinner data-icon="inline-start" aria-hidden />}
          {pending ? "Checking…" : problem?.field === "address" ? "Try again" : "Continue"}
        </Button>
      </DialogFooter>
    </form>
  );
}
