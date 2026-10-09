const units = ["B", "KB", "MB", "GB"];

const decimal = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });

export function formatByteSize(bytes: number): string {
  let index = 0;
  let value = bytes;

  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }

  return `${decimal.format(value)} ${units[index]}`;
}
