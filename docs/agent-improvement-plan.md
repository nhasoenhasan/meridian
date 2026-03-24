# Agent Improvement Plan

## Overview
Comprehensive plan to improve the DLMM Trading Bot agent focusing on:
1. **Token Cost Reduction** (30-50% savings)
2. **Decision Quality Improvement** 
3. **Reliability Enhancement**
4. **Learning System Implementation**

---

## Phase 1: Context Management (Token Savings: 30-40%)

### 1.1 Session History Limiting
**File:** `agent.js`
**Current Issue:** Unlimited sessionHistory can cause token overflow
**Solution:**
```javascript
const MAX_HISTORY_LENGTH = 5;
const SUMMARIZE_THRESHOLD = 10;

// Keep only last 5 turns + summary of older context
if (messages.length > MAX_HISTORY_LENGTH + 2) {
  const oldMessages = messages.slice(2, -MAX_HISTORY_LENGTH);
  const summary = await summarizeContext(oldMessages);
  messages = [messages[0], summary, ...messages.slice(-MAX_HISTORY_LENGTH)];
}
```

### 1.2 Context Summarization
**File:** `agent.js` (new function)
**Implementation:**
```javascript
async function summarizeContext(oldMessages) {
  // Use cheaper model (gpt-5.4-nano) to summarize
  const summaryPrompt = `Summarize this conversation context in 2-3 sentences...`;
  const summary = await cheapModelCall(summaryPrompt);
  return { role: "system", content: `Previous context: ${summary}` };
}
```

### 1.3 Data Caching Strategy
**File:** New `context-cache.js`
**TTL Configuration:**
| Data Type | TTL | Reason |
|-----------|-----|--------|
| Pool Metadata | 30 min | Jarang berubah |
| Price Data | 5 min | Volatile |
| Wallet Balance | 1 min | Critical |
| Position State | 10 min | Medium volatility |

---

## Phase 2: Dynamic Tool Selection (Token Savings: 20-30%)

### 2.1 Smart Tool Filtering
**File:** `agent.js` (modify `getToolsForRole`)
**Current:** Static tool sets per role
**Improved:**
```javascript
function getToolsForContext(agentType, context) {
  const baseTools = ["get_wallet_balance", "get_my_positions"];
  
  if (context.hasOpenPositions && context.needsManagement) {
    return [...baseTools, "close_position", "claim_fees", "get_position_pnl"];
  }
  
  if (context.screeningPhase && context.canDeploy) {
    return [...baseTools, "deploy_position", "get_top_candidates", "search_pools"];
  }
  
  return baseTools;
}
```

### 2.2 Tool Result Caching
**File:** `tools/executor.js`
**Implementation:**
```javascript
const toolCache = new Map();

async function executeToolWithCache(name, args) {
  const cacheKey = `${name}_${JSON.stringify(args)}`;
  const cached = toolCache.get(cacheKey);
  
  if (cached && Date.now() - cached.timestamp < getTTL(name)) {
    return cached.result;
  }
  
  const result = await executeTool(name, args);
  toolCache.set(cacheKey, { result, timestamp: Date.now() });
  return result;
}
```

---

## Phase 3: Learning System (Decision Quality +15%)

### 3.1 Decision Tracking
**File:** New `decision-tracker.js`
**Schema:**
```javascript
{
  id: "uuid",
  timestamp: "2024-01-15T10:30:00Z",
  cycle: "management|screening",
  decision: {
    action: "deploy|close|hold|claim",
    pool: "address",
    reasoning: "LLM reasoning text",
    confidence: 0.85
  },
  context: {
    market_condition: "bull|bear|sideways",
    volatility: 1.5,
    portfolio_state: {...}
  },
  outcome: {
    pnl_pct: 5.2,
    fees_earned_usd: 12.5,
    holding_time_hours: 48,
    success: true,
    lessons: ["learned_point_1", "learned_point_2"]
  }
}
```

### 3.2 Performance Analysis
**File:** Extend `lessons.js`
**Features:**
- Correlation analysis: decision factors → outcomes
- Pattern recognition: "When X happens, Y usually follows"
- Auto-threshold adjustment based on historical performance
- Win rate tracking by decision type

### 3.3 Personal Lessons
**File:** New `personal-lessons.json`
**Structure:**
```json
{
  "lessons": [
    {
      "id": "lesson_001",
      "timestamp": "2024-01-15T10:30:00Z",
      "type": "mistake|success|pattern",
      "context": "deployed when volatility > 2",
      "outcome": "lost 15%",
      "lesson": "Avoid deploying when volatility > 2",
      "weight": 0.9,
      "recency": 1.0
    }
  ]
}
```

---

## Phase 4: Error Handling & Reliability

### 4.1 Exponential Backoff with Jitter
**File:** `agent.js` (modify retry logic)
**Current:** Linear backoff (5s, 10s, 15s)
**Improved:**
```javascript
function calculateBackoff(attempt) {
  const baseDelay = 1000;
  const maxDelay = 30000;
  const exponential = Math.min(baseDelay * Math.pow(2, attempt), maxDelay);
  const jitter = Math.random() * 1000;
  return exponential + jitter;
}
```

