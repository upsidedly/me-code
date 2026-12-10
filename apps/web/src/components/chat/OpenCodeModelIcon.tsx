import { ProviderDriverKind } from "@t3tools/contracts";
import type { ProviderIcon } from "@t3tools/provider-core/client";

import { cn } from "~/lib/utils";
import { ClaudeAI, OpenAI, OpenRouterIcon, type Icon } from "../Icons";
import { providerClients } from "../settings/providerDriverMeta";
import { ProviderPackageIcon } from "./ProviderPackageIcon";
import aionLogo from "./model-logos/aionlabs.svg";
import ai21Logo from "./model-logos/ai21.svg";
import baiduLogo from "./model-logos/baidu-color.svg";
import byteDanceLogo from "./model-logos/bytedance-color.svg";
import cerebrasLogo from "./model-logos/cerebras-color.svg";
import cohereLogo from "./model-logos/cohere-color.svg";
import deepSeekLogo from "./model-logos/deepseek-color.svg";
import elevenLabsLogo from "./model-logos/elevenlabs.svg";
import fireworksLogo from "./model-logos/fireworks-color.svg";
import geminiLogo from "./model-logos/gemini-color.svg";
import hunyuanLogo from "./model-logos/hunyuan-color.svg";
import ibmLogo from "./model-logos/ibm.svg";
import kreaLogo from "./model-logos/krea.svg";
import lingLogo from "./model-logos/ling-color.svg";
import liquidLogo from "./model-logos/liquid.svg";
import metaLogo from "./model-logos/meta-color.svg";
import microsoftLogo from "./model-logos/microsoft-color.svg";
import miniMaxLogo from "./model-logos/minimax-color.svg";
import mistralLogo from "./model-logos/mistral-color.svg";
import moonshotLogo from "./model-logos/moonshot.svg";
import morphLogo from "./model-logos/morph-color.svg";
import nousResearchLogo from "./model-logos/nousresearch.svg";
import novaLogo from "./model-logos/nova-color.svg";
import nvidiaLogo from "./model-logos/nvidia-color.svg";
import perceptronLogo from "./model-logos/perceptron.svg";
import perplexityLogo from "./model-logos/perplexity-color.svg";
import poolsideLogo from "./model-logos/poolside-color.svg";
import qwenLogo from "./model-logos/qwen-color.svg";
import reflectionLogo from "./model-logos/reflection.svg";
import recraftLogo from "./model-logos/recraft.svg";
import rekaLogo from "./model-logos/reka.svg";
import relaceLogo from "./model-logos/relace.svg";
import sakanaLogo from "./model-logos/sakana-color.svg";
import stepFunLogo from "./model-logos/stepfun-color.svg";
import upstageLogo from "./model-logos/upstage-color.svg";
import xiaomiLogo from "./model-logos/xiaomimimo.svg";
import zaiLogo from "./model-logos/zai.svg";
import type { OpenCodeModelBrand } from "./openCodeModelBrand";

type BrandLogo =
  | { icon: Icon }
  | { packageIcon: ProviderIcon }
  | { src: string; monochrome?: true };

const grokIcon = providerClients.get(ProviderDriverKind.make("grok"))?.icon;

const BRAND_LOGOS: Record<OpenCodeModelBrand, BrandLogo | null> = {
  claude: { icon: ClaudeAI },
  openai: { icon: OpenAI },
  gemini: { src: geminiLogo },
  grok: grokIcon ? { packageIcon: grokIcon } : null,
  aion: { src: aionLogo, monochrome: true },
  reflection: { src: reflectionLogo, monochrome: true },
  cohere: { src: cohereLogo },
  deepseek: { src: deepSeekLogo },
  meta: { src: metaLogo },
  minimax: { src: miniMaxLogo },
  mistral: { src: mistralLogo },
  moonshot: { src: moonshotLogo, monochrome: true },
  perplexity: { src: perplexityLogo },
  qwen: { src: qwenLogo },
  zai: { src: zaiLogo, monochrome: true },
  openrouter: { icon: OpenRouterIcon },
  ai21: { src: ai21Logo, monochrome: true },
  baidu: { src: baiduLogo },
  bytedance: { src: byteDanceLogo },
  cerebras: { src: cerebrasLogo, monochrome: true },
  elevenlabs: { src: elevenLabsLogo, monochrome: true },
  fireworks: { src: fireworksLogo },
  hunyuan: { src: hunyuanLogo },
  ibm: { src: ibmLogo, monochrome: true },
  krea: { src: kreaLogo, monochrome: true },
  ling: { src: lingLogo },
  liquid: { src: liquidLogo, monochrome: true },
  microsoft: { src: microsoftLogo },
  morph: { src: morphLogo },
  nousresearch: { src: nousResearchLogo, monochrome: true },
  nova: { src: novaLogo },
  nvidia: { src: nvidiaLogo },
  perceptron: { src: perceptronLogo, monochrome: true },
  poolside: { src: poolsideLogo },
  recraft: { src: recraftLogo, monochrome: true },
  reka: { src: rekaLogo, monochrome: true },
  relace: { src: relaceLogo, monochrome: true },
  sakana: { src: sakanaLogo },
  stepfun: { src: stepFunLogo },
  upstage: { src: upstageLogo },
  xiaomi: { src: xiaomiLogo, monochrome: true },
};

export function OpenCodeModelIcon(props: {
  brand: OpenCodeModelBrand;
  openCodeIcon: ProviderIcon;
  className?: string | undefined;
  indicatorBackground: string;
}) {
  const logo = BRAND_LOGOS[props.brand];
  if (!logo) {
    return (
      <ProviderPackageIcon
        icon={props.openCodeIcon}
        className={cn("size-5 shrink-0", props.className)}
        aria-hidden
      />
    );
  }

  return (
    <span
      aria-hidden
      data-model-brand={props.brand}
      className={cn(
        "relative flex size-5 shrink-0 items-center justify-center text-foreground",
        props.className,
      )}
    >
      {"packageIcon" in logo ? (
        <ProviderPackageIcon icon={logo.packageIcon} className="size-full" />
      ) : "icon" in logo ? (
        <logo.icon className="size-full" />
      ) : logo.monochrome ? (
        <span
          className="size-full bg-current mask-contain mask-center mask-no-repeat"
          style={{ maskImage: `url("${logo.src}")` }}
        />
      ) : (
        <img className="size-full object-contain" src={logo.src} alt="" />
      )}
      <span
        data-opencode-model-badge
        className="pointer-events-none absolute -right-0.5 -bottom-0.5 flex size-2.5 items-center justify-center rounded-full ring-1 ring-border"
        style={{ backgroundColor: props.indicatorBackground }}
      >
        <ProviderPackageIcon icon={props.openCodeIcon} className="size-1.5" />
      </span>
    </span>
  );
}
