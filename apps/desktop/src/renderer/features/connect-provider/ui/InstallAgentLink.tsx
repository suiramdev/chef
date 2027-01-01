import { Button } from "@chef/ui/components/button";
import { IconArrowUpRight } from "@pixilui/icons/react/arrow-up-right";

export function InstallAgentLink({ name, url }: { name: string; url: string }) {
  return (
    <Button
      variant="outline"
      size="sm"
      nativeButton={false}
      render={<a href={url} target="_blank" rel="noreferrer" aria-label={`Install ${name}`} />}
    >
      Install
      <IconArrowUpRight data-icon="inline-end" aria-hidden="true" />
    </Button>
  );
}
