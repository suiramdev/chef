import { existsSync, rmSync } from "node:fs";
import { rm, writeFile } from "node:fs/promises";

import type { DaemonSafeMode, InstalledPlugin } from "@chef/domain";
import type { Command, Reply } from "@chef/protocol";
import {
  app,
  type BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  MenuItem,
  protocol,
  session,
} from "electron";

export type SafeMode = "requested" | "failed-start";

const scheme = "chef-plugin";

const startLimit = 15_000;

const flag = "--safe-mode";

protocol.registerSchemesAsPrivileged([
  {
    scheme,
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
  },
]);

export interface PluginHostOptions {
  readonly marker: string;
  readonly request: (command: Command) => Promise<Reply>;
  readonly window: () => BrowserWindow | undefined;
}

export class PluginHost {
  private safeMode: SafeMode | null;
  private starting: NodeJS.Timeout | undefined;
  private active = false;
  private asking = false;
  private restarting = false;
  private daemonFollows: { readonly safeMode: SafeMode | null } | undefined;

  constructor(private readonly options: PluginHostOptions) {
    this.safeMode = process.argv.includes(flag)
      ? "requested"
      : existsSync(options.marker)
        ? "failed-start"
        : null;
  }

  get safeModeRequested(): boolean {
    return this.safeMode === "requested";
  }

  start(): void {
    session.defaultSession.protocol.handle(scheme, (request) => this.serve(new URL(request.url)));
    app.on("before-quit", () => rmSync(this.options.marker, { force: true }));
    ipcMain.handle("chef:plugins", () => this.list());
    ipcMain.on("chef:plugins-ready", () => this.started());
    ipcMain.on("chef:set-safe-mode", (_event, on: boolean) => this.setSafeMode(on === true));
    this.updateMenu();
  }

  watch(window: BrowserWindow): void {
    window.webContents.on("render-process-gone", (_event, { reason }) => {
      if (this.restarting) {
        this.restarting = false;
        window.webContents.reload();

        return;
      }

      if (reason === "clean-exit" || !this.active) return;

      if (this.starting) this.recover();
      else void this.offerSafeMode("Chef’s window stopped working");
    });

    window.on("unresponsive", () => {
      if (this.active && !this.starting) void this.offerSafeMode("Chef isn’t responding");
    });
  }

  private async list(): Promise<{
    readonly safeMode: SafeMode | null;
    readonly daemonSafeMode: DaemonSafeMode | null;
    readonly plugins: ReadonlyArray<InstalledPlugin>;
  }> {
    if (this.safeMode) {
      this.active = false;
      await this.clearMarker();
      const reply = await this.daemonPlugins(this.safeMode);

      return {
        safeMode: this.safeMode,
        daemonSafeMode: reply?.daemonSafeMode ?? null,
        plugins: [],
      };
    }

    const reply = await this.daemonPlugins(null);
    const plugins = reply
      ? reply.plugins.filter((plugin) => plugin.enabled && plugin.digest !== null)
      : [];

    this.active = plugins.some((plugin) => !plugin.bundled);

    if (this.active) {
      await writeFile(this.options.marker, new Date().toISOString());
      clearTimeout(this.starting);
      this.starting = setTimeout(() => this.recover(), startLimit);
    }

    return { safeMode: null, daemonSafeMode: reply?.daemonSafeMode ?? null, plugins };
  }

  private async daemonPlugins(safeMode: SafeMode | null) {
    const { request } = this.options;
    const reply = await request({ type: "plugins" });

    if (reply.type !== "plugins") return undefined;

    if (reply.daemonSafeMode === undefined || this.daemonFollows?.safeMode === safeMode)
      return reply;

    const on = safeMode === "requested";
    const changed =
      (reply.daemonSafeMode?.reason === "requested") === on
        ? reply
        : await request({ type: "set-plugin-safe-mode", on });

    if (changed.type !== "plugins") return reply;
    this.daemonFollows = { safeMode };

    return changed;
  }

  private started(): void {
    clearTimeout(this.starting);
    this.starting = undefined;
    void this.clearMarker();
  }

  private clearMarker(): Promise<void> {
    return rm(this.options.marker, { force: true });
  }

  private recover(): void {
    this.enter("failed-start");
  }

  private setSafeMode(on: boolean): void {
    this.enter(on ? "requested" : null);
  }

  private enter(mode: SafeMode | null): void {
    clearTimeout(this.starting);
    this.starting = undefined;
    this.safeMode = mode;
    this.daemonFollows = undefined;
    this.updateMenu();

    const contents = this.options.window()?.webContents;

    if (!contents || contents.isDestroyed()) return;

    if (mode === "failed-start" && !contents.isCrashed()) {
      this.restarting = true;
      contents.forcefullyCrashRenderer();
    } else contents.reload();
  }

  private async offerSafeMode(message: string): Promise<void> {
    const window = this.options.window();

    if (!window || this.asking) return;
    this.asking = true;

    const { response } = await dialog
      .showMessageBox(window, {
        type: "warning",
        message,
        detail:
          "A plug-in may be the cause. Safe mode starts Chef without plug-ins. Agents keep working, but messages you haven’t sent are lost.",
        buttons: ["Restart in Safe Mode", "Wait"],
        defaultId: 0,
        cancelId: 1,
      })
      .finally(() => {
        this.asking = false;
      });

    if (response === 0) this.recover();
    else if (window.webContents.isCrashed()) window.webContents.reload();
  }

  private async serve(url: URL): Promise<Response> {
    const [digest = "", ...path] = url.pathname.slice(1).split("/").map(decodeURIComponent);

    if (this.safeMode) return new Response("Chef is in safe mode", { status: 403 });

    return this.options
      .request({ type: "plugin-file", id: url.hostname, digest, path: path.join("/") })
      .then((reply) =>
        reply.type === "plugin-file"
          ? new Response(Buffer.from(reply.content, "base64"), {
              headers: {
                "content-type": reply.mediaType,
                "access-control-allow-origin": "*",
              },
            })
          : new Response(reply.type === "error" ? reply.message : "Not found", { status: 404 }),
      )
      .catch((cause: unknown) => new Response(String(cause), { status: 502 }));
  }

  private updateMenu(): void {
    const menu = Menu.getApplicationMenu() ?? new Menu();

    if (!menu.getMenuItemById("help"))
      menu.append(
        new MenuItem({
          id: "help",
          role: "help",
          label: "Help",
          submenu: [
            {
              id: "inspect-interface",
              label: "Inspect Interface",
              accelerator: "CommandOrControl+Shift+E",
              click: () => this.options.window()?.webContents.send("chef:inspect"),
            },
            { type: "separator" },
            {
              id: "manage-plugins",
              label: "Manage Plug-ins",
              click: () => this.options.window()?.webContents.send("chef:manage-plugins"),
            },
            {
              id: "enter-safe-mode",
              label: "Restart in Safe Mode",
              click: () => this.setSafeMode(true),
            },
            {
              id: "leave-safe-mode",
              label: "Leave Safe Mode",
              click: () => this.setSafeMode(false),
            },
          ],
        }),
      );

    const enter = menu.getMenuItemById("enter-safe-mode");
    const leave = menu.getMenuItemById("leave-safe-mode");

    if (enter) enter.visible = this.safeMode === null;

    if (leave) leave.visible = this.safeMode !== null;

    Menu.setApplicationMenu(menu);
  }
}
