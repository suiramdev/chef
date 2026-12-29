declare module "virtual:chef-seams" {
  const seams: Readonly<Record<string, string>>;

  export default seams;
}

declare module "virtual:chef-shared-modules" {
  import type { PluginSetup } from "@usechef/plugin-sdk/app";

  export function run(url: string): Promise<{ readonly default?: PluginSetup }>;

  const modules: Readonly<Record<string, () => Promise<object>>>;

  export default modules;
}
