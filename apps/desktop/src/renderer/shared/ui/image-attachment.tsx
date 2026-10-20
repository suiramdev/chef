import { IconCrossMedium } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCrossMedium";
import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentMedia,
  AttachmentTrigger,
} from "@chef/ui/components/attachment";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@chef/ui/components/dialog";

import { formatByteSize } from "../lib/format-bytes";

type ImageAttachmentRemoval =
  | { onRemove: () => void; removeLabel: string }
  | { onRemove?: undefined; removeLabel?: undefined };

export function ImageAttachment({
  name,
  src,
  size,
  pending = false,
  onError,
  onRemove,
  removeLabel,
}: {
  name: string;
  src: string;
  size: number;
  pending?: boolean;
  onError?: () => void;
} & ImageAttachmentRemoval) {
  return (
    <Dialog>
      <Attachment
        aria-busy={pending || undefined}
        state={pending ? "uploading" : "done"}
        size="xs"
        orientation="vertical"
        className="w-16"
      >
        <AttachmentMedia variant="image">
          <img src={src} alt="" decoding="async" draggable={false} onError={onError} />
        </AttachmentMedia>
        <DialogTrigger render={<AttachmentTrigger aria-label={`Open image ${name}`} />} />
        {onRemove && (
          <AttachmentActions className="group-data-[orientation=vertical]/attachment:top-1 group-data-[orientation=vertical]/attachment:right-1">
            <AttachmentAction variant="secondary" aria-label={removeLabel} onClick={onRemove}>
              <IconCrossMedium aria-hidden="true" />
            </AttachmentAction>
          </AttachmentActions>
        )}
      </Attachment>
      <DialogContent className="sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>{name}</DialogTitle>
          <DialogDescription>{formatByteSize(size)}</DialogDescription>
        </DialogHeader>
        <img src={src} alt={name} className="max-h-96 w-full rounded-lg object-contain" />
      </DialogContent>
    </Dialog>
  );
}
