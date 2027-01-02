import { playSound } from "./sound";

export async function writeClipboard(text: string): Promise<void> {
  await navigator.clipboard.writeText(text);
  playSound("copy");
}
