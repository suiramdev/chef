import { Toaster } from "@chef/ui/components/sonner";
import { TooltipProvider } from "@chef/ui/components/tooltip";
import { FluidProvider } from "@chef/ui/fluid/provider";
import { RouterProvider } from "@tanstack/react-router";
import { ThemeProvider } from "next-themes";
import { createRoot } from "react-dom/client";

import { PluginRoot } from "../shared/plugins";
import { InterfaceInspector } from "./InterfaceInspector";
import { chefPaths, router } from "./router";
import { SoundEffects } from "./SoundEffects";

import "./styles.css";

const root = document.getElementById("root");

if (!root) throw new Error("Renderer root is missing");

document.documentElement.dataset.platform = window.chef.platform;

createRoot(root).render(
  <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
    <FluidProvider>
      <TooltipProvider delay={400}>
        <PluginRoot chefPaths={chefPaths}>
          <RouterProvider router={router} />
          <SoundEffects />
        </PluginRoot>
        <InterfaceInspector />
        <Toaster position="bottom-left" />
      </TooltipProvider>
    </FluidProvider>
  </ThemeProvider>,
);
