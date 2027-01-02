import { Dialog, DialogTrigger } from "@chef/ui/components/dialog";
import { MessageAttachment as MessageAttachmentChip } from "@chef/ui/components/message-attachment";
import { Skeleton } from "@chef/ui/components/skeleton";
import { IconAddImage } from "@pixilui/icons/react/add-image";
import { IconFile } from "@pixilui/icons/react/file";
import type { ReactNode } from "react";

import { ImageDialogContent } from "../../../shared/ui/image-dialog";

export function MessageAttachmentsView({ children }: { children: ReactNode }) {
  return (
    <ul aria-label="Attachments" className="flex max-w-full flex-wrap justify-end gap-1.5">
      {children}
    </ul>
  );
}

export function MessageAttachmentItemView({ children }: { children: ReactNode }) {
  return <li className="flex max-w-full">{children}</li>;
}

export function SentFileView({
  name,
  size,
  image = false,
}: {
  name: string;
  size?: string;
  image?: boolean;
}) {
  return (
    <MessageAttachmentChip
      name={name}
      meta={size}
      media={image ? <IconAddImage /> : <IconFile />}
    />
  );
}

export function SentImageView({
  name,
  size,
  src,
  pending,
  inline,
  onError,
}: {
  name: string;
  size: string;
  src?: string;
  pending: boolean;
  inline: boolean;
  onError(): void;
}) {
  if (src === undefined)
    return (
      <MessageAttachmentChip
        name={name}
        meta={inline ? undefined : size}
        pending={pending}
        media={<IconAddImage />}
      />
    );

  return (
    <Dialog>
      <MessageAttachmentChip
        name={name}
        meta={inline ? undefined : size}
        media={
          <img
            src={src}
            alt=""
            className="size-full"
            decoding="async"
            draggable={false}
            onError={onError}
          />
        }
        preview={<img src={src} alt="" className="h-48" decoding="async" draggable={false} />}
        render={
          <DialogTrigger render={<button type="button" aria-label={`Open image ${name}`} />} />
        }
      />
      <ImageDialogContent title={name} description={size} src={src} />
    </Dialog>
  );
}

export function ResponsePlayerView({
  kind,
  label,
  url,
  onError,
}: {
  kind: "video" | "audio";
  label: string;
  url?: string;
  onError(): void;
}) {
  const className =
    kind === "video"
      ? "my-3 block aspect-video w-full max-w-lg"
      : "my-3 block h-14 w-full max-w-md";

  if (url === undefined)
    return <Skeleton role="img" aria-label={`${label} (loading)`} className={className} />;

  return kind === "video" ? (
    <video
      src={url}
      controls
      playsInline
      aria-label={label}
      onError={onError}
      className="my-3 block aspect-video w-full max-w-lg rounded-control border border-border bg-muted object-contain"
    />
  ) : (
    <audio src={url} controls aria-label={label} onError={onError} className={className} />
  );
}

export function ResponseFileView({
  name,
  size,
  status,
  onSave,
}: {
  name: string;
  size: string;
  status: "idle" | "loading" | "error";
  onSave(): void;
}) {
  return (
    <MessageAttachmentChip
      name={name}
      meta={status === "error" ? "Couldn't load, try again" : size}
      pending={status === "loading"}
      media={<IconFile />}
      render={
        <button
          type="button"
          aria-label={`Save ${name}`}
          disabled={status === "loading"}
          onClick={onSave}
        />
      }
    />
  );
}

export function ResponseImageView({
  state,
  label,
  name,
  size,
  src,
  onError,
}: {
  state: "loading" | "ready" | "error";
  label: string;
  name: string;
  size: string;
  src?: string;
  onError(): void;
}) {
  if (state === "loading")
    return (
      <Skeleton
        role="img"
        aria-label={`${label} (loading)`}
        className="my-3 block aspect-video w-full max-w-lg"
      />
    );

  if (state === "error")
    return <span className="text-muted-foreground">[Image unavailable: {label}]</span>;

  return (
    <Dialog>
      <DialogTrigger
        render={
          <button
            type="button"
            aria-label={`Open image ${label}`}
            className="my-3 block w-full max-w-lg cursor-zoom-in rounded-control focus-visible:outline-2 focus-visible:outline-ring"
          />
        }
      >
        <img
          src={src}
          alt={label}
          decoding="async"
          draggable={false}
          onError={onError}
          className="aspect-video w-full rounded-control border border-border bg-muted object-scale-down"
        />
      </DialogTrigger>
      <ImageDialogContent title={label} description={`${name} · ${size}`} src={src} />
    </Dialog>
  );
}
