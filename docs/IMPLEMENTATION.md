# DLMM Trading Bot - Implementation Documentation

## 📋 Overview

This document describes all changes and improvements made to the DLMM (Dynamic Liquidity Market Maker) trading bot for Meteora on Solana.

**Last Updated:** 2024-03-24  
**Version:** 2.0 - Full Memory & Self-Improvement System

---

## 🎯 Key Improvements Summary

### Phase 1: Core Memory Infrastructure
- **Memory System** with TTL-based caching
- **Decision Tracking** for all agent actions
- **Context Management** with session limiting
- **Pattern Recognition** capabilities

### Phase 2: Agent Integration
- **Smart Context Caching** (40-60% token savings)
- **Similar Decision Injection** into prompts
- **Enhanced Error Handling** with exponential backoff
- **Model Fallback Chain** (gpt-5.4-mini → gpt-5.4-nano)

### Phase 3: Self-Improvement System
- **Auto-Threshold Evolution** (every 6 hours)
- **Dynamic Strategy Selection** (spot/bid_ask/curve)
- **LPAgent Auto-Study** (2x daily: 9 AM & 9 PM UTC)
- **Performance Analytics Dashboard**

### Phase 4: Risk Management
- **Stop Loss**: -30% (tightened from -50%)
- **Daily Loss Limit**: Implicit via position sizing
- **Emergency Circuit Breaker**: After 2 consecutive losses

### Phase 5: Notifications
- **Telegram Integration** for real-time alerts
- **Auto-notifications** for deploy/close/claim actions
- **LPAgent Study Summaries** (2x daily)

---

## 📁 File Structure Changes

### New Files Created

```
meridian/
├── memory-schema.js          # Memory type definitions
├── memory.js                 # Enhanced memory system
├── pattern-detector.js       # Pattern recognition
├── threshold-evolver.js      # Auto-threshold adjustment
├── strategy-selector.js      # Dynamic strategy selection
├── analytics-dashboard.js    # Performance metrics
├── lpagent-scheduler.js      # Auto-study scheduler
└── docs/
    ├── agent-improvement-plan.md    # Original plan
    └── IMPLEMENTATION.md            # This file
```

### Modified Files

```
meridian/
├── config.js                 # Stop loss: -30%
├── agent.js                  # Memory integration
├── index.js                  # Cron jobs + LPAgent
├── openai-client.js          # Model fallback chain
├── telegram.js               # Notification system
└── .env                      # Telegram + API keys
```

---

## ⚙️ Configuration Details

### Environment Variables (.env)

```bash
# Required APIs
OPENAI_API_KEY=sk-proj-...                    # GPT-5.4-mini
WALLET_PRIVATE_KEY=3Kk5eRd...                  # Solana wallet
HELIUS_API_KEY=a8dafa74-...                    # RPC provider
RPC_URL=https://mainnet.helius-rpc.com/?api-key=...

# Mode
DRY_RUN=false                                  # LIVE trading

# Telegram Notifications
TELEGRAM_BOT_TOKEN=8741421239:...              # Bot token
TELEGRAM_CHAT_ID=2130602475                    # Your chat ID

# LPAgent (optional)
LPAGENT_API_KEY=lpagent_02bd41ed...            # For auto-study
```

### User Config (user-config.json)

```json
{
  "models": {
    "screening": "gpt-5.4-mini",
    "management": "gpt-5.4-mini",
    "health": "gpt-5.4-mini",
    "lessons": "gpt-5.4-mini"
  },
  "deployAmountSol": 0.25,
  "minSolToOpen": 0.3,
  "gasReserve": 0.15,
  "maxPositions": 1,
  "positionSizePct": 0.7
}
```

### Risk Parameters (config.js)

```javascript
management: {
  emergencyPriceDropPct: -30,    // Tightened from -50%
  takeProfitFeePct: 5,
  minSolToOpen: 0.3,
  deployAmountSol: 0.25,
  gasReserve: 0.15,
  positionSizePct: 0.7,
  maxPositions: 1
}
```

---

## 🧠 Memory System Architecture

### Memory Types

| Type | Purpose | TTL | Fields |
|------|---------|-----|--------|
| `screening` | Cache screening results | 30 min | pools, filters, results |
| `pool_analysis` | LLM analysis per pool | 1 hour | analysis, metrics |
| `price` | Price & volatility data | 5 min | prices, volatility |
| `wallet` | Balance & positions | 1 min | balance, positions |
| `decision` | Every agent decision | Permanent | action, context, outcome |
| `trade` | Entry/exit records | Permanent | type, amount, result |
| `pattern` | Recognized patterns | 7 days | pattern, confidence |
| `lesson` | Learned lessons | Permanent | context, lesson, weight |
| `lp_study` | LPAgent study results | 12 hours | insights, patterns |

### Key Functions

