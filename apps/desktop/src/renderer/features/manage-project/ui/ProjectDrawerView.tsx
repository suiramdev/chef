import { Button } from "@chef/ui/components/button";
import { Input } from "@chef/ui/components/input";
import { ScrollArea } from "@chef/ui/components/scroll-area";
import {
  type createSheetHandle,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@chef/ui/components/sheet";
import { WithTooltip } from "@chef/ui/components/tooltip";
import { IconAddImage } from "@pixilui/icons/react/add-image";
import { IconClose } from "@pixilui/icons/react/close";
import {
  useRef,
  useState,
  type FormEvent,
  type ReactElement,
  type ReactNode,
  type Ref,
} from "react";

import { ProjectIconView } from "../../../entities/project";

export function ProjectDrawerView({
  trigger,
  handle,
  open,
  onOpenChange,
  children,
}: {
  trigger?: ReactElement;
  handle?: ReturnType<typeof createSheetHandle>;
  open: boolean;
  onOpenChange(open: boolean): void;
  children: ReactNode;
}) {
  const [instant, setInstant] = useState(false);

  return (
    <Sheet
      handle={handle}
      open={open}
      onOpenChange={(next, details) => {
        if (details.event.type.startsWith("key")) setInstant(true);
        else if (details.reason === "outside-press" || details.reason === "imperative-action")
          setInstant(false);

        onOpenChange(next);
      }}
    >
      {trigger && (
        <SheetTrigger
          render={trigger}
          onPointerDown={() => setInstant(false)}
          onKeyDown={() => setInstant(true)}
        />
      )}
      <SheetContent
        side="right"
        instant={instant}
        closeLabel="Close"
        className="data-[side=right]:w-full data-[side=right]:sm:max-w-lg"
        onKeyDownCapture={() => setInstant(true)}
        onPointerDownCapture={() => setInstant(false)}
      >
        {children}
      </SheetContent>
    </Sheet>
  );
}

export function ProjectFormView({
  title,
  description,
  busy,
  error,
  submitLabel,
  submitDisabled,
  progress,
  onSubmit,
  children,
}: {
  title: string;
  description: string;
  busy: boolean;
  error?: string;
  submitLabel: string;
  submitDisabled: boolean;
  progress: string;
  onSubmit(event: FormEvent<HTMLFormElement>): void;
  children: ReactNode;
}) {
  return (
    <form onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
      <SheetHeader>
        <SheetTitle>{title}</SheetTitle>
        <SheetDescription>{description}</SheetDescription>
      </SheetHeader>

      <ScrollArea className="min-h-0 min-w-0 flex-1">
        <fieldset disabled={busy} className="min-w-0 flex flex-col gap-6 px-4 pb-4">
          {children}
        </fieldset>
      </ScrollArea>

      <SheetFooter>
        {error !== undefined && (
          <p id="project-error" role="alert" className="text-body leading-6 text-destructive">
            {error}
          </p>
        )}
        <Button type="submit" disabled={submitDisabled} loading={busy} size="lg" className="w-full">
          {submitLabel}
        </Button>
        <p
          role="status"
          className={busy ? "text-center text-caption text-muted-foreground" : "sr-only"}
        >
          {busy && progress}
        </p>
      </SheetFooter>
    </form>
  );
}

export function ProjectNameFieldView({
  ref,
  value,
  folder,
  invalid,
  onValueChange,
}: {
  ref?: Ref<HTMLInputElement>;
  value: string;
  folder: string;
  invalid: boolean;
  onValueChange(value: string): void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor="project-name" className="text-body weight-semibold">
        Project name
      </label>
      <Input
        ref={ref}
        id="project-name"
        value={value}
        aria-invalid={invalid}
        aria-describedby={invalid ? "project-error" : "project-folder"}
        onChange={(event) => onValueChange(event.target.value)}
        placeholder="For example, my product"
      />
      <p id="project-folder" className="flex min-w-0 gap-1 text-caption text-muted-foreground">
        <span className="shrink-0">Clones go to</span>
        <WithTooltip label={<span className="break-all">{folder}</span>}>
          <span dir="rtl" className="truncate text-left font-mono">
            <bdi>{folder}</bdi>
          </span>
        </WithTooltip>
      </p>
    </div>
  );
}

export function ProjectImageFieldView({
  ref,
  image,
  icon,
  invalid,
  onChoose,
  onRemove,
}: {
  ref?: Ref<HTMLButtonElement>;
  image: string | null;
  icon: ReactNode;
  invalid: boolean;
  onChoose(file: File): void;
  onRemove(): void;
}) {
  const imageInput = useRef<HTMLInputElement>(null);

  return (
    <div className="flex flex-col gap-2">
      <span id="project-image-label" className="block text-body weight-semibold">
        Image
      </span>
      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className="grid size-10 shrink-0 place-items-center rounded-control border bg-muted/40 [&_img]:size-6 [&_svg]:size-5"
        >
          <ProjectIconView image={image}>{icon}</ProjectIconView>
        </span>
        <Button
          ref={ref}
          type="button"
          variant="outline"
          size="sm"
          aria-describedby={invalid ? "project-error" : "project-image-hint"}
          onClick={() => imageInput.current?.click()}
        >
          <IconAddImage aria-hidden="true" />
          {image ? "Change image" : "Choose image"}
        </Button>
        {image && (
          <Button type="button" variant="ghost" size="sm" onClick={onRemove}>
            Remove image
          </Button>
        )}
        <input
          ref={imageInput}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
          aria-labelledby="project-image-label"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";

            if (file) onChoose(file);
          }}
        />
      </div>
      <p id="project-image-hint" className="text-caption text-muted-foreground">
        Shown next to the project name. Chef crops it to a square.
      </p>
    </div>
  );
}

export function ProjectRepositoriesView({
  title,
  selected,
  hint,
  picker,
  children,
}: {
  title: string;
  selected: number;
  hint: string;
  picker: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section aria-labelledby="repositories-heading" className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-3">
        <h3 id="repositories-heading" className="text-subtitle weight-semibold">
          {title}
        </h3>
        {selected > 0 && (
          <span className="text-caption text-muted-foreground tabular-nums">
            {selected} selected
          </span>
        )}
      </div>

      {selected > 0 ? (
        <ul aria-label="Selected repositories" className="divide-y rounded-control border">
          {children}
        </ul>
      ) : (
        <p className="text-body leading-6 text-muted-foreground">{hint}</p>
      )}

      {picker}
    </section>
  );
}

export function SelectedRepositoryRowView({
  ref,
  icon,
  label,
  location,
  failed,
  onRemove,
}: {
  ref?: Ref<HTMLLIElement>;
  icon: ReactNode;
  label: string;
  location: string;
  failed: boolean;
  onRemove(): void;
}) {
  return (
    <li
      ref={ref}
      tabIndex={failed ? -1 : undefined}
      aria-invalid={failed || undefined}
      aria-describedby={failed ? "project-error" : undefined}
      data-failed={failed}
      className="flex items-center gap-3 py-2 pr-1.5 pl-3 outline-none first:rounded-t-control last:rounded-b-control data-[failed=true]:bg-destructive/10 focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      {icon}
      <div className="min-w-0 flex-1">
        <p className="truncate text-body">{label}</p>
        <p dir="rtl" className="truncate text-left font-mono text-caption text-muted-foreground">
          <bdi>{location}</bdi>
        </p>
      </div>
      <WithTooltip label={`Remove ${label}`}>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={`Remove ${label}`}
          onClick={onRemove}
        >
          <IconClose aria-hidden="true" />
        </Button>
      </WithTooltip>
    </li>
  );
}
