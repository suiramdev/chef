import { Tooltip, TooltipContent, TooltipTrigger } from "@chef/ui/components/tooltip";

export function TruncatedPath({
  path,
  mono = false,
  block = false,
}: {
  path: string;
  mono?: boolean;
  block?: boolean;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            tabIndex={0}
            aria-label={path}
            className={`min-w-0 truncate${mono ? " font-mono" : ""}${block ? " block" : ""}`}
          />
        }
      >
        {path}
      </TooltipTrigger>
      <TooltipContent className="max-w-md break-all">{path}</TooltipContent>
    </Tooltip>
  );
}
