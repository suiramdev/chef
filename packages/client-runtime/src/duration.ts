export function formatDuration(seconds: number): string {
  const whole = Math.round(seconds);
  const minutes = Math.floor(whole / 60);
  const padded = (value: number) => String(value).padStart(2, "0");

  if (whole < 60) return `${whole}s`;
  if (minutes < 60) return `${minutes}m ${padded(whole % 60)}s`;

  return `${Math.floor(minutes / 60)}h ${padded(minutes % 60)}m`;
}
