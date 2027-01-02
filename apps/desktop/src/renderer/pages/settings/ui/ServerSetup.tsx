import { Button } from "@chef/ui/components/button";
import {
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@chef/ui/components/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@chef/ui/components/tabs";

import { CommandLine, Mono } from "./device-parts";

type Step = { readonly title: string; readonly command: string };

const install: ReadonlyArray<Step> = [
  {
    title: "Install Chef",
    command: `export CHEF_DAEMON_DOWNLOAD_URL=https://github.com/suiramdev/chef/releases/latest/download
curl -fsSL "$CHEF_DAEMON_DOWNLOAD_URL/install.sh" | sh`,
  },
  {
    title: "Start it now and at every boot",
    command: "chef-daemon install-service --listen 127.0.0.1:7420",
  },
];

const tailscale: ReadonlyArray<Step> = [
  ...install,
  { title: "Give it a private https address", command: "tailscale serve --bg 7420" },
  {
    title: "Get the link, with the address step 3 printed",
    command: "chef-daemon pair --url https://<server>.<tailnet>.ts.net",
  },
];

const domain: ReadonlyArray<Step> = [
  ...install,
  {
    title: "Send your domain to it, here with Caddy",
    command: `chef.example.com {
	reverse_proxy 127.0.0.1:7420
}`,
  },
  {
    title: "Get the link, with your domain",
    command: "chef-daemon pair --url https://chef.example.com",
  },
];

function Steps({ steps }: { steps: ReadonlyArray<Step> }) {
  return (
    <ol className="flex flex-col gap-4 pt-2">
      {steps.map(({ title, command }, index) => (
        <li key={title} className="flex flex-col gap-1.5">
          <span className="text-body weight-semibold">
            {index + 1}. {title}
          </span>
          <CommandLine label={`step ${index + 1}`} command={command} />
        </li>
      ))}
    </ol>
  );
}

export function ServerSetup({ onBack, onDone }: { onBack(): void; onDone(): void }) {
  return (
    <>
      <DialogHeader>
        <DialogTitle>Set up a new server</DialogTitle>
        <DialogDescription>
          For Linux, or a Mac with Apple silicon. Run these on the server, as the user who will run
          Chef.
        </DialogDescription>
      </DialogHeader>
      <Tabs defaultValue="tailscale" className="min-w-0">
        <TabsList aria-label="How this computer reaches the server" className="w-full">
          <TabsTrigger value="tailscale" className="flex-1">
            Tailscale
          </TabsTrigger>
          <TabsTrigger value="domain" className="flex-1">
            Your own domain
          </TabsTrigger>
        </TabsList>
        <TabsContent value="tailscale">
          <Steps steps={tailscale} />
        </TabsContent>
        <TabsContent value="domain">
          <Steps steps={domain} />
        </TabsContent>
      </Tabs>
      <p className="text-caption text-muted-foreground">
        If the server doesn't find <Mono>chef-daemon</Mono>, add <Mono>~/.local/bin</Mono> to its
        PATH.
      </p>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onBack}>
          Back
        </Button>
        <Button type="button" onClick={onDone}>
          I have the link
        </Button>
      </DialogFooter>
    </>
  );
}
