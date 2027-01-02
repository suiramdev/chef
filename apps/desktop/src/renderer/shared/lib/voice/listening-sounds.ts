const hum = /^(?:m+h*m*|u+h+|h+u+h+|h+m+|e+r+m*|e+u+h*|a+h+|o+h+|ha+|he+h*|h|m)$/;

const wordsIn = (list: string) => new Set(list.split(" "));

const acknowledgements = wordsIn(
  "yeah yep yup yes ya ok okay right sure cool nice great good alright true exactly totally indeed interesting wow gotcha ouais oui daccord accord voilà bien super exact exactement parfait ja jo jep genau klar gut stimmt richtig sí si vale claro bueno exacto perfecto sì va bene certo esatto capito sim certo claro tá beleza isso goed precies juist oké jag visst precis bra tak dobrze jasne да ага угу так ясно понятно хорошо точно добре はい うん ええ そう そうそう なるほど へえ 네 예 응 음 그래 맞아 嗯 嗯嗯 对 对对 好 好的 是 是的 哦 啊 हाँ हां जी अच्छा ठीक نعم أجل طيب تمام",
);

const acknowledgingPhrases = new Set([
  "i see",
  "got it",
  "makes sense",
  "of course",
  "all right",
  "go on",
  "keep going",
  "je vois",
  "bien sûr",
  "ça marche",
  "d accord",
  "très bien",
  "alles klar",
  "ach so",
  "sehr gut",
  "ya veo",
  "de acuerdo",
  "muy bien",
  "ho capito",
  "va bene",
  "d accordo",
  "estou a ver",
  "tá bom",
  "ik snap het",
]);

const commands = wordsIn(
  "no nope wait stop hold hey pause cancel quiet enough actually sorry but non attends attendez arrête arrêtez stopp pardon mais nein halt warte moment aber espera para basta pero alto aspetta ferma fermati ma não pare nee wacht vänta nej poczekaj nie нет стой подожди стоп ні зачекай 待って 違う 止めて 잠깐 아니 멈춰 等等 不 不是 停 停下 रुको नहीं لا انتظر توقف",
);

export const wordsOf = (text: string) => text.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];

export const isCommand = (text: string) => wordsOf(text).some((word) => commands.has(word));

export const isHum = (text: string) => {
  const words = wordsOf(text);

  return words.length > 0 && words.every((word) => hum.test(word));
};

export function isAcknowledgement(text: string): boolean {
  const words = wordsOf(text);

  if (words.length === 0 || words.length > 4) return false;
  if (acknowledgingPhrases.has(words.join(" "))) return true;

  return words.every((word) => hum.test(word) || acknowledgements.has(word));
}
