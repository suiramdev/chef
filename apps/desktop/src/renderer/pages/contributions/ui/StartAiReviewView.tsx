import { Button } from "@chef/ui/components/button";
import { Label } from "@chef/ui/components/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@chef/ui/components/select";
import { Textarea } from "@chef/ui/components/textarea";
import { useId, type ReactNode } from "react";

export function ReviewerOptionView({
  id,
  name,
  icon,
}: {
  id: string;
  name: string;
  icon: ReactNode;
}) {
  return (
    <SelectItem value={id}>
      {icon}
      {name}
    </SelectItem>
  );
}

export function StartAiReviewView({
  noun,
  forgeName,
  agentId,
  agentName,
  agentIcon,
  note,
  noteLimit,
  starting,
  error,
  children,
  onAgentChange,
  onNoteChange,
  onStart,
  onCancel,
}: {
  noun: string;
  forgeName: string;
  agentId: string | null;
  agentName?: string;
  agentIcon?: ReactNode;
  note: string;
  noteLimit: number;
  starting: boolean;
  error?: string;
  children?: ReactNode;
  onAgentChange(id: string): void;
  onNoteChange(note: string): void;
  onStart(): void;
  onCancel(): void;
}) {
  const id = useId();

  return (
    <form
      aria-label="Start an AI review"
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        onStart();
      }}
    >
      <div className="flex flex-col gap-1">
        <h2 className="weight-semibold">AI review</h2>
        <p className="text-caption text-pretty text-muted-foreground">
          {`An agent reads this ${noun} in its own copy and lists the problems it finds. Nothing goes to ${forgeName} until you publish it.`}
        </p>
      </div>
      {agentName !== undefined && (
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${id}-agent`}>Agent</Label>
          <Select
            value={agentId}
            disabled={starting}
            onValueChange={(value) => {
              if (value) onAgentChange(value);
            }}
          >
            <SelectTrigger id={`${id}-agent`} className="w-full">
              <SelectValue>
                <span className="flex min-w-0 items-center gap-2">
                  {agentIcon}
                  <span className="truncate">{agentName}</span>
                </span>
              </SelectValue>
            </SelectTrigger>
            <SelectContent>{children}</SelectContent>
          </Select>
        </div>
      )}
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${id}-note`}>Note (optional)</Label>
        <Textarea
          id={`${id}-note`}
          placeholder="What should it look at first?"
          maxLength={noteLimit}
          value={note}
          disabled={starting}
          onChange={(event) => onNoteChange(event.target.value)}
        />
      </div>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" disabled={starting} onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" size="sm" loading={starting}>
          {error ? "Try again" : "Start review"}
        </Button>
      </div>
    </form>
  );
}
