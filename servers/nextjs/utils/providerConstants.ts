export interface ModelOption {
  value: string;
  label: string;
  description?: string;
  icon?: string;
  size: string;
}

export interface ImageProviderOption {
  value: string;
  label: string;
  description?: string;
  icon?: string;
  requiresApiKey?: boolean;
  apiKeyField?: string;
  apiKeyFieldLabel?: string;
  getApiKeyUrl?: string;
}

export interface LLMProviderOption {
  value: string;
  label: string;
  description?: string;
  model_value?: string;
  model_label?: string;
  url?: string;
  icon?: string;
  getApiKeyUrl?: string;
}

export interface WebSearchProviderOption {
  value: string;
  label: string;
  description: string;
  icon?: string;
  apiKeyField?: string;
  apiKeyLabel?: string;
  urlField?: string;
  urlLabel?: string;
}

export const WEB_SEARCH_PROVIDERS: Record<string, WebSearchProviderOption> = {
  auto: {
    value: "auto",
    label: "Padrão (modelo)",
    description:
      "Usa a busca na web nativa do modelo, quando disponível. Caso contrário, a busca na web permanece desativada até você escolher um provedor externo.",
    icon: "/providers/model-search.svg",
  },
  searxng: {
    value: "searxng",
    label: "SearXNG",
    description: "Use uma instância própria do SearXNG.",
    icon: "/providers/searxng.svg",
    urlField: "SEARXNG_BASE_URL",
    urlLabel: "URL base do SearXNG",
  },
  tavily: {
    value: "tavily",
    label: "Tavily",
    description: "API de busca otimizada para aplicações de IA.",
    icon: "/providers/tavily.png",
    apiKeyField: "TAVILY_API_KEY",
    apiKeyLabel: "Chave de API do Tavily",
  },
  exa: {
    value: "exa",
    label: "Exa",
    description: "Busca na web nativa para IA, com destaques extraídos dos resultados.",
    icon: "/providers/exa.png",
    apiKeyField: "EXA_API_KEY",
    apiKeyLabel: "Chave de API do Exa",
  },
  brave: {
    value: "brave",
    label: "Brave",
    description: "API do Brave Search para resultados de busca na web.",
    icon: "/providers/brave.svg",
    apiKeyField: "BRAVE_SEARCH_API_KEY",
    apiKeyLabel: "Chave de API do Brave Search",
  },
  // serper: {
  //   value: "serper",
  //   label: "Serper",
  //   description: "Google search results via Serper.",
  //   apiKeyField: "SERPER_API_KEY",
  //   apiKeyLabel: "Serper API key",
  // },
};

