# OS notifications — media

Visuals for the "OS notifications when attention is needed" feature. The native macOS
banner itself can't be screenshotted from the test harness (the test window runs
offscreen and the banner is drawn by the OS), so these show the opt-in control; the
runtime firing is proven by the live end-to-end test `apps/desktop/tests/notifications-live.e2e.ts`.

## Settings toggle (Settings → General)

Off by default, one global per-computer switch:

![Toggle off then on](./settings-toggle.gif)

### Off (default)

![Off](./settings-off.png)

### On

![On](./settings-on.png)

## Live end-to-end proof

`apps/desktop/tests/notifications-live.e2e.ts` drives the real packaged app into an
approval and intercepts what the main process hands to `Notification.prototype.show`:

```
✓ fires when the user is on another page
  NATIVE NOTIFICATION SHOWN: {"title":"Kitchen · Fixture conversation","body":"Needs your approval"}
✓ stays silent while the user is watching the thread (suppressed)
✓ stays silent when the opt-in is off
```