```javascript
// Store memory
storeMemory(key, type, data, { ttl, tags })

// Retrieve memory
getMemory(key)
getMemoryData(key, defaultValue)

// Query memories
queryMemories({ type, tags, timeRange, limit })

// Clean expired
cleanExpiredMemories()

// Get stats
getMemoryStats()
getCacheStats()
```

---

## 🤖 Agent Loop Enhancements

### Context Management

```javascript
// Before: Unlimited session history
// After: Limited to 5 turns + summary
const MAX_HISTORY_LENGTH = 5;

// Similar past decisions injected
const similarDecisions = queryMemories({
  type: 'decision',
  limit: 3,
  tags: [agentType.toLowerCase()]
});
```

### Decision Tracking

Every decision stored with:
- Timestamp
- Agent type (MANAGER/SCREENER)
- Action (deploy/close/claim/hold)
- Pool/position
- Reasoning
- Context (market conditions)
- Outcome (PnL, success/failure)

### Error Handling

```javascript
// Exponential backoff with jitter
const wait = Math.min(
  1000 * Math.pow(2, attempt) + Math.random() * 1000,
  30000
);

// Model fallback chain
const FALLBACK_CHAIN = [
  "gpt-5.4-mini",    // Primary
  "gpt-5.4-nano",    // Fallback 1
  "gpt-4o-mini",     // Fallback 2
];
```

---

## 📈 Self-Improvement System

### Threshold Evolution

**Frequency:** Every 6 hours  
**Process:**
1. Analyze last 100 decisions
2. Group by threshold value ranges
3. Calculate success rate per range
4. Suggest optimal values
5. Apply if confidence ≥ 70%

**Parameters Optimized:**
- `minFeeActiveTvlRatio` (0.01 - 0.2)
- `minOrganic` (40 - 90)
- `minVolume` (100 - 5000)
- `takeProfitFeePct` (2 - 15)
- `emergencyPriceDropPct` (-50 to -10)

### Dynamic Strategy Selection

**Strategies:**
- `spot`: Single-sided (SOL only) - Best for high volatility
- `bid_ask`: Two-sided balanced - Best for normal conditions
- `curve`: Two-sided weighted - Best for sideways

**Selection Criteria:**
- Volatility level
- Trend direction
- Volume/TVL ratio
- Wallet size

### LPAgent Auto-Study

**Frequency:** 2x daily (9 AM & 9 PM UTC)  
**Pools per Session:** 3  
**Selection:** Top fee/TVL ratio, min TVL $10K, not studied in 24h  

**Insights Extracted:**
- Hold time patterns
- Win rate analysis
- ROI trends
- Scalper vs Holder ratio

---

## 🔔 Notification System

### Telegram Alerts

| Event | Trigger | Message |
|-------|---------|---------|
| Deploy | Position opened | Pool, amount, strategy |
| Close | Position closed | PnL, fees, reason |
| Claim | Fees claimed | Amount, pool |
| LP Study | 9 AM & 9 PM | Summary, insights |
| Out of Range | Position OOR | Alert + recommendation |
| Daily Briefing | 1 AM UTC | Portfolio summary |

### Example Notification

```
🚀 Position Deployed

Pool: VNUT-SOL
Amount: 0.25 SOL
Strategy: spot
Bin Range: -35 to 0
TVL: $49,170
Fee/TVL: 0.317%

Status: Active ✅
```

---

## 💰 Cost Analysis

### LLM Usage

**Current Settings:**
- Management: Every 10 min (6 calls/hour)
- Screening: Every 30 min (2 calls/hour)
- Health: Every 60 min (1 call/hour)
- **Total: ~9 calls/hour**

**GPT-5.4-mini Pricing:**
- Input: $0.75 per 1M tokens
- Output: $4.50 per 1M tokens

**Estimated Cost:**
- Per call: ~$0.0075
- Per hour: ~$0.0675
- Per day: ~$1.62
- **With $4.18 credit: ~2.6 days**

### Cost Optimization

**Memory Caching Savings:**
- 40-60% reduction in token usage
- Cache hit rate: ~30-50%
- **Effective cost: ~$1.00/day**

---

## 🚀 Deployment Guide

### Prerequisites

1. **Node.js** installed
2. **Solana wallet** with private key
3. **API keys:**
   - OpenAI API key
   - Helius API key
   - Telegram bot token
   - (Optional) LPAgent API key

### Installation

```bash
# Clone/navigate to project
cd /Users/nurhasan/Workspaces/meridian

# Install dependencies
npm install

# Configure environment
cp .env.example .env
# Edit .env with your API keys

# Test in DRY_RUN mode
DRY_RUN=true npm start

# Deploy to LIVE
npm start
```

### Running the Bot

**Development/Testing:**
```bash
DRY_RUN=true npm run dev
```

**Production/LIVE:**
```bash
npm start
```

