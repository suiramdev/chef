import { LoadingText } from "@chef/ui/components/spinner";

export function PluginRootView() {
  return (
    <div role="status" className="flex h-svh items-center justify-center p-8">
      <LoadingText>Connecting to your local workspace…</LoadingText>
    </div>
  );
}
