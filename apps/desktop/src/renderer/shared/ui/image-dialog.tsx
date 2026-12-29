import {
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@chef/ui/components/dialog";

export function ImageDialogContent({
  title,
  description,
  src,
}: {
  title: string;
  description: string;
  src: string | undefined;
}) {
  return (
    <DialogContent className="sm:max-w-5xl">
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>
      <img
        src={src}
        alt={title}
        className="mx-auto max-h-160 max-w-full rounded-lg object-contain"
      />
    </DialogContent>
  );
}
