# How Chef works

A tutorial for newcomers, in five steps. You will follow one real request, "let people change the number of servings on a recipe", from the moment you type it to the reviewed diff, then look at the code that made it happen.

| Step                                           | You will learn                                            | You need                    |
| ---------------------------------------------- | --------------------------------------------------------- | --------------------------- |
| [1. Your first mission](1-first-mission.md)    | What Chef does, seen from the app                         | Nothing                     |
| [2. The parts](2-the-parts.md)                 | Which programs run, how they talk, where the code lives   | Step 1                      |
| [3. Inside a mission](3-inside-a-mission.md)   | What happens between your prompt and the agent's answer   | Step 2, and some TypeScript |
| [4. Extending Chef](4-extending-chef.md)       | Agents, skills, connectors, extensions, plug-ins, devices | Step 2                      |
| [5. Your first change](5-your-first-change.md) | How to run Chef from source and change it                 | Step 3                      |

Only want to use Chef? Read step 1, then the [documentation](https://suiramdev.github.io/chef/docs/). Want to contribute? Read them in order.

## The idea in one picture

Chef is a desktop app for working with coding agents on your own projects. The window you see does none of the work. A background program on your computer, the **daemon**, does it.

```mermaid
flowchart LR
  You([You]) <--> Window["Chef window<br/>shows and asks"]
  Window <--> Daemon["Daemon<br/>does the work"]
  Daemon <--> Files["Your Git repositories"]
  Daemon <--> Data[("Chef's data<br/>on your computer")]
  Daemon <--> Model["The AI model<br/>you chose"]
```

Think of a restaurant. The window is the dining room, where you order and see what arrives. The daemon is the kitchen. If you leave the dining room, the kitchen keeps cooking.

## Words you will meet

| Word         | Meaning                                                                                | In our example                                 |
| ------------ | -------------------------------------------------------------------------------------- | ---------------------------------------------- |
| **Project**  | One or more Git repositories you work on together                                      | Cookbook                                       |
| **Mission**  | One piece of work, with its own conversation                                           | "Scale recipes by servings"                    |
| **Agent**    | A teammate with a job, instructions and a model. The code often calls it a `bot`       | Dev                                            |
| **Worktree** | A second folder for the same Git repository, on another branch. It is a feature of Git | Where Dev edits, on `feat/scale-recipes`       |
| **Checkout** | The repository folder you gave Chef                                                    | Your own `cookbook` folder, on `main`          |
| **Thread**   | The stored conversation of a mission, or of a chat with an agent                       | The messages and steps of the mission          |
| **Run**      | The work an agent does to answer a message                                             | From your prompt to Dev's last message         |
| **Event**    | One recorded fact in a thread                                                          | "Dev asked to write `src/scale.ts`"            |
| **Approval** | A question Chef asks you before an agent acts                                          | "Edit file: Allow once?"                       |
| **Snapshot** | The current state the window shows, such as projects, missions and agents              | One project, one mission, waiting for approval |

Next: [1. Your first mission](1-first-mission.md)
