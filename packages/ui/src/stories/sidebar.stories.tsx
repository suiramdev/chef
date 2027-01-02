import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "@chef/ui/components/sidebar";
import { TooltipProvider } from "@chef/ui/components/tooltip";
import { IconFolders } from "@pixilui/icons/react/folders";
import { IconHistory } from "@pixilui/icons/react/history";
import { IconSettings } from "@pixilui/icons/react/settings";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, userEvent, waitFor } from "storybook/test";

type Section = "Projects" | "Activity";

function NavigationContent() {
  const { state, setOpenMobile } = useSidebar();
  const [section, setSection] = useState<Section>("Projects");

  return (
    <>
      <Sidebar collapsible="icon">
        <SidebarHeader>
          <span className="px-2 py-2 weight-semibold">Workshop</span>
        </SidebarHeader>
        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupLabel>Explorer</SidebarGroupLabel>
            <SidebarGroupContent>
              <nav aria-label="Workshop navigation">
                <SidebarMenu>
                  {(["Projects", "Activity"] as const).map((name) => (
                    <SidebarMenuItem key={name}>
                      <SidebarMenuButton
                        type="button"
                        isActive={section === name}
                        tooltip={name}
                        onClick={() => {
                          setSection(name);
                          setOpenMobile(false);
                        }}
                      >
                        {name === "Projects" ? (
                          <IconFolders aria-hidden="true" />
                        ) : (
                          <IconHistory aria-hidden="true" />
                        )}
                        <span>{name}</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </nav>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
        <SidebarFooter>
          <span className="px-2 py-2 text-caption text-muted-foreground">Local workspace</span>
        </SidebarFooter>
      </Sidebar>
      <SidebarInset className="min-h-115">
        <header className="flex items-center gap-3 border-b p-4">
          <SidebarTrigger aria-label="Toggle sidebar" />
          <span role="status" className="text-body text-muted-foreground">
            Sidebar {state === "expanded" ? "expanded" : "collapsed"}
          </span>
        </header>
        <div className="p-8">
          <h1 className="text-display weight-bold">{section}</h1>
          <p className="mt-3 text-muted-foreground">
            {section === "Projects" ? "Your work folders." : "Your recent actions."}
          </p>
        </div>
      </SidebarInset>
    </>
  );
}

function Navigation() {
  return (
    <TooltipProvider>
      <SidebarProvider>
        <NavigationContent />
      </SidebarProvider>
    </TooltipProvider>
  );
}

const projectPages = ["Overview", "Members", "Billing"] as const;

function NestedNavigation() {
  const [open, setOpen] = useState(true);
  const [page, setPage] = useState("Overview");

  return (
    <TooltipProvider>
      <SidebarProvider>
        <Sidebar>
          <SidebarContent>
            <SidebarGroup>
              <SidebarGroupLabel>Settings</SidebarGroupLabel>
              <SidebarGroupContent>
                <nav aria-label="Settings navigation">
                  <SidebarMenu>
                    <SidebarMenuItem>
                      <SidebarMenuButton
                        type="button"
                        isActive={page === "General"}
                        onClick={() => setPage("General")}
                      >
                        <IconSettings aria-hidden="true" />
                        <span>General</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                    <SidebarMenuItem>
                      <SidebarMenuButton
                        type="button"
                        aria-expanded={open}
                        onClick={() => setOpen((current) => !current)}
                      >
                        <IconFolders aria-hidden="true" />
                        <span>Projects</span>
                      </SidebarMenuButton>
                      <SidebarMenuBadge>{projectPages.length}</SidebarMenuBadge>
                      <SidebarMenuSub open={open} aria-label="Project pages">
                        {projectPages.map((name) => (
                          <SidebarMenuSubItem key={name}>
                            <SidebarMenuSubButton
                              href={`#${name.toLowerCase()}`}
                              isActive={page === name}
                              aria-current={page === name ? "page" : undefined}
                              onClick={(event) => {
                                event.preventDefault();
                                setPage(name);
                              }}
                            >
                              <span>{name}</span>
                            </SidebarMenuSubButton>
                          </SidebarMenuSubItem>
                        ))}
                      </SidebarMenuSub>
                    </SidebarMenuItem>
                    <SidebarMenuItem>
                      <SidebarMenuButton
                        type="button"
                        isActive={page === "Activity"}
                        onClick={() => setPage("Activity")}
                      >
                        <IconHistory aria-hidden="true" />
                        <span>Activity</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  </SidebarMenu>
                </nav>
              </SidebarGroupContent>
            </SidebarGroup>
          </SidebarContent>
        </Sidebar>
        <SidebarInset className="min-h-115">
          <div className="p-8">
            <h1 className="text-display weight-bold">{page}</h1>
          </div>
        </SidebarInset>
      </SidebarProvider>
    </TooltipProvider>
  );
}

function SelectableNavigation() {
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());

  return (
    <TooltipProvider>
      <SidebarProvider>
        <Sidebar>
          <SidebarContent>
            <SidebarGroup>
              <SidebarGroupContent>
                <SidebarMenu aria-label="Project pages">
                  {projectPages.map((name) => (
                    <SidebarMenuItem key={name}>
                      <SidebarMenuButton
                        type="button"
                        isActive={name === "Overview"}
                        isSelected={selected.has(name)}
                        aria-pressed={selected.has(name)}
                        onClick={() => setSelected((current) => new Set([...current, name]))}
                      >
                        <span>{name}</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </SidebarContent>
        </Sidebar>
      </SidebarProvider>
    </TooltipProvider>
  );
}

function SortedNavigation() {
  const [created, setCreated] = useState<string | null>(null);
  const names = ["Bread", "Olives", "Soup", ...(created ? [created] : [])].sort();

  return (
    <TooltipProvider>
      <SidebarProvider>
        <Sidebar>
          <SidebarContent>
            <SidebarMenu aria-label="Missions">
              {names.map((name) => (
                <SidebarMenuItem key={name === created ? "created" : name}>
                  <SidebarMenuButton type="button">
                    <span>{name}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarContent>
        </Sidebar>
        <SidebarInset>
          <button type="button" onClick={() => setCreated("New mission")}>
            Create
          </button>
          <button type="button" onClick={() => setCreated("Apples")}>
            Rename
          </button>
        </SidebarInset>
      </SidebarProvider>
    </TooltipProvider>
  );
}

const workshopNames = Array.from({ length: 40 }, (_, index) => `Workshop ${index + 1}`);

function LongNavigation() {
  return (
    <TooltipProvider>
      <SidebarProvider>
        <Sidebar>
          <SidebarHeader>
            <span className="px-2 py-2 weight-semibold">Workshops</span>
          </SidebarHeader>
          <SidebarContent role="group" aria-label="Workshop list">
            <SidebarGroup>
              <SidebarMenu>
                {workshopNames.map((name) => (
                  <SidebarMenuItem key={name}>
                    <SidebarMenuButton type="button">
                      <span>{name}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroup>
          </SidebarContent>
          <SidebarFooter>
            <span className="px-2 py-2 text-caption text-muted-foreground">Local workspace</span>
          </SidebarFooter>
        </Sidebar>
      </SidebarProvider>
    </TooltipProvider>
  );
}

const meta = {
  title: "Primitives/Sidebar",
  component: Sidebar,
  render: () => <Navigation />,
  parameters: { layout: "fullscreen" },
} satisfies Meta<typeof Sidebar>;

export default meta;

type Story = StoryObj<typeof meta>;

export const LocalNavigation: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("heading", { name: "Projects" })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Activity" }));
    await expect(canvas.getByRole("heading", { name: "Activity" })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Toggle sidebar" }));
    await expect(canvas.getByRole("status")).toHaveTextContent("Sidebar collapsed");
  },
};

export const NestedRows: Story = {
  render: () => <NestedNavigation />,
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("link", { name: "Members" }));
    await expect(canvas.getByRole("heading", { name: "Members" })).toBeVisible();
    await expect(canvas.getByRole("link", { name: "Members" })).toHaveAttribute(
      "aria-current",
      "page",
    );

    canvas.getByRole("button", { name: "General" }).focus();
    await userEvent.keyboard("{ArrowDown}");
    await expect(canvas.getByRole("button", { name: "Projects" })).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}");
    await expect(canvas.getByRole("link", { name: "Overview" })).toHaveFocus();
    await userEvent.keyboard("{End}");
    await expect(canvas.getByRole("button", { name: "Activity" })).toHaveFocus();
    await userEvent.keyboard("{Home}");
    await expect(canvas.getByRole("button", { name: "General" })).toHaveFocus();

    await userEvent.click(canvas.getByRole("button", { name: "Projects" }));
    await expect(canvas.getByRole("button", { name: "Projects" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );

    await expect(canvas.queryByRole("link", { name: "Members" })).toBeNull();
    await userEvent.keyboard("{ArrowDown}");
    await expect(canvas.getByRole("button", { name: "Activity" })).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect(canvas.getByRole("heading", { name: "Activity" })).toBeVisible();
  },
};

export const SelectedRows: Story = {
  render: () => <SelectableNavigation />,
  play: async ({ canvas }) => {
    const row = (name: string) => canvas.getByRole("button", { name });

    await userEvent.click(row("Members"));
    await userEvent.click(row("Billing"));

    const background = (name: string) => getComputedStyle(row(name)).backgroundColor;

    await expect(background("Members")).toBe(background("Billing"));
    await expect(background("Members")).not.toBe(background("Overview"));
  },
};

export const ReorderedRows: Story = {
  render: () => <SortedNavigation />,
  play: async ({ canvas, canvasElement }) => {
    const row = (name: string) => canvas.getByRole("button", { name });

    const pointAt = (name: string) => {
      const { left, top, width, height } = row(name).getBoundingClientRect();

      return userEvent.pointer({
        target: row(name),
        coords: { clientX: left + width / 2, clientY: top + height / 2 },
      });
    };

    const expectHighlighted = (name: string) =>
      waitFor(() => {
        const highlights = [
          ...canvasElement.querySelectorAll('[data-slot="fluid-hover-highlight"]'),
        ].map((highlight) => Math.round(highlight.getBoundingClientRect().top));

        return expect(highlights).toEqual([Math.round(row(name).getBoundingClientRect().top)]);
      });

    await pointAt("Olives");
    await expectHighlighted("Olives");

    row("Create").click();
    await expect(await canvas.findByRole("button", { name: "New mission" })).toBeVisible();
    await expectHighlighted("New mission");

    row("Rename").click();
    await expect(await canvas.findByRole("button", { name: "Apples" })).toBeVisible();
    await expectHighlighted("Bread");

    for (const name of ["Apples", "Olives", "Soup", "Bread"]) {
      await pointAt(name);
      await expectHighlighted(name);
    }
  },
};

export const ScrollingContent: Story = {
  render: () => <LongNavigation />,
  play: async ({ canvas }) => {
    const viewport = canvas.getByRole("group", { name: "Workshop list" }).firstElementChild;

    if (!viewport) throw new Error("The sidebar has no scroll viewport.");

    const expectFade = (edge: "t" | "b", visible: boolean) =>
      waitFor(() => {
        const animation = viewport
          .getAnimations()
          .find(
            (item) =>
              item instanceof CSSAnimation && item.animationName === `scroll-fade-reveal-${edge}`,
          );

        const progress = animation?.effect?.getComputedTiming().progress;

        return expect(progress === (edge === "t" ? 0 : 1)).toBe(!visible);
      });

    await expectFade("t", false);
    await expectFade("b", true);

    viewport.scrollTop = viewport.scrollHeight / 3;
    await expectFade("t", true);
    await expectFade("b", true);

    viewport.scrollTop = viewport.scrollHeight;
    await expectFade("t", true);
    await expectFade("b", false);
    await expect(canvas.getByRole("button", { name: "Workshop 40" })).toBeVisible();
  },
};
