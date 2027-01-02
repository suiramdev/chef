import { Button } from "@chef/ui/components/button";
import { WithTooltip } from "@chef/ui/components/tooltip";
import { IconCheck } from "@pixilui/icons/react/check";
import { IconCopyCheck } from "@pixilui/icons/react/copy-check";
import { IconLaptop } from "@pixilui/icons/react/laptop";
import { IconSmartphone } from "@pixilui/icons/react/smartphone";
import { IconTablet } from "@pixilui/icons/react/tablet";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { writeClipboard } from "../../../shared/lib/clipboard";
import type { DeviceKind } from "../model/devices";

export type StatusTone = "online" | "offline" | "warning" | "blocked";

const toneClasses: Record<StatusTone, string> = {
  online: "bg-diff-added-foreground",
  offline: "bg-muted-foreground/60",
  warning: "bg-diff-modified-foreground",
  blocked: "bg-destructive",
};

export const rowIcon =
  "grid size-8 shrink-0 place-items-center rounded-control border bg-muted/40 text-muted-foreground [&_svg]:size-4";

export function ConnectionStatus({
  id,
  tone,
  parts,
}: {
  id?: string;
  tone: StatusTone;
  parts: ReadonlyArray<string | null>;
}) {
  return (
    <div
      id={id}
      className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-caption text-muted-foreground"
    >
      <span
        aria-hidden="true"
        className={`inline-block size-1.5 shrink-0 rounded-full ${toneClasses[tone]}`}
      />
      {parts
        .filter((part): part is string => Boolean(part))
        .map((part, index) => (
          <span key={part} className="inline-flex min-w-0 items-center gap-1.5 break-words">
            {index > 0 && <span aria-hidden="true">·</span>}
            {part}
          </span>
        ))}
    </div>
  );
}

function useCopy(value: string) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const copy = () =>
    writeClipboard(value).then(
      () => {
        setCopied(true);
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setCopied(false), 2000);
      },
      () => toast.error("Couldn’t copy to the clipboard"),
    );

  return { copied, copy: () => void copy() };
}

export function CopyButton({ label, value }: { label: string; value: string }) {
  const { copied, copy } = useCopy(value);
  const action = copied ? `${label} copied` : `Copy ${label}`;

  return (
    <WithTooltip label={action}>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={action}
        data-sound="off"
        onClick={copy}
      >
        {copied ? <IconCheck aria-hidden="true" /> : <IconCopyCheck aria-hidden="true" />}
      </Button>
    </WithTooltip>
  );
}

export function CopyLinkButton({ link }: { link: string | null }) {
  const { copied, copy } = useCopy(link ?? "");

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={link === null}
      data-sound="off"
      onClick={copy}
    >
      {copied ? (
        <IconCheck data-icon="inline-start" aria-hidden="true" />
      ) : (
        <IconCopyCheck data-icon="inline-start" aria-hidden="true" />
      )}
      {copied ? "Link copied" : "Copy link"}
    </Button>
  );
}

export function CommandLine({ label, command }: { label: string; command: string }) {
  return (
    <div className="flex min-w-0 items-start gap-2 rounded-control bg-muted py-1.5 pr-1.5 pl-3">
      <pre className="min-w-0 flex-1 py-1 font-mono text-caption wrap-anywhere whitespace-pre-wrap text-foreground">
        {command}
      </pre>
      <CopyButton label={label} value={command} />
    </div>
  );
}

export function Summary({ children }: { children: ReactNode }) {
  return <dl className="divide-y rounded-control border text-body">{children}</dl>;
}

export function SummaryRow({
  label,
  value,
  mono,
  copy,
  testId,
}: {
  label: string;
  value: string;
  mono?: boolean;
  copy?: boolean;
  testId?: string;
}) {
  return (
    <div className="flex min-h-10 items-center gap-4 py-1 pr-1.5 pl-3">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd
        className={`flex min-w-0 flex-1 items-center justify-end gap-1 text-right ${copy ? "" : "pr-1.5"}`}
      >
        <span
          data-testid={testId}
          className={`min-w-0 break-words ${mono ? "font-mono text-caption break-all" : ""}`}
        >
          {value}
        </span>
        {copy && <CopyButton label={label.toLowerCase()} value={value} />}
      </dd>
    </div>
  );
}

export function Mono({ children }: { children: ReactNode }) {
  return <span className="font-mono text-caption text-foreground">{children}</span>;
}

export function DeviceIcon({ kind }: { kind: DeviceKind }) {
  if (kind === "tablet") return <IconTablet />;

  return kind === "phone" ? <IconSmartphone /> : <IconLaptop />;
}
