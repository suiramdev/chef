import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@chef/ui/components/dialog";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from "@chef/ui/components/item";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { desktop, userMessage } from "../shared/api";
import {
  type InterfacePart,
  overrideStarter,
  partsAt,
  pinned,
  useInspector,
} from "../shared/plugins";

const stopped = ["pointerdown", "pointerup", "mousedown", "mouseup", "auxclick", "contextmenu"];

const partName = ({ address }: InterfacePart) => address.slice(address.indexOf("#") + 1);

const copy = (text: string, message: string) =>
  navigator.clipboard.writeText(text).then(
    () => toast.success(message),
    (cause: unknown) => toast.error(userMessage(cause)),
  );

const copyAddress = async (part: InterfacePart) =>
  copy(await pinned(part.address), "Copied the address");

const copyStarter = async (part: InterfacePart) =>
  copy(overrideStarter(part, await pinned(part.address)), "Copied a starter override");

export function InterfaceInspector() {
  const picking = useInspector((state) => state.picking);
  const parts = useInspector((state) => state.parts);

  useEffect(() => desktop.onInspect(() => useInspector.getState().start()), []);

  if (picking) return <Picker />;

  return parts && <PartsDialog parts={parts} />;
}

function Picker() {
  const frame = useRef<HTMLDivElement>(null);
  const [name, setName] = useState<string>();

  useEffect(() => {
    const { pick, stop } = useInspector.getState();
    const controller = new AbortController();
    const options = { capture: true, signal: controller.signal };
    let shown: Element | null = null;

    const show = (target: EventTarget | null) => {
      if (!(target instanceof Element) || target === shown) return;
      shown = target;
      const [part] = partsAt(target);
      const box = target.getBoundingClientRect();
      const style = frame.current?.style;

      style?.setProperty("translate", `${box.left}px ${box.top}px`);
      style?.setProperty("width", `${box.width}px`);
      style?.setProperty("height", `${box.height}px`);
      setName(part && partName(part));
    };

    const halt = (event: Event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
    };

    const choose = (target: Element | null) => {
      if (target) pick(partsAt(target));
    };

    for (const type of stopped) window.addEventListener(type, halt, options);

    window.addEventListener("pointermove", (event) => show(event.target), options);
    window.addEventListener("focusin", (event) => show(event.target), options);
    window.addEventListener(
      "click",
      (event) => {
        halt(event);
        choose(event.target instanceof Element ? event.target : null);
      },
      options,
    );

    window.addEventListener(
      "keydown",
      (event) => {
        if (event.key === "Tab") return;
        halt(event);

        if (event.key === "Escape") stop();
        else if (event.key === "Enter") choose(shown);
      },
      options,
    );

    return () => controller.abort();
  }, []);

  return (
    <>
      <div
        ref={frame}
        aria-hidden="true"
        className="pointer-events-none fixed top-0 left-0 z-50 rounded-sm bg-primary/10 ring-2 ring-primary"
      />
      <div
        role="status"
        className="pointer-events-none fixed inset-x-0 bottom-4 z-50 mx-auto w-fit max-w-lg rounded-lg border bg-popover px-3 py-2 text-center text-sm text-popover-foreground shadow-md"
      >
        <p className="truncate font-medium">{name ?? "Point at any part of Chef"}</p>
        <p className="text-xs text-muted-foreground">
          Click it, or Tab to it and press Enter. Escape stops.
        </p>
      </div>
    </>
  );
}

function PartsDialog({ parts }: { parts: ReadonlyArray<InterfacePart> }) {
  return (
    <Dialog open onOpenChange={(open) => !open && useInspector.getState().stop()}>
      <DialogContent className="max-h-full overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Parts you can override</DialogTitle>
          <DialogDescription>
            {parts.length > 0
              ? "From the closest to the one that contains everything. A plug-in uses the address to change that part."
              : "Nothing here can be overridden. Pick another part."}
          </DialogDescription>
        </DialogHeader>
        <ul className="grid gap-2">
          {parts.map((part) => (
            <li key={part.address}>
              <Item variant="outline" size="sm">
                <ItemContent className="min-w-0">
                  <ItemTitle className="break-all">
                    {partName(part)}
                    <Badge variant="outline">
                      {part.kind === "component" ? "Component" : "Element"}
                    </Badge>
                  </ItemTitle>
                  <ItemDescription className="break-all">{part.address}</ItemDescription>
                </ItemContent>
                <ItemActions>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={`Copy the address of ${partName(part)}`}
                    onClick={() => void copyAddress(part)}
                  >
                    Copy address
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label={`Copy a starter override for ${partName(part)}`}
                    onClick={() => void copyStarter(part)}
                  >
                    Copy override
                  </Button>
                </ItemActions>
              </Item>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
