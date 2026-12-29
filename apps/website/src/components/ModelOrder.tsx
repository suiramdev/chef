import anthropic from "../assets/logos/anthropic.svg";
import openai from "../assets/logos/openai.svg";
import openrouter from "../assets/logos/openrouter.svg";
import { ModelOrderView, OrderedModelView } from "./ModelOrderView";

const models = [
  { name: "Claude Opus 5.5", detail: "Anthropic", state: "Used up", logo: anthropic },
  { name: "GPT-6.3 Astra", detail: "OpenAI", state: "In use", logo: openai },
  {
    name: "Claude Sonnet 5.5",
    detail: "OpenRouter · billed per use, asks first",
    state: null,
    logo: openrouter,
  },
];

export function ModelOrder() {
  return (
    <ModelOrderView>
      {models.map(({ name, detail, state, logo }, index) => (
        <OrderedModelView
          key={name}
          order={index + 1}
          name={name}
          detail={detail}
          state={state}
          logo={logo}
        />
      ))}
    </ModelOrderView>
  );
}
