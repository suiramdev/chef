import { type ChildProcess, spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { log } from "evlog";

import { reportError } from "../server/report-error";
import type { MenuBarStatus } from "./status";

export interface MenuBarOptions {
  readonly desktopApp: string | undefined;
  readonly desktopEntry: string | undefined;
  readonly quit: () => void;
  readonly restart: (() => void) | null;
}

const firstRetryMs = 1_000;
const longestRetryMs = 5 * 60_000;
const settledAfterMs = 60_000;

export class MenuBarItem {
  private item: ChildProcess | undefined;
  private retry: NodeJS.Timeout | undefined;
  private retryMs = firstRetryMs;
  private shown = false;
  private closed = false;
  private ready = false;
  private status: MenuBarStatus | undefined;
  private sent = "";

  constructor(private readonly options: MenuBarOptions) {}

  show(shown: boolean): void {
    if (process.platform !== "darwin" || this.closed || shown === this.shown) return;

    this.shown = shown;

    if (shown) {
      this.retryMs = firstRetryMs;
      this.start();
    } else this.stop();
  }

  update(status: MenuBarStatus): void {
    this.status = status;
    this.send();
  }

  allowRestart(): void {
    this.ready = true;
    this.send();
  }

  close(): void {
    this.closed = true;
    this.stop();
  }

  private start(): void {
    const { desktopApp = "", desktopEntry = "", restart } = this.options;
    const directory = join(dirname(fileURLToPath(import.meta.url)), "menu-bar");
    const startedAt = performance.now();
    const item = spawn(
      "/usr/bin/osascript",
      [
        "-l",
        "JavaScript",
        join(directory, "status-item.js"),
        join(directory, "chef.svg"),
        restart ? "restart" : "",
        desktopApp,
        desktopEntry,
      ],
      { stdio: ["pipe", "pipe", "ignore"] },
    );

    const lost = () => {
      if (this.item !== item) return;
      this.item = undefined;

      if (performance.now() - startedAt > settledAfterMs) this.retryMs = firstRetryMs;
      log.warn({ action: "menu_bar_item_lost", retryMs: this.retryMs });
      this.retry = setTimeout(() => this.start(), this.retryMs);
      this.retry.unref();
      this.retryMs = Math.min(this.retryMs * 2, longestRetryMs);
    };

    item.on("error", (cause) => {
      reportError("menu_bar_item_failed", cause);
      lost();
    });

    item.on("exit", lost);
    item.stdin.on("error", () => undefined);
    item.stdout.setEncoding("utf8").on("data", (request: string) => {
      if (request.trim() === "quit") this.options.quit();
      else if (request.trim() === "restart") restart?.();
    });

    this.item = item;
    this.sent = "";
    this.send();
  }

  private stop(): void {
    clearTimeout(this.retry);
    const item = this.item;

    this.item = undefined;
    item?.kill();
  }

  private send(): void {
    if (!this.item || !this.status) return;

    const message = `${JSON.stringify({ ...this.status, ready: this.ready })}\n`;

    if (message === this.sent) return;
    this.sent = message;
    this.item.stdin?.write(message);
  }
}
