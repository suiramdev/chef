import type { CredentialAudience, CredentialRequest } from "@chef/domain";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";

import { desktop, userMessage } from "../../../shared/api";
import {
  CredentialFieldView,
  CredentialFormView,
  CredentialReasonView,
} from "./CredentialFormView";

export function CredentialForm({
  missionId,
  threadId,
  approvalId,
  request,
  bare,
}: {
  missionId: string | null;
  threadId: string;
  approvalId: string;
  request: CredentialRequest;
  bare?: boolean;
}) {
  const id = useId();
  const [values, setValues] = useState<Readonly<Record<string, string>>>({});
  const [shown, setShown] = useState<ReadonlySet<string>>(new Set());
  const [audience, setAudience] = useState<CredentialAudience>("agent");
  const [pending, setPending] = useState<"allow" | "deny">();
  const [error, setError] = useState<{ field?: string; message: string }>();
  const inputs = useRef(new Map<string, HTMLInputElement>());
  const mounted = useRef(true);
  const busy = pending !== undefined;

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  async function respond(decision: "allow" | "deny") {
    if (busy) return;

    const missing = request.fields.find(({ name }) => !values[name]?.trim());

    if (decision === "allow" && missing) {
      setError({
        field: missing.name,
        message: `Enter the ${missing.label}, or deny this request.`,
      });

      inputs.current.get(missing.name)?.focus();

      return;
    }

    setPending(decision);
    setError(undefined);

    try {
      await desktop.respondApproval({
        type: "respond-approval",
        missionId,
        threadId,
        approvalId,
        decision,
        credentials: decision === "allow" ? { values, audience } : undefined,
      });

      if (mounted.current) setValues({});
    } catch (failure) {
      if (!mounted.current) return;
      setPending(undefined);
      setError({ message: userMessage(failure) });
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void respond("allow");
  }

  const single = request.fields.length === 1;
  const reason = <CredentialReasonView>{request.reason}</CredentialReasonView>;

  return (
    <CredentialFormView
      id={id}
      approvalId={approvalId}
      label={single ? "The agent needs a credential" : "The agent needs credentials"}
      reason={single ? undefined : reason}
      bare={bare}
      audience={audience}
      pending={pending}
      error={error?.message}
      onAudienceChange={setAudience}
      onDeny={() => void respond("deny")}
      onSubmit={submit}
    >
      {request.fields.map(({ name, label, saved }) => (
        <CredentialFieldView
          key={name}
          id={`${id}-${name}`}
          errorId={`${id}-error`}
          label={label}
          saved={saved}
          reason={single ? reason : undefined}
          value={values[name] ?? ""}
          visible={shown.has(name)}
          failed={error !== undefined && (error.field ?? name) === name}
          busy={busy}
          inputRef={(element) => {
            if (element) inputs.current.set(name, element);
            else inputs.current.delete(name);
          }}
          onValueChange={(value) => {
            setValues((current) => ({ ...current, [name]: value }));
            setError(undefined);
          }}
          onToggleVisible={() =>
            setShown((current) => {
              const next = new Set(current);

              if (!next.delete(name)) next.add(name);

              return next;
            })
          }
        />
      ))}
    </CredentialFormView>
  );
}
