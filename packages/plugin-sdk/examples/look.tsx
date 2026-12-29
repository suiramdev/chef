import { definePlugin } from "@usechef/plugin-sdk/app";

export default definePlugin((chef) => {
  chef.globalStyles(`
    :root {
      --surface-1: #faf6ee;
      --surface-2: #fcf9f2;
      --surface-3: #fffcf5;
      --surface-4: #fffcf5;
      --surface-5: #fffcf5;
      --surface-6: #fffcf5;
      --surface-7: #fffcf5;
      --surface-8: #fffcf5;
      --sidebar: #f3ecdf;
      --muted: #f6f0e4;
      --secondary: #eadfcb;
      --foreground: #33291c;
      --muted-foreground: #756853;
      --fluid-accent: #c2632d;
      --radius: 0.375rem;
    }
    .dark {
      --surface-1: #17130f;
      --surface-2: #1d1915;
      --surface-3: #26211b;
      --surface-4: #2b261f;
      --surface-5: #302a23;
      --surface-6: #352f27;
      --surface-7: #3a332b;
      --surface-8: #3f382f;
      --sidebar: #120f0c;
      --muted: #241f19;
      --secondary: #3a332b;
      --foreground: #f2e9db;
      --muted-foreground: #a89a84;
      --fluid-accent: #e58a55;
    }
  `);

  chef.element("desktop:app/NavigationView#MainNavigationView/Link[/drafts]@6d703e", () => ({
    title: "Ideas you haven't started",
  }));
});
