import { getDisplayModelName, type ModelEsque } from "./providerIconUtils";

const BRANDS = [
  ["claude", /^(anthropic|claude)$/, /^claude\b/],
  ["openai", /^openai$/, /^(gpt\b|chatgpt\b|codex\b|o[134](?:\b|$))/],
  ["gemini", /^(google|google-vertex|google-ai-studio)$/, /^(gemini|gemma)\b/],
  ["grok", /^(x-ai|xai)$/, /^grok\b/],
  ["aion", /^(aion-labs|aionlabs)$/, /^aion\b/],
  ["reflection", /^reflection$/, /^beam\b/],
  ["deepseek", /^deepseek$/, /^deepseek\b/],
  ["qwen", /^(qwen|alibaba|alibaba-cn|dashscope)$/, /^qwen\d*\b/],
  ["mistral", /^(mistral|mistralai)$/, /^(mistral|mixtral|codestral|devstral|ministral)\b/],
  ["meta", /^(meta|meta-llama)$/, /^llama\d*\b/],
  ["moonshot", /^(moonshot|moonshotai|moonshotai-cn)$/, /^(kimi|moonshot)\b/],
  ["zai", /^(z-ai|zai|zai-coding-plan|zhipuai|zhipuai-coding-plan)$/, /^glm\d*\b/],
  ["minimax", /^(minimax|minimax-cn)$/, /^minimax\b/],
  ["cohere", /^cohere$/, /^(cohere\b|command[- ](?:a|r)\b)/],
  ["perplexity", /^perplexity$/, /^(perplexity|sonar)\b/],
  ["openrouter", /^openrouter$/, /^openrouter\b/],
  ["ai21", /^ai21$/, /^jamba\b/],
  ["baidu", /^(baidu|baidu-cloud|baidu-qianfan)$/, /^ernie\b/],
  ["bytedance", /^(bytedance|bytedance-seed|volcengine)$/, /^(seed|doubao)[- ]?\d/],
  ["cerebras", /^cerebras$/, /^cerebras\b/],
  ["elevenlabs", /^elevenlabs$/, /^eleven(?:labs|[- ]v\d)\b/],
  ["fireworks", /^fireworks$/, /^firefunction\b/],
  ["hunyuan", /^(tencent|hunyuan)$/, /^(hunyuan\b|hy[- ]?\d)/],
  ["ibm", /^(ibm|ibm-granite)$/, /^granite\b/],
  ["krea", /^krea$/, /^krea\b/],
  ["ling", /^(inclusionai|inclusion-ai)$/, /^(ling|ring|ming)[- ]?(?:\d|flash\b|mini\b)/],
  ["liquid", /^(liquid|liquid-ai)$/, /^(lfm\d*\b|liquid\b)/],
  ["microsoft", /^microsoft$/, /^phi[- ]?\d/],
  ["morph", /^morph$/, /^morph[- ]v?\d/],
  ["nousresearch", /^(nousresearch|nous-research)$/, /^hermes[- ]?\d/],
  ["nova", /^(amazon|amazon-nova)$/, /^nova[- ](?:\d|lite\b|micro\b|pro\b|premier\b)/],
  ["nvidia", /^nvidia$/, /^(nemotron\b|nvidia\b)/],
  ["perceptron", /^perceptron$/, /^perceptron\b/],
  ["poolside", /^poolside$/, /^poolside\b/],
  ["recraft", /^recraft$/, /^recraft\b/],
  ["reka", /^(reka|rekaai)$/, /^reka\b/],
  ["relace", /^relace$/, /^relace\b/],
  ["sakana", /^(sakana|sakana-ai)$/, /^sakana\b/],
  ["stepfun", /^(stepfun|stepfun-ai)$/, /^step[- ]?\d/],
  ["upstage", /^upstage$/, /^solar\b/],
  ["xiaomi", /^(xiaomi|xiaomi-mimo|xiaomimimo)$/, /^mimo\b/],
] as const;

export type OpenCodeModelBrand = (typeof BRANDS)[number][0];

export function resolveOpenCodeModelBrand(
  model: Pick<ModelEsque, "slug" | "name" | "subProvider">,
) {
  const [provider, ...modelPath] = model.slug.toLowerCase().split("/");
  const modelId = modelPath.at(-1) ?? provider ?? "";
  // A hosted model can have its own maker namespace inside the OpenCode provider namespace.
  const maker = modelPath.length > 1 ? modelPath[0]?.replace(/^~/, "") : undefined;
  const bedrockId = modelId.replace(/^(?:us|eu|apac|global)\./, "");
  const bedrockMaker = provider === "amazon-bedrock" ? bedrockId.split(".")[0] : undefined;
  const name = getDisplayModelName(model).toLowerCase();
  return (
    BRANDS.find(([, id]) => id.test(maker ?? bedrockMaker ?? ""))?.[0] ??
    BRANDS.find(([, , family]) => family.test(modelId) || family.test(name))?.[0] ??
    (provider === "openrouter"
      ? modelId === "auto"
        ? "openrouter"
        : undefined
      : BRANDS.find(([, id]) => id.test(provider ?? ""))?.[0])
  );
}
