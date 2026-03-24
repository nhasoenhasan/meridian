import { buildSystemPrompt } from "./prompt.js";
import { executeTool } from "./tools/executor.js";
import { tools } from "./tools/definitions.js";
import { getOpenAIClient } from "./openai-client.js";
import { storeMemory, getMemoryData, queryMemories, updateMemory } from "./memory.js";

const MANAGER_TOOLS  = new Set(["close_position", "claim_fees", "swap_token", "update_config", "get_position_pnl", "get_my_positions", "set_position_note", "add_pool_note"]);
const SCREENER_TOOLS = new Set(["deploy_position", "get_active_bin", "get_top_candidates", "check_smart_wallets_on_pool", "get_token_holders", "get_token_narrative", "get_token_info", "search_pools", "get_pool_memory", "add_pool_note", "add_to_blacklist", "update_config", "get_wallet_balance", "get_my_positions"]);

function getToolsForRole(agentType) {
  if (agentType === "MANAGER")  return tools.filter(t => MANAGER_TOOLS.has(t.function.name));
  if (agentType === "SCREENER") return tools.filter(t => SCREENER_TOOLS.has(t.function.name));
  return tools;
}

// Memory integration constants
const MAX_HISTORY_LENGTH = 5;
const DECISION_TRACKING_ENABLED = true;
import { getWalletBalances } from "./tools/wallet.js";
import { getMyPositions } from "./tools/dlmm.js";
import { log } from "./logger.js";
import { config } from "./config.js";
import { getStateSummary } from "./state.js";
import { getLessonsForPrompt, getPerformanceSummary } from "./lessons.js";

// OpenAI API client
const client = getOpenAIClient();

const DEFAULT_MODEL = process.env.LLM_MODEL || "gpt-5.4-mini";

/**
 * Core ReAct agent loop.
 *
 * @param {string} goal - The task description for the agent
 * @param {number} maxSteps - Safety limit on iterations (default 20)
 * @returns {string} - The agent's final text response
 */
