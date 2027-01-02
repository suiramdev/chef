import { Button } from "@chef/ui/components/button";
import { Checkbox } from "@chef/ui/components/checkbox";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@chef/ui/components/collapsible";
import { Input } from "@chef/ui/components/input";
import { Kbd, useKeyboardShortcut } from "@chef/ui/components/kbd";
import { RadioGroup, RadioGroupItem } from "@chef/ui/components/radio-group";
import { ScrollArea } from "@chef/ui/components/scroll-area";
import { Elevated } from "@chef/ui/fluid/elevated";
import { IconAgent } from "@pixilui/icons/react/agent";
import { IconEdit } from "@pixilui/icons/react/edit";
import { IconFile } from "@pixilui/icons/react/file";
import { IconForward } from "@pixilui/icons/react/forward";
import { IconGuardrail } from "@pixilui/icons/react/guardrail";
import { IconQuestion } from "@pixilui/icons/react/question";
import { IconSearch } from "@pixilui/icons/react/search";
import { IconTerminal } from "@pixilui/icons/react/terminal";
import { IconWarning } from "@pixilui/icons/react/warning";
import { useRef, type ComponentType, type KeyboardEvent, type ReactNode, type Ref } from "react";

export type ApprovalKind = "command" | "edit" | "read" | "search" | "question" | "mission" | "tool";

type Icon = ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" }>;

const icons: Record<ApprovalKind, Icon> = {
  command: IconTerminal,
  edit: IconEdit,
  read: IconFile,
  search: IconSearch,
  question: IconQuestion,
  mission: IconAgent,
  tool: IconGuardrail,
};

function LabelText({ text }: { text: string }) {
  return text.split("`").map((part, index) =>
    index % 2 ? (
      <code key={index} className="font-mono text-foreground">
        {part}
      </code>
    ) : (
      part
    ),
  );
}

export function QuestionOptionView({
  id,
  label,
  description,
  multiple,
  checked,
  disabled,
  controlRef,
  shortcut,
  onCheckedChange,
}: {
  id: string;
  label: string;
  description?: string;
  multiple: boolean;
  checked: boolean;
  disabled: boolean;
  controlRef?: Ref<HTMLElement>;
  shortcut?: string;
  onCheckedChange(checked: boolean): void;
}) {
  const control = { ref: controlRef, "aria-labelledby": id, className: "mt-0.5" };
  const row = useRef<HTMLLabelElement>(null);

  useKeyboardShortcut(shortcut ?? null, () => row.current?.click(), { enabled: !disabled });

  return (
    <label
      ref={row}
      className={`flex items-start gap-2 text-body ${shortcut ? `rounded-control border p-3 ${checked ? "border-foreground" : "border-border hover:bg-hover"}` : ""}`}
    >
      {multiple ? (
        <Checkbox
          {...control}
          disabled={disabled}
          checked={checked}
          onCheckedChange={onCheckedChange}
        />
      ) : (
        <RadioGroupItem {...control} value={label} />
      )}
      <span id={id} className="min-w-0 flex-1">
        {label}
        {description && (
          <span className="block text-caption text-muted-foreground">{description}</span>
        )}
      </span>
      {shortcut && <Kbd aria-hidden="true">{shortcut}</Kbd>}
    </label>
  );
}

export function QuestionChoiceView({
  question,
  value,
  disabled,
  onValueChange,
  children,
}: {
  question: string;
  value: string | null;
  disabled: boolean;
  onValueChange(value: string): void;
  children: ReactNode;
}) {
  return (
    <RadioGroup
      aria-label={question}
      disabled={disabled}
      value={value}
      onValueChange={(answer: string | null) => {
        if (answer !== null) onValueChange(answer);
      }}
    >
      {children}
    </RadioGroup>
  );
}

export function ApprovalQuestionView({
  question,
  titled = false,
  errorId,
  busy,
  otherAnswer,
  otherRef,
  onOtherAnswerChange,
  children,
}: {
  question: string;
  titled?: boolean;
  errorId?: string;
  busy: boolean;
  otherAnswer: string;
  otherRef?: Ref<HTMLInputElement>;
  onOtherAnswerChange(answer: string): void;
  children?: ReactNode;
}) {
  return (
    <fieldset disabled={busy} className="flex flex-col gap-2" aria-describedby={errorId}>
      <legend className={titled ? "sr-only" : "mb-2 text-body weight-semibold"}>{question}</legend>
      {children}
      <label className="flex flex-col gap-1 text-body">
        <span className="text-caption text-muted-foreground">Other answer</span>
        <Input
          type="text"
          value={otherAnswer}
          ref={otherRef}
          onChange={(event) => onOtherAnswerChange(event.target.value)}
        />
      </label>
    </fieldset>
  );
}

