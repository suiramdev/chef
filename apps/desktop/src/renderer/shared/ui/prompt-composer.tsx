import type { Repository } from "@chef/domain";
import {
  Composer,
  ComposerFooter,
  ComposerFooterEnd,
  ComposerFooterStart,
  ComposerInput,
  ComposerSubmit,
  type ComposerSubmitProps,
} from "@chef/ui/components/composer";
import { Tooltip, TooltipContent, TooltipTrigger } from "@chef/ui/components/tooltip";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

export function PromptSubmit(props: ComposerSubmitProps) {
  return (
    <Tooltip>
      <TooltipTrigger render={<ComposerSubmit {...props} />} />
      <TooltipContent>{props.label}</TooltipContent>
    </Tooltip>
  );
}

export function repositoryMention(repository: Repository, repositories: ReadonlyArray<Repository>) {
  const duplicate = repositories.some(
    (item) => item.id !== repository.id && item.name === repository.name,
  );

  return `@${repository.name}${duplicate ? `:${repository.id}` : ""}`;
}

export function containsRepositoryMention(value: string, mention: string) {
  const token = mention.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  return new RegExp(`(?:^|\\s)${token}(?=$|[\\s,;!?]|[.:](?:\\s|$))`, "u").test(value);
}

export function mentionedRepositoryIds(value: string, repositories: ReadonlyArray<Repository>) {
  return repositories
    .filter((repository) =>
      containsRepositoryMention(value, repositoryMention(repository, repositories)),
    )
    .map((repository) => repository.id);
}

export function PromptComposer({
  value,
  onValueChange,
  repositories,
  onSubmit,
  formLabel,
  label,
  placeholder,
  rows,
  disabled = false,
  blocked = false,
  error,
  autoFocus = false,
  inputRef,
  controls,
  submit,
}: {
  value: string;
  onValueChange(value: string): void;
  repositories: ReadonlyArray<Repository>;
  onSubmit(): void;
  formLabel: string;
  label: string;
  placeholder: string;
  rows: number;
  disabled?: boolean;
  blocked?: boolean;
  error?: string;
  autoFocus?: boolean;
  inputRef?: (element: HTMLTextAreaElement | null) => void;
  controls?: ReactNode;
  submit: ReactNode;
}) {
  const id = useId();
  const input = useRef<HTMLTextAreaElement>(null);
  const [mention, setMention] = useState<{ start: number; end: number; query: string }>();
  const [cursor, setCursor] = useState(0);
  const matches = mention
    ? repositories.filter((repository) =>
        repository.name.toLocaleLowerCase().includes(mention.query.toLocaleLowerCase()),
      )
    : [];

  const listed = mention !== undefined && matches.length > 0;
  const active = Math.min(cursor, Math.max(0, matches.length - 1));

  useEffect(() => {
    if (autoFocus) input.current?.focus({ preventScroll: true });
  }, [autoFocus]);

  useEffect(() => {
    if (listed)
      document.getElementById(`${id}-repository-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [id, active, listed]);

  function inspectMention(text: string, caret: number) {
    const match = /(?:^|\s)@([^@\n]*)$/.exec(text.slice(0, caret));
    setMention(
      match ? { start: caret - match[1]!.length - 1, end: caret, query: match[1]! } : undefined,
    );

    setCursor(0);
  }

  function choose(repository: Repository) {
    if (!mention) return;
    const token = `${repositoryMention(repository, repositories)} `;
    onValueChange(value.slice(0, mention.start) + token + value.slice(mention.end));
    const caret = mention.start + token.length;
    setMention(undefined);
    queueMicrotask(() => {
      input.current?.focus();
      input.current?.setSelectionRange(caret, caret);
    });
  }

  return (
    <form
      aria-label={formLabel}
      className="w-full"
      onSubmit={(event) => {
        event.preventDefault();

        if (!disabled && !blocked) onSubmit();
      }}
    >
      <Composer>
        <label htmlFor={`${id}-prompt`} className="sr-only">
          {label}
        </label>
        <ComposerInput
          id={`${id}-prompt`}
          name="prompt"
          ref={(element) => {
            input.current = element;
            inputRef?.(element);
          }}
          autoComplete="off"
          rows={rows}
          value={value}
          disabled={disabled}
          placeholder={placeholder}
          aria-invalid={!!error}
          aria-describedby={error ? `${id}-error` : `${id}-help`}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={listed}
          aria-controls={listed ? `${id}-repositories` : undefined}
          aria-activedescendant={listed ? `${id}-repository-${active}` : undefined}
          onChange={(event) => {
            onValueChange(event.target.value);
            inspectMention(event.target.value, event.target.selectionStart);
          }}
          onFocus={(event) => {
            if (event.currentTarget.selectionStart === event.currentTarget.selectionEnd)
              inspectMention(event.currentTarget.value, event.currentTarget.selectionStart);
          }}
          onClick={(event) => {
            if (event.currentTarget.selectionStart === event.currentTarget.selectionEnd)
              inspectMention(event.currentTarget.value, event.currentTarget.selectionStart);
          }}
          onSelect={(event) => {
            const { value: text, selectionStart, selectionEnd } = event.currentTarget;

            if (selectionStart !== selectionEnd) setMention(undefined);
            else if (mention?.end !== selectionStart) inspectMention(text, selectionStart);
          }}
          onBlur={() => setMention(undefined)}
          onKeyDown={(event) => {
            if (
              event.nativeEvent.isComposing ||
              event.nativeEvent.keyCode === 229 ||
              event.defaultPrevented
            )
              return;

            if (listed && !event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey) {
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                setCursor(
                  (active + (event.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length,
                );

                return;
              }

              if (event.key === "Enter" || event.key === "Tab") {
                event.preventDefault();
                choose(matches[active]!);

                return;
              }
            }

            if (mention && event.key === "Escape") {
              event.preventDefault();
              setMention(undefined);

              return;
            }

            if (
              event.key === "Enter" &&
              !event.shiftKey &&
              !event.altKey &&
              !event.ctrlKey &&
              !event.metaKey
            ) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
        />
        {listed && (
          <div
            id={`${id}-repositories`}
            role="listbox"
            aria-label="Repositories"
            className="mx-2.5 mb-1 max-h-48 overflow-y-auto rounded-xl border border-border bg-popover p-1 text-popover-foreground"
          >
            {matches.map((repository, index) => (
              <button
                key={repository.id}
                id={`${id}-repository-${index}`}
                type="button"
                role="option"
                aria-selected={index === active}
                tabIndex={-1}
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => choose(repository)}
                className={`block w-full rounded-lg px-3 py-2 text-start text-sm break-words focus-visible:outline-2 focus-visible:outline-ring ${index === active ? "bg-accent text-accent-foreground" : "hover:bg-accent"}`}
              >
                <span className="block">{repositoryMention(repository, repositories)}</span>
                <span className="block text-xs break-all text-muted-foreground">
                  {repository.repositoryPath}
                </span>
              </button>
            ))}
          </div>
        )}
        <ComposerFooter>
          <ComposerFooterStart>{controls}</ComposerFooterStart>
          <ComposerFooterEnd>{submit}</ComposerFooterEnd>
        </ComposerFooter>
      </Composer>
      <p id={`${id}-help`} className="sr-only">
        {repositories.length > 0
          ? "Type @ to choose repository context. Enter to send, Shift+Enter for a new line."
          : "Enter to send, Shift+Enter for a new line. You can add repositories to this Project in Settings."}
      </p>
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-2 px-1 text-sm text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}