export const IMAGE_PROVIDERS: Record<string, ImageProviderOption> = {
  pexels: {
    value: "pexels",
    label: "Pexels",
    description: "Plataforma gratuita de fotos e vídeos",
    icon: "/providers/pexel.png",
    requiresApiKey: true,
    apiKeyField: "PEXELS_API_KEY",
    apiKeyFieldLabel: "Chave de API do Pexels",
    getApiKeyUrl: "https://docs.presenton.ai/help/get-api-keys/get-pexels-api-key",
  },
  pixabay: {
    value: "pixabay",
    label: "Pixabay",
    description: "Imagens e vídeos gratuitos",
    icon: "/providers/pixabay.png",
    requiresApiKey: true,
    apiKeyField: "PIXABAY_API_KEY",
    apiKeyFieldLabel: "Chave de API do Pixabay",
    getApiKeyUrl: "https://docs.presenton.ai/help/get-api-keys/get-pixabay-api-key",
  },
  "gpt-image-2": {
    value: "gpt-image-2",
    label: "GPT Image 2",
    description: "Modelo de geração de imagens da OpenAI",
    icon: "/providers/openai.png",
    requiresApiKey: true,
    apiKeyField: "OPENAI_API_KEY",
    apiKeyFieldLabel: "Chave de API do OpenAI",
    getApiKeyUrl: "https://www.google.com/search?q=how+to+get+openai+api+key&ie=UTF-8",
  },
  "gpt-image-2.5-flare": {
    value: "gpt-image-2.5-flare",
    label: "GPT Image 2.5 Flare",
    description: "Modelo rápido de geração de imagens da OpenAI",
    icon: "/providers/openai.png",
    requiresApiKey: true,
    apiKeyField: "OPENAI_API_KEY",
    apiKeyFieldLabel: "Chave de API do OpenAI",
    getApiKeyUrl: "https://platform.openai.com/api-keys",
  },
  "gpt-image-2.5-sunburst": {
    value: "gpt-image-2.5-sunburst",
    label: "GPT Image 2.5 Sunburst",
    description: "Modelo de geração e edição precisa de imagens da OpenAI",
    icon: "/providers/openai.png",
    requiresApiKey: true,
    apiKeyField: "OPENAI_API_KEY",
    apiKeyFieldLabel: "Chave de API do OpenAI",
    getApiKeyUrl: "https://platform.openai.com/api-keys",
  },
  gemini_flash: {
    value: "gemini_flash",
    label: "Gemini Flash",
    description: "Modelo rápido de geração de imagens do Google",
    icon: "/providers/gemini-color.svg",
    requiresApiKey: true,
    apiKeyField: "GOOGLE_API_KEY",
    apiKeyFieldLabel: "Chave de API do Google",
    getApiKeyUrl: "https://www.google.com/search?q=how+to+get+google+AI+studio+api+key&sxsrf=ANbL-n5_hUGaEiG9v6k9VxZWyv0mqO0Jew%3A1776339625724",
  },
  nanobanana_pro: {
    value: "nanobanana_pro",
    label: "NanoBanana Pro",
    description: "Modelo avançado de geração de imagens do Google",
    icon: "/providers/gemini-color.svg",
    requiresApiKey: true,
    apiKeyField: "GOOGLE_API_KEY",
    apiKeyFieldLabel: "Chave de API do Google",
    getApiKeyUrl: "https://www.google.com/search?q=how+to+get+google+AI+studio+api+key&sxsrf=ANbL-n5_hUGaEiG9v6k9VxZWyv0mqO0Jew%3A1776339625724",
  },
  comfyui: {
    value: "comfyui",
    label: "ComfyUI",
    description: "Use seu servidor ComfyUI local com workflows personalizados",
    icon: "/providers/comfyui-color.svg",
    requiresApiKey: false,
    apiKeyField: "COMFYUI_URL",
    apiKeyFieldLabel: "URL do servidor ComfyUI",
  },
  open_webui: {
    value: "open_webui",
    label: "Open WebUI",
    description: "Use seu servidor Open WebUI para gerar imagens",
    icon: "/providers/open-webui.png",
    requiresApiKey: false,
    apiKeyField: "OPEN_WEBUI_IMAGE_URL",
    apiKeyFieldLabel: "URL do Open WebUI",
  },
  openai_compatible: {
    value: "openai_compatible",
    label: "Personalizado",
    description:
      "Endpoint /v1/images compatível com OpenAI (LiteLLM, Azure, vLLM etc.)",
    icon: "/providers/custom.svg",
    requiresApiKey: false,
    apiKeyField: "OPENAI_COMPAT_IMAGE_BASE_URL",
    apiKeyFieldLabel: "URL base compatível com OpenAI",
  },
};