export async function agentLoop(goal, maxSteps = config.llm.maxSteps, sessionHistory = [], agentType = "GENERAL", model = null, maxOutputTokens = null) {
  const startTime = Date.now();
  const decisionId = `decision_${startTime}_${Math.random().toString(36).substr(2, 9)}`;
  
  // Try to get cached context
  const cacheKey = `context_${agentType}_${goal.slice(0, 50).replace(/\s+/g, '_')}`;
  const cachedContext = getMemoryData(cacheKey);
  
  if (cachedContext && Date.now() - cachedContext.timestamp < 60000) {
    log("memory", `Using cached context for ${agentType}`);
  }
  
  // Build dynamic system prompt with current portfolio state
  const [portfolio, positions] = await Promise.all([getWalletBalances(), getMyPositions()]);
  const stateSummary = getStateSummary();
  const lessons = getLessonsForPrompt({ agentType });
  const perfSummary = getPerformanceSummary();
  
  // Get similar past decisions for context
  const similarDecisions = queryMemories({ 
    type: 'decision', 
    limit: 3,
    tags: [agentType.toLowerCase()]
  });
  
  let memoryContext = '';
  if (similarDecisions.length > 0) {
    memoryContext = `\n\nRELEVANT PAST DECISIONS:\n${similarDecisions.map(d => 
      `- ${d.data.action} on ${d.data.pool}: ${d.data.outcome?.success ? 'SUCCESS' : 'FAILED'}`
    ).join('\n')}`;
  }
  
  const systemPrompt = buildSystemPrompt(agentType, portfolio, positions, stateSummary, lessons, perfSummary) + memoryContext;

  // Limit session history to prevent token overflow
  const limitedHistory = sessionHistory.slice(-MAX_HISTORY_LENGTH);
  
  const messages = [
    { role: "system", content: systemPrompt },
    ...limitedHistory,
    { role: "user", content: goal },
  ];

  let emptyStreak = 0;
  for (let step = 0; step < maxSteps; step++) {
    log("agent", `Step ${step + 1}/${maxSteps}`);

    try {
      const activeModel = model || DEFAULT_MODEL;

      // Retry up to 3 times on transient provider errors (502, 503, 529)
      const FALLBACK_MODEL = "gpt-5.4-nano";
      let response;
      let usedModel = activeModel;
      for (let attempt = 0; attempt < 3; attempt++) {
        response = await client.chatCompletionsCreate({
          model: usedModel,
          messages,
          tools: getToolsForRole(agentType),
          tool_choice: "auto",
          temperature: config.llm.temperature,
          max_tokens: maxOutputTokens ?? config.llm.maxTokens,
        });
        if (response.choices?.length) break;
        const errCode = response.error?.code;
        if (errCode === 502 || errCode === 503 || errCode === 529) {
          const wait = (attempt + 1) * 5000;
          if (attempt === 1 && usedModel !== FALLBACK_MODEL) {
            usedModel = FALLBACK_MODEL;
            log("agent", `Switching to fallback model ${FALLBACK_MODEL}`);
          } else {
            log("agent", `Provider error ${errCode}, retrying in ${wait / 1000}s (attempt ${attempt + 1}/3)`);
            await new Promise((r) => setTimeout(r, wait));
          }
        } else {
          break;
        }
      }

      if (!response.choices?.length) {
        log("error", `Bad API response: ${JSON.stringify(response).slice(0, 200)}`);
        throw new Error(`API returned no choices: ${response.error?.message || JSON.stringify(response)}`);
      }
      const msg = response.choices[0].message;
      messages.push(msg);

      // If the model didn't call any tools, it's done
      if (!msg.tool_calls || msg.tool_calls.length === 0) {
        // Hermes sometimes returns null content — pop the empty message and retry once
        if (!msg.content) {
          messages.pop(); // remove the empty assistant message
          log("agent", "Empty response, retrying...");
          continue;
        }
        log("agent", "Final answer reached");
        log("agent", msg.content);
        
        // Store decision in memory
        if (DECISION_TRACKING_ENABLED) {
          const decision = {
            timestamp: startTime,
            cycle: agentType,
            action: 'complete',
            reasoning: msg.content.slice(0, 500),
            context: { goal: goal.slice(0, 200) },
            outcome: null,
            steps: step + 1,
            model: usedModel
          };
          storeMemory(decisionId, 'decision', decision, { tags: [agentType.toLowerCase(), 'complete'] });
          log("memory", `Stored decision: ${decisionId}`);
        }
        
        return { content: msg.content, userMessage: goal, decisionId };
      }

      // Execute each tool call in parallel
      const toolResults = await Promise.all(msg.tool_calls.map(async (toolCall) => {
        const functionName = toolCall.function.name;
        let functionArgs;

        try {
          functionArgs = JSON.parse(toolCall.function.arguments);
        } catch (parseError) {
          log("error", `Failed to parse args for ${functionName}: ${parseError.message}`);
          functionArgs = {};
        }

        const result = await executeTool(functionName, functionArgs);
        
        // Store tool execution in memory for tracking
        if (DECISION_TRACKING_ENABLED && ['deploy_position', 'close_position', 'claim_fees'].includes(functionName)) {
          const actionMemory = {
            timestamp: Date.now(),
            decision_id: decisionId,
            action: functionName,
            args: functionArgs,
            result: result.success ? 'success' : 'failed',
            error: result.error || null
          };
          storeMemory(`${decisionId}_action_${Date.now()}`, 'trade', actionMemory, { 
            tags: [functionName, result.success ? 'success' : 'failed'] 
          });
        }

        return {
          role: "tool",
          tool_call_id: toolCall.id,
          content: JSON.stringify(result),
        };
      }));

      messages.push(...toolResults);
    } catch (error) {
      log("error", `Agent loop error at step ${step}: ${error.message}`);

      // If it's a rate limit, wait and retry
      if (error.status === 429) {
        log("agent", "Rate limited, waiting 30s...");
        await sleep(30000);
        continue;
      }

      // For other errors, break the loop
      throw error;
    }
  }

  log("agent", "Max steps reached without final answer");
  return { content: "Max steps reached. Review logs for partial progress.", userMessage: goal };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
