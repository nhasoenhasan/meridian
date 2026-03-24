/**
 * Kimi API Client using native fetch
 * Compatible with Kimi Code API format
 */

const KIMI_CODE_BASE_URL = "https://api.kimi.com/coding/v1";
const DEFAULT_MODEL = "kimi-for-coding";

class KimiClient {
  constructor(apiKey) {
    this.apiKey = apiKey;
    this.baseURL = KIMI_CODE_BASE_URL;
  }

  async chatCompletionsCreate({
    model,
    messages,
    tools = null,
    tool_choice = null,
    temperature = 0.7,
    max_tokens = 4096,
  }) {
    const body = {
      model: model || DEFAULT_MODEL,
      messages,
      temperature,
      max_tokens,
    };

    if (tools && tools.length > 0) {
      body.tools = tools;
      body.tool_choice = tool_choice || "auto";
    }

    const response = await fetch(`${this.baseURL}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(
        `Kimi API error: ${response.status} ${error.error?.message || response.statusText}`
      );
    }

    return await response.json();
  }
}

// Create singleton instance
let kimiClient = null;

export function getKimiClient() {
  if (!kimiClient) {
    // Use KIMI_API_KEY for Kimi Code API
    const apiKey = process.env.KIMI_API_KEY;
    if (!apiKey) {
      throw new Error("KIMI_API_KEY not set in environment");
    }
    kimiClient = new KimiClient(apiKey);
  }
  return kimiClient;
}

export { KimiClient };
