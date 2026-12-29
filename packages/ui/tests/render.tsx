import { FluidProvider } from "@chef/ui/fluid/provider";
import type { ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { within } from "storybook/test";
import { onTestFinished } from "vitest";

import "@chef/ui/styles.css";

export function render(element: ReactNode) {
  const canvasElement = document.createElement("div");
  canvasElement.className = "p-4";
  document.body.append(canvasElement);
  const root = createRoot(canvasElement);

  onTestFinished(() => {
    root.unmount();
    canvasElement.remove();
  });

  flushSync(() => root.render(<FluidProvider>{element}</FluidProvider>));

  return { canvas: within(canvasElement), canvasElement };
}
