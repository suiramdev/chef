ObjC.import("AppKit");

ObjC.import("stdlib");

const readModes = $([
  $.NSDefaultRunLoopMode,
  $.NSEventTrackingRunLoopMode,
  $.NSModalPanelRunLoopMode,
]);

const iconSize = 18;

const badged = (icon) => {
  const image = $.NSImage.alloc.initWithSize($.NSMakeSize(iconSize, iconSize));
  const circle = (inset) =>
    $.NSBezierPath.bezierPathWithOvalInRect(
      $.NSMakeRect(iconSize - 8 + inset, iconSize - 8 + inset, 8 - 2 * inset, 8 - 2 * inset),
    );

  void image.lockFocus;
  icon.drawInRect($.NSMakeRect(0, 0, iconSize, iconSize));
  $.NSGraphicsContext.currentContext.compositingOperation = $.NSCompositingOperationClear;
  void circle(0).fill;
  $.NSGraphicsContext.currentContext.compositingOperation = $.NSCompositingOperationSourceOver;
  void $.NSColor.blackColor.set;
  void circle(1).fill;
  void image.unlockFocus;
  image.template = true;

  return image;
};

const loadIcon = (iconPath, size) => {
  const icon = $.NSImage.alloc.initWithContentsOfFile(iconPath);
  icon.size = $.NSMakeSize(size, size);
  icon.template = true;

  return icon;
};

globalThis.run = ([iconPath, canRestart, desktopApp, desktopEntry]) => {
  const app = $.NSApplication.sharedApplication;
  app.setActivationPolicy($.NSApplicationActivationPolicyAccessory);

  const workspace = $.NSWorkspace.sharedWorkspace;
  const input = $.NSFileHandle.fileHandleWithStandardInput;
  const icon = loadIcon(iconPath, iconSize);
  const badgedIcon = badged(icon);
  let received = "";
  let work = null;

  const desktopUrl = () => {
    const url = desktopApp
      ? $.NSURL.fileURLWithPath(desktopApp)
      : workspace.URLForApplicationWithBundleIdentifier("com.electron.chef");

    return url.isNil() ? null : url;
  };

  const confirmed = (action) => {
    if (work === null) return true;

    const alert = $.NSAlert.alloc.init;
    alert.messageText = `${action} the Chef daemon?`;
    alert.informativeText = `This stops ${work}.`;
    alert.icon = loadIcon(iconPath, 64);
    alert.addButtonWithTitle(action);
    alert.addButtonWithTitle("Cancel");
    app.activateIgnoringOtherApps(true);

    return alert.runModal === $.NSAlertFirstButtonReturn;
  };

  const stop = (menuItem, action, request, progress) => {
    if (!confirmed(action)) return;

    menuItem.title = progress;
    quit.enabled = false;
    restart.enabled = false;
    stopping = true;
    $.NSFileHandle.fileHandleWithStandardOutput.writeData(
      $(`${request}\n`).dataUsingEncoding($.NSUTF8StringEncoding),
    );
  };

  const show = (status) => {
    work = status.work;
    summary.title = status.summary;
    summary.hidden = false;
    restart.enabled = status.ready && !stopping;
    statusItem.button.image = status.waiting ? badgedIcon : icon;
    statusItem.button.toolTip = `Chef daemon: ${status.summary}`;
    statusItem.button.setAccessibilityLabel(`Chef daemon: ${status.summary}`);
  };

  ObjC.registerSubclass({
    name: "ChefStatusItemTarget",
    methods: {
      "open:": {
        types: ["void", ["id"]],
        implementation: () => {
          const configuration = $.NSWorkspaceOpenConfiguration.configuration;

          if (desktopEntry) configuration.arguments = $([desktopEntry]);
          workspace.openApplicationAtURLConfigurationCompletionHandler(
            desktopUrl(),
            configuration,
            null,
          );
        },
      },
      "restart:": {
        types: ["void", ["id"]],
        implementation: (item) => stop(item, "Restart", "restart", "Restarting…"),
      },
      "quit:": {
        types: ["void", ["id"]],
        implementation: (item) => stop(item, "Quit", "quit", "Quitting…"),
      },
      "received:": {
        types: ["void", ["id"]],
        implementation: (notification) => {
          const data = notification.userInfo.objectForKey($.NSFileHandleNotificationDataItem);

          if (Number(data.length) === 0) $.exit(0);

          received += ObjC.unwrap(
            $.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding),
          );

          const lines = received.split("\n");
          received = lines.pop();

          if (lines.length > 0) show(JSON.parse(lines.at(-1)));
          input.readInBackgroundAndNotifyForModes(readModes);
        },
      },
    },
  });

  const target = $.ChefStatusItemTarget.alloc.init;
  const menu = $.NSMenu.alloc.init;
  menu.autoenablesItems = false;

  const add = (title, action) => {
    const item = menu.addItemWithTitleActionKeyEquivalent(title, action, "");

    item.target = target;

    return item;
  };

  let stopping = false;
  const summary = add("Chef daemon", null);
  summary.enabled = false;
  summary.hidden = true;

  if (desktopUrl()) add("Open Chef", "open:");
  menu.addItem($.NSMenuItem.separatorItem);
  const restart = add("Restart Chef Daemon", "restart:");
  restart.enabled = false;
  restart.hidden = canRestart !== "restart";
  const quit = add("Quit Chef Daemon", "quit:");

  const statusItem = $.NSStatusBar.systemStatusBar.statusItemWithLength($.NSSquareStatusItemLength);
  statusItem.button.image = icon;
  statusItem.button.toolTip = "Chef daemon";
  statusItem.button.setAccessibilityLabel("Chef daemon");
  statusItem.menu = menu;

  $.NSNotificationCenter.defaultCenter.addObserverSelectorNameObject(
    target,
    "received:",
    $.NSFileHandleReadCompletionNotification,
    input,
  );

  input.readInBackgroundAndNotifyForModes(readModes);
  void app.run;
};