### 4.2 Model Fallback Chain
**File:** `openai-client.js`
**Chain:**
```javascript
const FALLBACK_CHAIN = [
  { model: "gpt-5.4-mini", maxRetries: 2 },      // Primary
  { model: "gpt-5.4-nano", maxRetries: 2 },      // Fallback 1 (cheaper)
  { model: "gpt-4o-mini", maxRetries: 1 },       // Fallback 2
];

async function callWithFallback(prompt, tools) {
  for (const { model, maxRetries } of FALLBACK_CHAIN) {
    try {
      return await callModel(model, prompt, tools, maxRetries);
    } catch (error) {
      log("fallback", `${model} failed, trying next...`);
    }
  }
  throw new Error("All models failed");
}
```

### 4.3 Response Validation
**File:** `agent.js` (new function)
**Implementation:**
```javascript
function validateToolCall(toolCall) {
  const validTools = tools.map(t => t.function.name);
  
  // Check function name exists
  if (!validTools.includes(toolCall.function.name)) {
    log("validation", `Invalid tool: ${toolCall.function.name}`);
    return null;
  }
  
  // Check args are valid JSON
  try {
    const args = JSON.parse(toolCall.function.arguments);
    
    // Check required params
    const toolDef = tools.find(t => t.function.name === toolCall.function.name);
    const required = toolDef.function.parameters.required || [];
    for (const param of required) {
      if (!(param in args)) {
        log("validation", `Missing param: ${param}`);
        return null;
      }
    }
    
    return { ...toolCall, function: { ...toolCall.function, arguments: args } };
  } catch (e) {
    log("validation", `Invalid JSON args: ${e.message}`);
    return null;
  }
}
```

### 4.4 Graceful Degradation
**File:** `agent.js`
**Implementation:**
```javascript
async function agentLoopWithFallback(goal, maxSteps, sessionHistory, agentType) {
  try {
    return await agentLoop(goal, maxSteps, sessionHistory, agentType);
  } catch (error) {
    log("error", `LLM failed: ${error.message}, using rule-based fallback`);
    
    // Rule-based fallback
    if (agentType === "MANAGER") {
      return ruleBasedManagementDecision();
    }
    if (agentType === "SCREENER") {
      return ruleBasedScreeningDecision();
    }
    
    return { content: "Error occurred, manual intervention needed" };
  }
}
```

---

## Phase 5: Monitoring & Observability

### 5.1 Decision Metrics
**Track:**
- Decision accuracy rate by type
- Average token usage per decision
- LLM response time (p50, p95, p99)
- Tool call success rate
- Cache hit rate

### 5.2 Cost Tracking
**File:** Extend `logger.js`
**Implementation:**
```javascript
const costTracker = {
  daily: { input: 0, output: 0, total: 0 },
  
  track(model, inputTokens, outputTokens) {
    const cost = calculateCost(model, inputTokens, outputTokens);
    this.daily.input += inputTokens;
    this.daily.output += outputTokens;
    this.daily.total += cost;
    
    if (this.daily.total > DAILY_BUDGET_LIMIT) {
      alert("Daily budget exceeded!");
    }
  }
};
```

### 5.3 Performance Dashboard (Optional)
**Metrics to Display:**
- Win/loss rate (7d, 30d, all-time)
- Average PnL per trade
- Token usage trends
- Decision distribution pie chart
- Cost per trade over time

---

## Implementation Timeline

### Week 1: High Impact, Low Effort
- [ ] Session history limiting
- [ ] Exponential backoff
- [ ] Response validation
- [ ] Basic cost tracking

### Week 2: Medium Impact, Medium Effort
- [ ] Dynamic tool selection
- [ ] Tool result caching
- [ ] Model fallback chain
- [ ] Decision tracking setup

### Week 3: High Impact, High Effort
- [ ] Context summarization
- [ ] Performance analysis
- [ ] Personal lessons system
- [ ] Advanced caching

### Week 4: Polish & Monitoring
- [ ] Performance metrics
- [ ] Comprehensive logging
- [ ] Dashboard (optional)
- [ ] Documentation

---

## Expected Impact

| Metric | Current | Target | Improvement |
|--------|---------|--------|-------------|
| Token Usage | 100% | 15-40% | **60-85% reduction** |
| API Cost | $X | $0.15-0.40X | **60-85% reduction** |
| Decision Accuracy | Baseline | +15% | **Better trades** |
| Uptime | 95% | 99.5% | **Fewer crashes** |
| Response Time | Variable | Consistent | **More reliable** |

---

## Risk Mitigation

| Risk | Mitigation |
|------|------------|
| Caching stale data | Short TTL + cache invalidation |
| Model fallback failures | Multiple fallback levels |
| Context loss | Keep critical context always |
| Over-optimization | A/B test changes gradually |
| Complexity increase | Modular implementation |

---

## Notes

- **Start with Phase 1** for immediate cost savings
- **Test in DRY_RUN mode** before deploying to production
- **Monitor metrics** after each phase implementation
- **Keep backups** of working configurations
- **Document changes** for future reference

---

*Created: 2024-03-24*
*Status: Planning Phase*
*Priority: High*
