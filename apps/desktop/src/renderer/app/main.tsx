import { Toaster } from "@chef/ui/components/sonner";
import { syncSpinners } from "@chef/ui/components/spinner";
import { TooltipProvider } from "@chef/ui/components/tooltip";
import { RouterProvider } from "@tanstack/react-router";
import { ThemeProvider } from "next-themes";
import { createRoot } from "react-dom/client";

import { router } from "./router";
import { SoundEffects } from "./SoundEffects";

import "./styles.css";

const root = document.getElementById("root");

if (!root) throw new Error("Renderer root is missing");

document.documentElement.dataset.platform = window.chef.platform;

syncSpinners(document);

createRoot(root).render(
  <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
    <TooltipProvider delay={400}>
      <RouterProvider router={router} />
      <Toaster position="bottom-left" />
      <SoundEffects />
    </TooltipProvider>
  </ThemeProvider>,
);