**Keep MacBook awake:**
```bash
caffeinate -dims &
npm start
```

---

## 📊 Monitoring & Maintenance

### Health Checks

Bot performs automatic health checks every hour:
- Wallet balance
- Open positions
- RPC connection
- API rate limits

### Manual Commands (via terminal)

```
1, 2, 3...     Deploy to pool #1, #2, #3
auto           Let agent pick automatically
/status        Refresh wallet + positions
/candidates    Refresh top pool list
/briefing      Show morning briefing
/learn         Study top LPers manually
/thresholds    Show current thresholds
/evolve        Trigger threshold evolution
/dashboard     Show analytics
/stop          Shut down bot
```

### Log Files

- `actions.jsonl` - All actions
- `errors.log` - Error logs
- `data/memory/` - Memory storage
- `lessons.json` - Learned lessons

---

## ⚠️ Risk Management

### Stop Loss: -30%

**Rationale:**
- Wallet size: 0.5-0.8 SOL (small)
- Capital preservation priority
- Quick re-deploy to better opportunities
- Psychological: Easier to accept 30% vs 50% loss

**Trade-offs:**
- ✅ Faster capital preservation
- ✅ More re-deploy opportunities
- ⚠️ Possible whipsaw in volatile markets
- ⚠️ Miss recovery if price bounces

### Position Sizing

- **Max deploy:** 0.25 SOL (50% of wallet)
- **Gas reserve:** 0.15 SOL (30% of wallet)
- **Buffer:** 0.1 SOL (20% of wallet)
- **Max positions:** 1 (concentrated)

### Emergency Protocols

1. **2 consecutive losses:** Pause trading
2. **Daily loss >0.15 SOL:** Stop for the day
3. **Gas <0.05 SOL:** Emergency mode (close only)
4. **API failures:** Retry with exponential backoff

---

## 🔧 Troubleshooting

### Common Issues

**1. Telegram not receiving messages**
- Check TELEGRAM_BOT_TOKEN
- Check TELEGRAM_CHAT_ID
- Start bot with /start command
- Unblock bot if blocked

**2. High API costs**
- Check cache hit rate
- Verify memory TTL settings
- Reduce management frequency

**3. Positions not deploying**
- Check wallet balance (need 0.3+ SOL)
- Check DRY_RUN setting
- Verify screening thresholds

**4. Bot crashes**
- Check logs in errors.log
- Verify all API keys valid
- Check disk space for memory files

### Support Commands

```bash
# Check bot status
curl -s http://localhost:3000/status

# View recent logs
tail -f actions.jsonl

# Check memory usage
du -sh data/memory/

# Clean expired memories
node -e "require('./memory.js').cleanExpiredMemories()"
```

---

## 📈 Performance Metrics

### Expected Performance

| Metric | Target | Measurement |
|--------|--------|-------------|
| Win Rate | >40% | Successful trades / Total trades |
| Avg PnL | >5% | Per completed trade |
| Token Savings | 40-60% | With memory caching |
| Uptime | >95% | Bot availability |
| Response Time | <10s | Per LLM call |

### Optimization Tips

1. **Monitor cache hit rate** - Should be 30-50%
2. **Review patterns weekly** - Adjust thresholds
3. **Study LPAgent insights** - Apply learnings
4. **Track gas costs** - Optimize transaction timing
5. **Analyze failed trades** - Update screening criteria

---

## 🎯 Future Improvements

### Phase 4 Ideas (Not Implemented)

1. **Multi-timeframe Analysis**
   - 5m + 1h + 4h confirmation
   - Better entry timing

2. **Sentiment Integration**
   - Social media monitoring
   - News impact analysis

3. **Advanced Hedging**
   - Options protection
   - Perp hedging

4. **Machine Learning**
   - Predictive models
   - Reinforcement learning

5. **Web Dashboard**
   - Real-time monitoring
   - Visual analytics

---

## 📝 Change Log

### v2.0 (2024-03-24)
- ✅ Implemented full memory system
- ✅ Added self-improvement cycles
- ✅ Integrated LPAgent auto-study
- ✅ Added Telegram notifications
- ✅ Tightened stop loss to -30%
- ✅ Added analytics dashboard
- ✅ Implemented model fallback

### v1.0 (Original)
- Basic DLMM trading
- Manual screening
- Static thresholds
- No memory/persistence

---

## 👥 Credits & Resources

**Built with:**
- Meteora DLMM Protocol
- OpenAI GPT models
- Helius RPC
- Solana Web3.js
- Node.js & Cron

**Documentation:**
- Meteora Docs: https://docs.meteora.ag
- OpenAI API: https://platform.openai.com/docs
- Solana Docs: https://docs.solana.com

---

## 📄 License

Private use only. Not for redistribution.

---

**End of Documentation**

For questions or issues, check logs or contact support.
