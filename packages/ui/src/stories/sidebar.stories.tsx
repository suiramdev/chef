import { IconFolders } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconFolders";
import { IconHistory } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconHistory";
import { IconSettingsGear2 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconSettingsGear2";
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
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, userEvent } from "storybook/test";

type Section = "Projects" | "Activity";

function NavigationContent() {
  const { state, setOpenMobile } = useSidebar();
  const [section, setSection] = useState<Section>("Projects");

  return (
    <>
      <Sidebar collapsible="icon">
        <SidebarHeader>
          <span className="px-2 py-2 font-semibold">Workshop</span>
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
          <span className="px-2 py-2 text-xs text-muted-foreground">Local workspace</span>
        </SidebarFooter>
      </Sidebar>
      <SidebarInset className="min-h-115">
        <header className="flex items-center gap-3 border-b p-4">
          <SidebarTrigger aria-label="Toggle sidebar" />
          <span role="status" className="text-sm text-muted-foreground">
            Sidebar {state === "expanded" ? "expanded" : "collapsed"}
          </span>
        </header>
        <div className="p-8">
          <h1 className="text-xl font-semibold">{section}</h1>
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
                        <IconSettingsGear2 aria-hidden="true" />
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
            <h1 className="text-xl font-semibold">{page}</h1>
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
