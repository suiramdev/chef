import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { desktop, userMessage } from "../shared/api";
import { writeClipboard } from "../shared/lib/clipboard";
import {
  type InterfacePart,
  overrideStarter,
  partsAt,
  pinned,
  useInspector,
} from "../shared/plugins";
import { InterfacePartView, InterfacePickerView, PartsDialogView } from "./InterfaceInspectorView";

const stopped = ["pointerdown", "pointerup", "mousedown", "mouseup", "auxclick", "contextmenu"];

const partName = ({ address }: InterfacePart) => address.slice(address.indexOf("#") + 1);

const copy = (text: string, message: string) =>
  writeClipboard(text).then(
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

  return <InterfacePickerView frame={frame} name={name} />;
}

function PartsDialog({ parts }: { parts: ReadonlyArray<InterfacePart> }) {
  return (
    <PartsDialogView empty={parts.length === 0} onClose={() => useInspector.getState().stop()}>
      {parts.map((part) => (
        <InterfacePartView
          key={part.address}
          name={partName(part)}
          kind={part.kind}
          address={part.address}
          onCopyAddress={() => void copyAddress(part)}
          onCopyStarter={() => void copyStarter(part)}
        />
      ))}
    </PartsDialogView>
  );
}
