import { findPatchLine, type PatchLine } from "@chef/client-runtime/patch-lines";
import { Button } from "@chef/ui/components/button";
import { Input } from "@chef/ui/components/input";
import { Label } from "@chef/ui/components/label";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@chef/ui/components/popover";
import { RadioGroup, RadioGroupItem } from "@chef/ui/components/radio-group";
import { IconCommentAdd } from "@pixilui/icons/react/comment-add";
import { useId, useState } from "react";

type Side = "old" | "new";

export function LinePicker({
  path,
  lines,
  onPick,
}: {
  path: string;
  lines: ReadonlyArray<PatchLine>;
  onPick(line: number, side: Side): void;
}) {
  const id = useId();
  const sides: ReadonlyArray<{ value: Side; label: string }> = [
    ...(lines.some((line) => line.kind !== "removed")
      ? [{ value: "new" as const, label: "After the change" }]
      : []),
    ...(lines.some((line) => line.kind !== "added")
      ? [{ value: "old" as const, label: "Before the change" }]
      : []),
  ];

  const [open, setOpen] = useState(false);
  const [number, setNumber] = useState("");
  const [chosen, setChosen] = useState<Side>();
  const [missing, setMissing] = useState(false);
  const side = chosen ?? sides[0]?.value ?? "new";

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setMissing(false);
      }}
    >
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Comment on a line of ${path}`}
            title="Comment on a line"
          />
        }
      >
        <IconCommentAdd aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64">
        <PopoverTitle>Comment on a line</PopoverTitle>
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            const line = Number(number);

            if (!findPatchLine(lines, side, line)) return setMissing(true);
            setOpen(false);
            setNumber("");
            onPick(line, side);
          }}
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-line`}>Line</Label>
            <Input
              id={`${id}-line`}
              inputMode="numeric"
              value={number}
              aria-invalid={missing}
              aria-describedby={missing ? `${id}-missing` : undefined}
              onChange={(event) => {
                setNumber(event.target.value);
                setMissing(false);
              }}
            />
            {missing && (
              <p id={`${id}-missing`} role="alert" className="text-xs text-destructive">
                That line isn’t part of this change.
              </p>
            )}
          </div>
          {sides.length > 1 && (
            <RadioGroup
              aria-label="Version of the file"
              value={side}
              onValueChange={(value) => setChosen(value === "old" ? "old" : "new")}
            >
              {sides.map((item) => (
                <div key={item.value} className="flex items-center gap-2">
                  <RadioGroupItem id={`${id}-${item.value}`} value={item.value} />
                  <Label htmlFor={`${id}-${item.value}`}>{item.label}</Label>
                </div>
              ))}
            </RadioGroup>
          )}
          <Button type="submit" size="sm" disabled={!number.trim()}>
            Comment
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}
