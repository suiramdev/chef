import { useRef, useState } from "react";

import {
  desktop,
  type ServerInfo,
  type ServerPreview,
  useDesktopState,
  userMessage,
} from "../../../shared/api";
import { accessSummary, thisComputer } from "../model/devices";
import {
  connectionLabel,
  isPairLink,
  needsAddress,
  privateHttpHost,
} from "../model/server-address";
import { AddServerDialogView, ServerCheckForm, ServerLinkForm } from "./AddServerDialogView";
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
    <AddServerDialogView
      open={open}
      onOpenChange={(next) => {
        if (!busy.current) onOpenChange(next);
      }}
    >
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
    </AddServerDialogView>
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
      <ServerCheckForm
        known={found.known}
        knownName={found.name}
        machineName={found.machineName}
        computer={`${found.machineName}, ${platformNames[found.platform] ?? found.platform}`}
        url={found.url}
        connection={connectionLabel(found.url)}
        here={here}
        access={accessSummary(found.scopes)}
        name={name}
        pending={pending}
        problem={problem?.message ?? null}
        onNameChange={setName}
        onBack={() => show({ name: "link" })}
        onSubmit={add}
      />
    );
  }

  const addressProblem = typed && problem?.field === "address" ? problem.message : null;
  const codeProblem =
    problem?.field === "code" || (problem?.field === "address" && !typed) ? problem.message : null;

  return (
    <ServerLinkForm
      pairAgain={pairAgain?.name ?? null}
      code={code}
      address={address}
      typed={typed}
      confirmable={confirmable}
      confirmed={confirmed}
      pending={pending}
      retrying={problem?.field === "address"}
      codeProblem={codeProblem}
      addressProblem={addressProblem}
      problem={problem?.field === null ? problem.message : null}
      onCodeChange={(next) => {
        setCode(next);
        setProblem(null);
      }}
      onAddressChange={(next) => {
        setAddress(next);
        setProblem(null);
      }}
      onConfirmedChange={(checked) => {
        setNetbirdHost(checked ? confirmable : null);
        setProblem(null);
      }}
      onSetup={() => show({ name: "setup" })}
      onSubmit={check}
    />
  );
}
