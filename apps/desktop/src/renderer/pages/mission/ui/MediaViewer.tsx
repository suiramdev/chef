import { useEffect, useState, type ReactNode } from "react";

export function MediaViewer({
  kind,
  mediaType,
  data,
  name,
  fallback,
}: {
  kind: "image" | "audio" | "video";
  mediaType: string;
  data: string;
  name: string;
  fallback: ReactNode;
}) {
  const [url, setUrl] = useState<string>();
  const [size, setSize] = useState<{ width: number; height: number }>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const bytes = Uint8Array.from(atob(data), (character) => character.charCodeAt(0));
    const created = URL.createObjectURL(new Blob([bytes], { type: mediaType }));

    setUrl(created);

    return () => URL.revokeObjectURL(created);
  }, [data, mediaType]);

  if (failed) return fallback;
  if (url === undefined) return null;

  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-6">
      {kind === "image" ? (
        <img
          src={url}
          alt={name}
          draggable={false}
          onLoad={({ currentTarget }) =>
            setSize({ width: currentTarget.naturalWidth, height: currentTarget.naturalHeight })
          }
          onError={() => setFailed(true)}
          className="h-full min-h-0 w-full object-scale-down"
        />
      ) : kind === "video" ? (
        <video
          src={url}
          controls
          aria-label={name}
          onError={() => setFailed(true)}
          className="min-h-0 max-w-full"
        />
      ) : (
        <audio
          src={url}
          controls
          aria-label={name}
          onError={() => setFailed(true)}
          className="w-full max-w-md"
        />
      )}
      {kind === "image" && (
        <p className="shrink-0 text-caption text-muted-foreground tabular-nums">
          {size ? `${size.width} × ${size.height}` : "\u00a0"}
        </p>
      )}
    </div>
  );
}
