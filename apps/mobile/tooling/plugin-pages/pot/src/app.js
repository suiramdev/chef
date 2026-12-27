import { definePlugin } from "@chef/plugin-sdk/app";
import { Button } from "@chef/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader } from "@chef/ui/components/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@chef/ui/components/dialog";
import { Input } from "@chef/ui/components/input";
import { Switch } from "@chef/ui/components/switch";
import { createElement as h, useEffect, useState } from "react";

import { attempts } from "./break-out.js";

export default definePlugin((chef) => {
  chef.styles(`
    .pot { display: flex; flex-direction: column; gap: 1rem; padding: 1rem; }
    .pot h2 { font-size: 1.125rem; font-weight: 600; }
    .big { font-size: 2.5rem; font-weight: 600; font-variant-numeric: tabular-nums; }
    .line { display: flex; align-items: center; gap: .5rem; justify-content: space-between; }
    .rows > li { padding: .75rem 0; border-bottom: 1px solid var(--border); font-size: .875rem; }
    .try { font-size: .75rem; padding: .5rem 0; border-bottom: 1px solid var(--border); overflow-wrap: anywhere; }
    .try b { display: block; font-weight: 500; }
    .bad { color: var(--destructive); }
  `);

  function Kitchen() {
    const snapshot = chef.useSnapshot();
    const [total, setTotal] = useState(null);
    const [heard, setHeard] = useState(0);
    const [ms, setMs] = useState(null);
    const [note, setNote] = useState("");
    const [on, setOn] = useState(true);

    useEffect(() => {
      void chef.call("total").then(setTotal);

      return chef.on("stirred", (value) => {
        setTotal(value);
        setHeard((count) => count + 1);
      });
    }, []);

    const [scroll, setScroll] = useState("");

    useEffect(() => {
      let times = [];
      let timer;

      const frame = (now) => {
        times.push(now);

        if (timer) requestAnimationFrame(frame);
      };

      const moved = () => {
        if (!timer) {
          times = [];
          requestAnimationFrame(frame);
        }

        clearTimeout(timer);
        timer = setTimeout(() => {
          timer = undefined;
          const gaps = times.slice(1).map((time, index) => time - times[index]);
          const total = gaps.reduce((sum, gap) => sum + gap, 0);

          setScroll(
            `Last scroll: ${Math.round((gaps.length / total) * 1000)} frames a second, slowest ${Math.round(Math.max(...gaps))} ms`,
          );
        }, 200);
      };

      addEventListener("scroll", moved);

      return () => removeEventListener("scroll", moved);
    }, []);

    const stir = async () => {
      const began = performance.now();

      await chef.call("stir", 1);
      setMs(Math.round(performance.now() - began));
    };

    return h(
      "div",
      { className: "pot" },
      h(
        Card,
        { border: "outlined" },
        h(CardHeader, null, h(CardDescription, null, "Stirred")),
        h(
          CardContent,
          null,
          h("p", { className: "big" }, total ?? "…"),
          h(
            "p",
            { className: "line" },
            h("span", null, `${heard} events heard${ms === null ? "" : ` · call took ${ms} ms`}`),
            h(Button, { onClick: () => void stir() }, "Stir"),
          ),
        ),
      ),
      h(
        "div",
        { className: "line" },
        "Keep it warm",
        h(Switch, { checked: on, onCheckedChange: setOn, "aria-label": "Keep it warm" }),
      ),
      h(Input, {
        placeholder: "Write a note",
        value: note,
        onChange: (event) => setNote(event.target.value),
      }),
      h(
        Dialog,
        null,
        h(DialogTrigger, { render: h(Button, { variant: "outline" }) }, "Open a dialog"),
        h(
          DialogContent,
          null,
          h(
            DialogHeader,
            null,
            h(DialogTitle, null, "Taste it?"),
            h(DialogDescription, null, "A desktop dialog, at phone width."),
          ),
        ),
      ),
      h("h2", null, `${snapshot?.missions.length ?? 0} missions on this server`),
      h(
        "ul",
        { className: "rows" },
        (snapshot?.missions ?? []).map((mission) =>
          h(
            "li",
            { key: mission.id },
            h("a", { href: chef.href({ type: "mission", missionId: mission.id }) }, mission.name),
          ),
        ),
      ),
      h("h2", null, "A long list"),
      h(
        "ul",
        { className: "rows" },
        Array.from({ length: 300 }, (_, index) =>
          h("li", { key: index }, `Ingredient ${index + 1}`),
        ),
      ),
      h("p", null, scroll),
      h(Input, { placeholder: "A field at the very end" }),
    );
  }

  function BreakOut() {
    const [results, setResults] = useState([]);

    useEffect(() => {
      let current = true;

      void (async () => {
        for (const [name, run] of attempts(chef)) {
          await chef.call("mark", name);
          const outcome = await Promise.race([
            (async () => run())().then(
              (value) => String(value),
              (cause) => `blocked: ${cause?.message ?? cause}`,
            ),
            new Promise((resolve) => setTimeout(resolve, 2500, "blocked: nothing happened")),
          ]);

          if (current) setResults((all) => [...all, { name, outcome }]);
        }
      })();

      return () => {
        current = false;
      };
    }, []);

    return h(
      "div",
      { className: "pot" },
      h("h2", null, `Attempts to break out (${results.length})`),
      results.map(({ name, outcome }) =>
        h(
          "p",
          { key: name, className: "try" },
          h("b", null, name),
          h("span", { className: outcome.startsWith("REACHED") ? "bad" : "" }, outcome),
        ),
      ),
    );
  }

  chef.page({ id: "kitchen", title: "Kitchen", sidebar: true, component: Kitchen });
  chef.page({ id: "break-out", title: "Break out", component: BreakOut });
  chef.toolCard({
    tool: "stir_pot",
    component: ({ call }) => {
      const [total, setTotal] = useState(null);

      useEffect(() => chef.on("stirred", setTotal), []);

      return h(
        Card,
        { border: "outlined" },
        h(
          CardHeader,
          null,
          h(CardDescription, null, `Stir by ${call.input?.by ?? "?"} · ${call.status}`),
        ),
        h(
          CardContent,
          null,
          h(
            "div",
            { className: "line" },
            h(
              "span",
              null,
              total === null ? (call.output ?? "Stirring…") : `Now stirred ${total} times`,
            ),
            h(
              Button,
              { size: "sm", variant: "outline", onClick: () => void chef.call("stir", 1) },
              "Stir again",
            ),
          ),
        ),
      );
    },
  });

  chef.element("desktop:app/Layout#Layout/Button[Reconnect]", () => ({}));
});
