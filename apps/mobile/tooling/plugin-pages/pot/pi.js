import { connectToChef } from "@chef/plugin-sdk/pi";

export default function (pi) {
  const chef = connectToChef("pot");

  pi.registerTool({
    name: "stir_pot",
    label: "Stir the pot",
    description: "Stir the pot.",
    parameters: { type: "object", properties: { by: { type: "number" } }, required: ["by"] },
    async execute(_id, { by }) {
      const total = await chef.call("stir", by);

      return { content: [{ type: "text", text: `Stirred ${total} times` }], details: undefined };
    },
  });
}
