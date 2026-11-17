// SAFETY: replaces @openuidev/devtools in the renderer bundle; in development @openuidev/react-lang auto-mounts that widget, which downloads and runs its script from a CDN, and the renderer must never run remote code.
export function OpenUIDevtools() {
  return null;
}
