"use dom";

import "@xterm/xterm/css/xterm.css";
import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import { type DOMImperativeFactory, useDOMImperativeHandle } from "expo/dom";
import { type Ref, useEffect, useRef } from "react";

export interface TerminalScreen extends DOMImperativeFactory {
  write: DOMImperativeFactory[string];
  reset: DOMImperativeFactory[string];
}

const palette = {
  background: "#111111",
  foreground: "#e8e8e8",
  cursor: "#e8e8e8",
  selectionBackground: "#6b97ff66",
};

export default function TerminalDom({
  ref,
  onInput,
  onSize,
}: {
  readonly ref?: Ref<TerminalScreen>;
  readonly onInput: (data: string) => Promise<void>;
  readonly onSize: (size: { cols: number; rows: number }) => Promise<void>;
  readonly dom?: import("expo/dom").DOMProps;
}) {
  const host = useRef<HTMLDivElement>(null);
  const terminal = useRef<Terminal>(null);
  const early = useRef<Array<string>>([]);

  useDOMImperativeHandle(
    ref ?? null,
    () => ({
      write: (...data) => {
        if (terminal.current) terminal.current.write(data.join(""));
        else early.current.push(data.join(""));
      },
      reset: () => terminal.current?.reset(),
    }),
    [],
  );

  useEffect(() => {
    const element = host.current;

    if (!element) return;

    const screen = new Terminal({
      fontFamily: "Menlo, ui-monospace, monospace",
      fontSize: 13,
      lineHeight: 1.25,
      cursorBlink: true,
      scrollback: 5000,
      theme: palette,
    });

    const fit = new FitAddon();
    screen.loadAddon(fit);
    screen.open(element);
    terminal.current = screen;

    for (const data of early.current.splice(0)) screen.write(data);

    const measure = () => {
      fit.fit();
      void onSize({ cols: Math.max(2, screen.cols), rows: Math.max(1, screen.rows) });
    };

    const input = screen.onData((data) => void onInput(data));
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();

    return () => {
      observer.disconnect();
      input.dispose();
      screen.dispose();
      terminal.current = null;
    };
  }, [onInput, onSize]);

  return (
    <div style={{ position: "absolute", inset: 0, background: palette.background, padding: 10 }}>
      <div ref={host} style={{ width: "100%", height: "100%" }} />
    </div>
  );
}
