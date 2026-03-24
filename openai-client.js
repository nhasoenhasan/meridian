/**
 * OpenAI API Client
 * Compatible with OpenAI API format
 */

const OPENAI_BASE_URL = "https://api.openai.com/v1";
const DEFAULT_MODEL = "gpt-5.4-mini";

class OpenAIClient {
  constructor(apiKey) {
    this.apiKey = apiKey;
    this.baseURL = OPENAI_BASE_URL;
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
      max_completion_tokens: max_tokens,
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
        `OpenAI API error: ${response.status} ${error.error?.message || response.statusText}`
      );
    }

    return await response.json();
  }
}

// Create singleton instance
let openaiClient = null;

export function getOpenAIClient() {
  if (!openaiClient) {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
      throw new Error("OPENAI_API_KEY not set in environment");
    }
    openaiClient = new OpenAIClient(apiKey);
  }
  return openaiClient;
}

export { OpenAIClient };
