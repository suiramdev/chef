import { plural } from "@chef/client-runtime/plural";
import type { AgentAccountProvider, ModelProviderLoginMethod, ProviderAccount } from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@chef/ui/components/combobox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@chef/ui/components/dialog";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@chef/ui/components/field";
import { Input } from "@chef/ui/components/input";
import { Label } from "@chef/ui/components/label";
import { RadioGroup, RadioGroupItem } from "@chef/ui/components/radio-group";
import { Spinner } from "@chef/ui/components/spinner";
import { useEffect, useId, useState } from "react";

import { useEnvironmentStore } from "../../../shared/model";
import { ProviderMark } from "../../../shared/ui/provider-logo";
import { ProviderLoginPanel } from "./ProviderLogin";

export type AccountDialogTarget =
  | { kind: "add"; providerId: string | undefined }
  | { kind: "sign-in"; provider: AgentAccountProvider; account: ProviderAccount };

export function AddAccountDialog({
  agentAccountId,
  providers,
  target,
  onClose,
}: {
  agentAccountId: string;
  providers: ReadonlyArray<AgentAccountProvider>;
  target: AccountDialogTarget;
  onClose(): void;
}) {
  const id = useId();
  const loginLoad = useEnvironmentStore((state) => state.accountLogins[agentAccountId]);
  const startProviderLogin = useEnvironmentStore((state) => state.startProviderLogin);
  const cancelLogin = useEnvironmentStore((state) => state.cancelLogin);
  const connectable = providers.filter((item) => item.oauth || item.apiKey);
  const [provider, setProvider] = useState<AgentAccountProvider | null>(() =>
    target.kind === "sign-in"
      ? target.provider
      : (connectable.find((item) => item.id === target.providerId) ?? null),
  );

  const [name, setName] = useState("");
  const [chosenMethod, setMethod] = useState<ModelProviderLoginMethod>("oauth");
  const [started, setStarted] = useState(target.kind === "sign-in");
  const method: ModelProviderLoginMethod =
    target.kind === "sign-in"
      ? target.account.method
      : !provider?.oauth
        ? "api_key"
        : !provider.apiKey
          ? "oauth"
          : chosenMethod;

  const existing = provider?.accounts?.length ?? 0;
  const fallbackName = `Account ${existing + 1}`;
  const login = loginLoad?.login;
  const pending = loginLoad?.pending ?? null;
  const flow = login?.status === "waiting" ? login.provider : null;
  const active = started && flow?.providerId === provider?.id ? flow : null;
  const settled = started && pending === null && login?.provider?.providerId === provider?.id;
  const completed = settled && login?.status === "completed";
  const failure = !started
    ? undefined
    : pending === null && loginLoad?.error
      ? loginLoad.error
      : settled && login?.status === "failed"
        ? (login.message ?? "Sign-in didn't complete. Try again.")
        : undefined;

  useEffect(() => {
    if (completed) onClose();
  }, [completed, onClose]);

  const start = () => {
    if (!provider) return;
    setStarted(true);
    startProviderLogin(
      agentAccountId,
      provider.id,
      method,
      target.kind === "sign-in"
        ? { type: "existing", id: target.account.id }
        : { type: "new", name: name.trim() || fallbackName },
    );
  };

  const close = () => {
    if (flow || pending === "start") cancelLogin(agentAccountId);
    onClose();
  };

  const showForm = target.kind === "add" && !active;

  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent className="sm:max-w-lg">
        <form
          className="contents"
          onSubmit={(event) => {
            event.preventDefault();
            start();
          }}
        >
          <DialogHeader>
            <DialogTitle>
              {target.kind === "sign-in"
                ? target.account.method === "api_key"
                  ? `New key for ${target.account.name}`
                  : `Sign in to ${target.account.name}`
                : active && provider
                  ? `Connect to ${provider.name}`
                  : "Add an account"}
            </DialogTitle>
            <DialogDescription>
              {target.kind === "sign-in"
                ? `${target.provider.name}. Its name and place in the order stay the same.`
                : "Add as many as you like, even from the same provider."}
            </DialogDescription>
          </DialogHeader>
          {showForm && (
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor={`${id}-provider`}>Provider</FieldLabel>
                <Combobox
                  items={connectable}
                  value={provider}
                  onValueChange={setProvider}
                  itemToStringLabel={(item: AgentAccountProvider) => item.name}
                  isItemEqualToValue={(left: AgentAccountProvider, right: AgentAccountProvider) =>
                    left.id === right.id
                  }
                >
                  <ComboboxInput
                    id={`${id}-provider`}
                    placeholder="Search providers"
                    autoComplete="off"
                  />
                  <ComboboxContent>
                    <ComboboxEmpty>No providers found.</ComboboxEmpty>
                    <ComboboxList>
                      {(item: AgentAccountProvider) => (
                        <ComboboxItem key={item.id} value={item}>
                          <ProviderMark providerId={item.id} name={item.name} />
                          {item.name}
                        </ComboboxItem>
                      )}
                    </ComboboxList>
                  </ComboboxContent>
                </Combobox>
                {provider && existing > 0 && (
                  <FieldDescription>
                    You already have {plural(existing, `${provider.name} account`)}. This one goes
                    last in the order.
                  </FieldDescription>
                )}
              </Field>
              <Field>
                <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
                <Input
                  id={`${id}-name`}
                  autoComplete="off"
                  maxLength={64}
                  placeholder={fallbackName}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                />
                <FieldDescription>It tells this account apart from the others.</FieldDescription>
              </Field>
              {provider?.oauth && provider.apiKey && (
                <Field>
                  <FieldLabel id={`${id}-method`}>How to connect</FieldLabel>
                  <RadioGroup
                    aria-labelledby={`${id}-method`}
                    value={method}
                    onValueChange={(next) => setMethod(next === "api_key" ? "api_key" : "oauth")}
                  >
                    {(
                      [
                        {
                          value: "oauth",
                          label: provider.oauthLabel ?? "Sign in",
                          help: "Uses the account you already have with them.",
                        },
                        {
                          value: "api_key",
                          label: "Use an API key",
                          help: `Billed per use by ${provider.name}.`,
                        },
                      ] as const
                    ).map((option) => (
                      <div
                        key={option.value}
                        className="flex items-start gap-3 rounded-lg border p-3"
                      >
                        <RadioGroupItem
                          id={`${id}-${option.value}`}
                          value={option.value}
                          aria-describedby={`${id}-${option.value}-help`}
                        />
                        <Label htmlFor={`${id}-${option.value}`} className="flex-1">
                          <span>
                            {option.label}
                            <span
                              id={`${id}-${option.value}-help`}
                              className="mt-1 block text-xs font-normal text-muted-foreground"
                            >
                              {option.help}
                            </span>
                          </span>
                        </Label>
                      </div>
                    ))}
                  </RadioGroup>
                </Field>
              )}
            </FieldGroup>
          )}
          {failure && (
            <p role="alert" className="text-sm text-destructive">
              {failure}
            </p>
          )}
          {!active && (
            <DialogFooter>
              <Button type="button" variant="outline" onClick={close}>
                Cancel
              </Button>
              <Button type="submit" disabled={!provider || pending === "start"}>
                {pending === "start" && <Spinner data-icon="inline-start" aria-hidden />}
                {failure ? "Try again" : "Continue"}
              </Button>
            </DialogFooter>
          )}
        </form>
        {active && login && (
          <div className="space-y-3">
            {existing > 0 && method === "oauth" && target.kind === "add" && (
              <p className="text-sm text-muted-foreground">
                Your browser may still be signed in to another {provider?.name} account. Switch
                accounts there before you approve.
              </p>
            )}
            <ProviderLoginPanel
              agentAccountId={agentAccountId}
              login={login}
              flow={active}
              pending={pending}
              error={loginLoad?.error}
              onRetry={start}
            />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
