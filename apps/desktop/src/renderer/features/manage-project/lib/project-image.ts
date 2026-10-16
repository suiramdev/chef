import { ProjectImage } from "@chef/domain";
import { Schema } from "effect";

const imageSize = 256;
const sourceByteLimit = 20 * 1024 * 1024;
const isProjectImage = Schema.is(ProjectImage);

function loadImage(file: File): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  const image = new Image();
  image.src = url;

  return image
    .decode()
    .then(
      () => image,
      () => {
        throw new Error("This image can't be read. Choose a PNG, JPEG, WebP or SVG file.");
      },
    )
    .finally(() => URL.revokeObjectURL(url));
}

export async function projectImageFromFile(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("Choose an image file.");
  if (file.size > sourceByteLimit) throw new Error("Choose an image smaller than 20 MB.");

  const image = await loadImage(file);
  const side = Math.min(image.naturalWidth, image.naturalHeight);

  if (side === 0) throw new Error("This image is empty. Choose another file.");

  const canvas = document.createElement("canvas");
  canvas.width = imageSize;
  canvas.height = imageSize;
  canvas
    .getContext("2d")
    ?.drawImage(
      image,
      (image.naturalWidth - side) / 2,
      (image.naturalHeight - side) / 2,
      side,
      side,
      0,
      0,
      imageSize,
      imageSize,
    );

  for (const quality of [0.9, 0.7, 0.5]) {
    const encoded = canvas.toDataURL("image/webp", quality);

    if (isProjectImage(encoded)) return encoded;
  }

  throw new Error("This image is too detailed to store. Choose a simpler image.");
}
