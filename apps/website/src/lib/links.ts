export const repository = "https://github.com/suiramdev/chef";

export const docs = `${import.meta.env.BASE_URL}docs/`;

export const license = `${repository}/blob/main/LICENSE`;

export const pi = "https://pi.dev";

export const releases = `${repository}/releases`;

export type Platform = "macos" | "windows" | "linux";

export const downloads: Record<Platform, string> = {
  macos: `${releases}/latest/download/Chef-darwin-arm64.zip`,
  windows: `${releases}/latest/download/Chef-win32-x64.zip`,
  linux: `${releases}/latest/download/Chef-linux-x64.tar.gz`,
};

export const newIssue = `${repository}/issues/new/choose`;