export function ApprovalRequestView({
  approvalId,
  kind,
  title,
  delegatedTools,
  description,
  reason,
  task,
  target,
  input,
  alwaysLabel,
  answering = false,
  bare = false,
  pending,
  error,
  onAllow,
  onAlwaysAllow,
  onDeny,
  children,
}: {
  approvalId: string;
  kind: ApprovalKind;
  title: string;
  delegatedTools?: string;
  description?: string;
  reason?: string | null;
  task?: string;
  target?: string;
  input: string;
  alwaysLabel?: string;
  answering?: boolean;
  bare?: boolean;
  pending?: "deny" | "once" | "always";
  error?: string;
  onAllow(): void;
  onAlwaysAllow?(): void;
  onDeny(): void;
  children?: ReactNode;
}) {
  const ToolIcon = icons[kind];
  const errorId = `approval-${approvalId}-error`;
  const rememberId = `approval-${approvalId}-remember`;
  const busy = pending !== undefined;

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.target !== event.currentTarget || event.nativeEvent.isComposing) return;
    if (event.key === "Enter" && !event.shiftKey && !event.metaKey && !event.ctrlKey) {
      event.preventDefault();
      onAllow();
    } else if (event.key === "Escape") {
      event.preventDefault();
      onDeny();
    }
  }

  const caption = delegatedTools ?? description;

  const request = {
    id: `approval-${approvalId}`,
    tabIndex: -1,
    "aria-label": "Agent approval",
    "aria-busy": busy,
    onKeyDown,
  };

  const content = (
    <>
      {bare ? (
        caption !== undefined && (
          <p className="text-body break-words text-muted-foreground">{caption}</p>
        )
      ) : (
        <header className="flex items-start gap-2.5">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-control bg-muted text-muted-foreground">
            <ToolIcon aria-hidden="true" className="size-4" />
          </span>
          <div className="min-w-0 flex-1 pt-px">
            <h2 className="text-subtitle leading-5 weight-semibold">{title}</h2>
            {delegatedTools === undefined ? (
              description !== undefined && (
                <p className="text-caption leading-5 break-words text-muted-foreground">
                  {description}
                </p>
              )
            ) : (
              <p className="text-caption leading-5 text-muted-foreground">{delegatedTools}</p>
            )}
          </div>
        </header>
      )}
      {reason && (
        <p className="flex items-start gap-1.5 text-caption leading-5 text-destructive">
          <IconWarning aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          <span>
            <span className="sr-only">Why Chef asks: </span>
            {reason}
          </span>
        </p>
      )}
      {task !== undefined ? (
        <p className="rounded-sm bg-muted px-2.5 py-2 text-body leading-6 whitespace-pre-wrap break-words">
          {task}
        </p>
      ) : (
        target && (
          <div className="overflow-hidden rounded-sm bg-muted">
            <ScrollArea className="flex max-h-40 flex-col">
              <pre className="px-2.5 py-2 font-mono text-caption leading-5 whitespace-pre-wrap break-all">
                {target}
              </pre>
            </ScrollArea>
          </div>
        )
      )}
      {children}
      <Collapsible>
        <CollapsibleTrigger
          render={<Button type="button" variant="ghost" size="xs" className="-ml-1.5" />}
        >
          <IconForward aria-hidden="true" data-icon="inline-start" />
          Request details
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="mt-1.5 overflow-hidden rounded-sm bg-muted">
            <ScrollArea className="flex max-h-64 flex-col">
              <pre className="px-2.5 py-2 font-mono text-caption leading-5 whitespace-pre-wrap break-words">
                {input}
              </pre>
            </ScrollArea>
          </div>
        </CollapsibleContent>
      </Collapsible>
      {error && (
        <p id={errorId} role="alert" className="text-body text-destructive">
          {error}
        </p>
      )}
      <footer className="flex flex-wrap items-center gap-2">
        {alwaysLabel !== undefined && (
          <p
            id={rememberId}
            className="min-w-0 flex-1 text-caption leading-5 text-muted-foreground"
          >
            Always allow remembers <LabelText text={alwaysLabel} />
          </p>
        )}
        <div className="ml-auto flex flex-wrap justify-end gap-2">
          <Button
            type="button"
            variant="ghost"
            loading={pending === "deny"}
            disabled={busy}
            onClick={onDeny}
          >
            Deny
          </Button>
          {alwaysLabel !== undefined && (
            <Button
              type="button"
              variant="outline"
              loading={pending === "always"}
              disabled={busy}
              aria-describedby={rememberId}
              onClick={onAlwaysAllow}
            >
              Always allow
            </Button>
          )}
          <Button type="button" loading={pending === "once"} disabled={busy} onClick={onAllow}>
            {answering ? "Send answers" : "Allow once"}
          </Button>
        </div>
      </footer>
    </>
  );

  return bare ? (
    <section {...request} className="flex flex-col gap-4 outline-none">
      {content}
    </section>
  ) : (
    <Elevated
      offset={2}
      render={<section {...request} />}
      className="flex flex-col gap-3 rounded-container p-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      {content}
    </Elevated>
  );
}
