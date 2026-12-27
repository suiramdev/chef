import { extname } from "node:path";

interface FileMedia {
  readonly kind: "image" | "audio" | "video";
  readonly mediaType: string;
}

const mediaTypes: ReadonlyMap<string, FileMedia> = new Map([
  [".png", { kind: "image", mediaType: "image/png" }],
  [".apng", { kind: "image", mediaType: "image/apng" }],
  [".jpg", { kind: "image", mediaType: "image/jpeg" }],
  [".jpeg", { kind: "image", mediaType: "image/jpeg" }],
  [".gif", { kind: "image", mediaType: "image/gif" }],
  [".webp", { kind: "image", mediaType: "image/webp" }],
  [".avif", { kind: "image", mediaType: "image/avif" }],
  [".svg", { kind: "image", mediaType: "image/svg+xml" }],
  [".ico", { kind: "image", mediaType: "image/x-icon" }],
  [".bmp", { kind: "image", mediaType: "image/bmp" }],
  [".mp3", { kind: "audio", mediaType: "audio/mpeg" }],
  [".wav", { kind: "audio", mediaType: "audio/wav" }],
  [".ogg", { kind: "audio", mediaType: "audio/ogg" }],
  [".flac", { kind: "audio", mediaType: "audio/flac" }],
  [".m4a", { kind: "audio", mediaType: "audio/mp4" }],
  [".mp4", { kind: "video", mediaType: "video/mp4" }],
  [".m4v", { kind: "video", mediaType: "video/mp4" }],
  [".mov", { kind: "video", mediaType: "video/mp4" }],
  [".webm", { kind: "video", mediaType: "video/webm" }],
]);

export const fileMedia = (path: string): FileMedia | undefined =>
  mediaTypes.get(extname(path).toLowerCase());
