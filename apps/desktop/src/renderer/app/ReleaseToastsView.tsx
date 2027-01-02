import { Button } from "@chef/ui/components/button";

export function ReleaseToastsView({
  version,
  thumbnail,
  alt,
  onRead,
}: {
  version: string;
  thumbnail: string;
  alt: string;
  onRead(): void;
}) {
  return (
    <div className="flex w-full flex-col gap-3">
      <img
        src={thumbnail}
        alt={alt}
        className="aspect-video w-full rounded-control border object-cover"
      />
      <div>
        <p>Chef is now on {version}</p>
        <p className="font-normal text-muted-foreground">See what’s new in this release.</p>
      </div>
      <Button type="button" size="sm" className="self-start" onClick={onRead}>
        Read the changelog
      </Button>
    </div>
  );
}