export const LLM_PROVIDERS: Record<string, LLMProviderOption> = {
  presenton: {
    value: "presenton",
    label: "Presenton",
    description: "Gere com sua conta conectada do Presenton Cloud",
    icon: "/providers/presenton.png",
  },
  codex: {
    value: "codex",
    label: "ChatGPT",
    description: "ChatGPT Plus/Pro via OAuth",
    icon: "/providers/openai.png",
  },
  openai: {
    value: "openai",
    label: "OpenAI",
    description: "Modelo mais recente de geração de texto da OpenAI",
    url: "https://api.openai.com/v1",
    icon: "/providers/openai.png",
    getApiKeyUrl: "https://www.google.com/search?q=how+to+get+openai+api+key&ie=UTF-8",
  },
  deepseek: {
    value: "deepseek",
    label: "DeepSeek",
    description: "Modelos do DeepSeek via API do DeepSeek",
    url: "https://api.deepseek.com/v1",
    icon: "/providers/deepseek-color.svg",
    getApiKeyUrl: "https://platform.deepseek.com/api_keys",
  },
  google: {
    value: "google",
    label: "Google",
    description: "Principal modelo de geração de texto do Google",
    url: "https://api.google.com/v1",
    icon: "/providers/gemini-color.svg",
    getApiKeyUrl: "https://www.google.com/search?q=how+to+get+google+AI+studio+api+key&sxsrf=ANbL-n5_hUGaEiG9v6k9VxZWyv0mqO0Jew%3A1776339625724",
  },
  vertex: {
    value: "vertex",
    label: "Vertex AI",
    description: "Modelos do Google Vertex AI",
    icon: "/providers/vertexai-color.svg",
    getApiKeyUrl: "https://www.google.com/search?q=how+to+get+vertex+ai+api+key",
  },
  azure: {
    value: "azure",
    label: "Azure OpenAI",
    description: "Implantações do OpenAI hospedadas no Azure",
    icon: "/providers/azure-color.svg",
    getApiKeyUrl: "https://www.google.com/search?q=azure+openai+api+key",
  },
  bedrock: {
    value: "bedrock",
    label: "Amazon Bedrock",
    description: "Modelos de base do AWS Bedrock",
    icon: "/providers/bedrock-color.svg",
  },
  openrouter: {
    value: "openrouter",
    label: "OpenRouter",
    description: "Vários modelos pela API compatível com OpenAI do OpenRouter",
    url: "https://openrouter.ai/api/v1",
    icon: "/providers/openrouter-color.svg",
    getApiKeyUrl: "https://openrouter.ai/keys",
  },
  cerebras: {
    value: "cerebras",
    label: "Cerebras",
    description: "Cerebras Cloud via API compatível com OpenAI",
    url: "https://api.cerebras.ai/v1",
    icon: "/providers/cerebras-color.svg",
    getApiKeyUrl: "https://inference-docs.cerebras.ai",
  },
  litellm: {
    value: "litellm",
    label: "LiteLLM",
    description: "Proxy ou gateway LiteLLM compatível com OpenAI",
    icon: "/providers/litellm-logo.svg",
  },
  fireworks: {
    value: "fireworks",
    label: "Fireworks",
    description: "Fireworks AI via API compatível com OpenAI",
    url: "https://api.fireworks.ai/inference/v1",
    icon: "/providers/fireworks-color.svg",
    getApiKeyUrl: "https://fireworks.ai/account/api-keys",
  },
  together: {
    value: "together",
    label: "Together AI",
    description: "Together AI via API compatível com OpenAI",
    url: "https://api.together.ai/v1",
    icon: "/providers/together-color.svg",
    getApiKeyUrl: "https://api.together.xyz/settings/api-keys",
  },
  lmstudio: {
    value: "lmstudio",
    label: "LM Studio",
    description: "Servidor local do LM Studio compatível com OpenAI",
    url: "http://localhost:1234/v1",
    icon: "/providers/lm-studio.svg",
  },
  anthropic: {
    value: "anthropic",
    label: "Anthropic",
    description: "Modelos Claude do Anthropic",
    url: "https://api.anthropic.com/v1",
    icon: "/providers/claude-color.svg",
    getApiKeyUrl: "https://www.google.com/search?q=how+to+get+anthropic+api+key&sxsrf=ANbL-n7lsueZQ88L56HhqC1ch2PGD0rbNQ%3A1776339632265",
  },
  ollama: {
    value: "ollama",
    label: "Ollama",
    description: "Principal modelo de geração de texto do Ollama",
    icon: "/providers/ollama.svg",
  },
  custom: {
    value: "custom",
    label: "Personalizado",
    description: "LLM compatível com OpenAI",
    icon: "/providers/custom.svg",
  },

};

export const GPT_IMAGE_2_QUALITY_OPTIONS = [
  {
    label: "Baixa",
    value: "low",
    description: "Mais rápida e econômica",
  },
  {
    label: "Média",
    value: "medium",
    description: "Equilíbrio entre qualidade e velocidade",
  },
  {
    label: "Alta",
    value: "high",
    description: "Melhor qualidade, com geração mais demorada",
  },
];

export const GPT_IMAGE_2_5_QUALITY_OPTIONS = [
  ...GPT_IMAGE_2_QUALITY_OPTIONS,
  { label: "Muito alta", value: "xhigh", description: "Mais detalhes, com geração mais demorada" },
  { label: "Máxima", value: "max", description: "Maior qualidade de renderização" },
  { label: "Automática", value: "auto", description: "Deixe o modelo escolher a qualidade" },
];

export const DEFAULT_OPENAI_IMAGE_PROVIDER = "gpt-image-2.5-flare";

export const isGPTImage25Provider = (provider?: string): boolean =>
  provider === "gpt-image-2.5-flare" || provider === "gpt-image-2.5-sunburst";
