import { mergeMethods } from "@chef/client-runtime/merge-copy";
import type { PullRequestMergeMethod } from "@chef/domain";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@chef/ui/components/alert-dialog";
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
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@chef/ui/components/dialog";
import { Label } from "@chef/ui/components/label";
import { RadioGroup, RadioGroupItem } from "@chef/ui/components/radio-group";
import { LoadingText, Spinner } from "@chef/ui/components/spinner";
import { IconEdit } from "@pixilui/icons/react/edit";
import { IconGitMerge } from "@pixilui/icons/react/git-merge";
import { useId, useState, type ReactNode } from "react";

import { TitleDescriptionForm } from "../../../shared/ui/title-description-form";

export function EditPullRequestFormView({
  request,
  forge,
  initialTitle,
  initialBody,
  initialBase,
  headBranch,
  baseRepository,
  branches,
  loadingBranches = false,
  branchesError,
  onSubmit,
  onCancel,
}: {
  request: string;
  forge: string;
  initialTitle: string;
  initialBody: string;
  initialBase: string;
  headBranch: string;
  baseRepository: string | null;
  branches: ReadonlyArray<string>;
  loadingBranches?: boolean;
  branchesError?: string;
  onSubmit(fields: { title: string; body: string; base: string }): Promise<void>;
  onCancel(): void;
}) {
  const id = useId();
  const [base, setBase] = useState(initialBase);
  const failed = branchesError !== undefined;

  return (
    <TitleDescriptionForm
      label={`Edit ${request}`}
      submitLabel="Save changes"
      busyLabel="Saving…"
      initialTitle={initialTitle}
      initialBody={initialBody}
      onCancel={onCancel}
      fields={(busy) => (
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-base`}>Base branch</Label>
          <Combobox
            items={branches}
            value={base}
            disabled={busy || loadingBranches}
            onValueChange={(value: string | null) => {
              if (value) setBase(value);
            }}
          >
            <ComboboxInput
              id={`${id}-base`}
              placeholder="Search branches"
              aria-describedby={`${id}-base-help`}
              disabled={busy || loadingBranches}
            />
            <ComboboxContent>
              <ComboboxEmpty>No branches match.</ComboboxEmpty>
              <ComboboxList>
                {(branch: string) => (
                  <ComboboxItem key={branch} value={branch}>
                    {branch}
                  </ComboboxItem>
                )}
              </ComboboxList>
            </ComboboxContent>
          </Combobox>
          <p
            id={`${id}-base-help`}
            role={failed ? "alert" : undefined}
            className={`text-xs ${failed ? "text-destructive" : "text-muted-foreground"}`}
          >
            {loadingBranches ? (
              <LoadingText>{`Loading branches from ${forge}…`}</LoadingText>
            ) : failed ? (
              `${branchesError} You can still save the title and description.`
            ) : (
              `Merges ${headBranch} into ${baseRepository ? `${baseRepository}:` : ""}${base}.`
            )}
          </p>
        </div>
      )}
      onSubmit={({ title, body }) => onSubmit({ title, body, base })}
    />
  );
}

export function EditPullRequestDialogView({
  open,
  onOpenChange,
  title,
  description,
  children,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button type="button" variant="outline" size="sm" />}>
        <IconEdit data-icon="inline-start" aria-hidden="true" />
        Edit
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}

export function MergePullRequestDialogView({
  open,
  onOpenChange,
  trigger,
  reference,
  baseBranch,
  warning,
  methods,
  method,
  merging = false,
  error,
  onMethodChange,
  onMerge,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  trigger?: ReactNode;
  reference: string;
  baseBranch: string;
  warning?: string;
  methods: ReadonlyArray<PullRequestMergeMethod>;
  method: PullRequestMergeMethod | undefined;
  merging?: boolean;
  error?: string;
  onMethodChange(method: PullRequestMergeMethod): void;
  onMerge(): void;
}) {
  const id = useId();

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      {trigger}
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{`Merge ${reference} into ${baseBranch}?`}</AlertDialogTitle>
          <AlertDialogDescription>
            {warning
              ? `${warning} Merging can't be undone from Chef.`
              : "Merging can't be undone from Chef."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <p id={`${id}-method-label`} className="text-sm font-medium">
          Merge method
        </p>
        <RadioGroup
          aria-labelledby={`${id}-method-label`}
          value={method}
          disabled={merging}
          onValueChange={(value) => {
            const next = methods.find((item) => item === value);

            if (next) onMethodChange(next);
          }}
        >
          {methods.map((item) => (
            <div key={item} className="flex items-center gap-3 rounded-lg border p-3">
              <RadioGroupItem
                id={`${id}-${item}`}
                value={item}
                aria-labelledby={`${id}-${item}-name`}
                aria-describedby={`${id}-${item}-help`}
              />
              <Label htmlFor={`${id}-${item}`} className="flex-1">
                <span>
                  <span id={`${id}-${item}-name`} className="block">
                    {mergeMethods[item].action}
                  </span>
                  <span
                    id={`${id}-${item}-help`}
                    className="mt-1 block text-xs font-normal text-muted-foreground"
                  >
                    {mergeMethods[item].description(baseBranch)}
                  </span>
                </span>
              </Label>
            </div>
          ))}
        </RadioGroup>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={merging}>Cancel</AlertDialogCancel>
          <Button type="button" disabled={!method || merging} onClick={onMerge}>
            {merging && <Spinner data-icon="inline-start" aria-hidden />}
            {merging ? "Merging…" : method ? mergeMethods[method].action : "Merge"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function MergeTriggerView({
  label,
  blocked,
  describedBy,
}: {
  label: string;
  blocked: boolean;
  describedBy: string;
}) {
  return (
    <AlertDialogTrigger
      render={<Button type="button" size="sm" disabled={blocked} aria-describedby={describedBy} />}
    >
      <IconGitMerge data-icon="inline-start" aria-hidden="true" />
      {label}
    </AlertDialogTrigger>
  );
}

export function MergePullRequestView({
  reasonId,
  reason,
  children,
}: {
  reasonId: string;
  reason: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <p id={reasonId} className="min-w-0 flex-1 text-xs text-muted-foreground">
        {reason}
      </p>
      {children}
    </div>
  );
}
