import { ComposerRecording } from "./ComposerRecording";
import { Connectors } from "./Connectors";
import { EffortExamples } from "./EffortExamples";
import { Examples } from "./Examples";
import { Facts } from "./Facts";
import { Feature, Features } from "./Features";
import { Footer } from "./Footer";
import { Header } from "./Header";
import { Hero } from "./Hero";
import { ModelOrder } from "./ModelOrder";
import { Roles } from "./Roles";

const plugins = [
  { name: "Mission board", detail: "Your missions in columns, by what they need from you." },
  { name: "Decision log", detail: "Agents record what you decide, and look it up later." },
  { name: "House rules", detail: "Stops commits that break your team’s rules." },
];

const skills = [
  { name: "Internal comms", detail: "Status reports, updates and FAQs." },
  { name: "Theme factory", detail: "One theme across a page or a deck." },
  { name: "Web app testing", detail: "Click through a local app and take screenshots." },
];

const onYourMachine = [
  {
    name: "Your data stays put",
    detail: "Projects, missions and credentials are stored on your computer, in a local database.",
  },
  {
    name: "Close the window",
    detail: "Agents and terminals keep running in the background.",
  },
  {
    name: "Or on your server",
    detail: "Install Chef’s daemon on a Linux server, then choose where each mission runs.",
  },
  {
    name: "Your coding agents",
    detail:
      "Chef runs the Claude Code, Codex, OpenCode or Antigravity on your computer, with the plan or API key you already use.",
  },
  {
    name: "Open source, AGPL-3.0",
    detail:
      "Read the code, change it and share it. If you share a changed version, share its code under the same license.",
  },
];

export function LandingPage() {
  return (
    <>
      <Header />
      <main>
        <Hero />
        <Features
          title="The prep is done for you"
          lead="Chef takes care of the small decisions around your agents, before and during the work."
        >
          <Feature
            title="Say it roughly"
            text="Rephrase turns a quick note into a clear request. It keeps your files and mentions, and reads the screenshots you attach."
          >
            <ComposerRecording />
          </Feature>
          <Feature
            title="It knows how hard to think"
            text="With Auto effort, a small, fast model reads your request first and decides how much thinking it deserves. If the work gets harder, Auto can raise it."
          >
            <EffortExamples />
          </Feature>
          <Feature
            title="When one model runs out, the next steps in"
            text="Put your models and accounts in order. When a quota runs out, Chef moves to the next one, and asks before it spends on a key billed per use."
          >
            <ModelOrder />
          </Feature>
        </Features>
        <Roles />
        <Features
          title="Add what you need"
          lead="The Marketplace is inside the app, so a new tool is ready for your agents in the same place."
        >
          <Feature
            title="Connectors"
            text="Agents read and update the tools your team already uses. You can also add any MCP server."
          >
            <Connectors />
          </Feature>
          <Feature
            title="Plug-ins"
            text="New pages, tools and rules for Chef and your agents. Get one from the Marketplace, npm, Git or a folder."
          >
            <Examples examples={plugins} />
          </Feature>
          <Feature
            title="Skills"
            text="Ways of working that agents load when a task calls for them. Write your own, or start with these."
          >
            <Examples examples={skills} />
          </Feature>
        </Features>
        <Facts title="It runs on your machine" facts={onYourMachine} />
      </main>
      <Footer />
    </>
  );
}
