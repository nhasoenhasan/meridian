/**
 * Dynamic Strategy Selector
 * Automatically selects best strategy based on market conditions
 */

import { queryMemories, storeMemory } from "./memory.js";
import { config } from "./config.js";
import { log } from "./logger.js";

const STRATEGIES = {
  spot: {
    name: "spot",
    description: "Single-sided liquidity provision",
    bestFor: ["high_volatility", "bullish_trend"],
    riskLevel: "medium",
    binsBelow: 69,
    binsAbove: 0
  },
  curve: {
    name: "curve",
    description: "Two-sided with curve weighting",
    bestFor: ["sideways", "stable"],
    riskLevel: "low",
    binsBelow: 34,
    binsAbove: 34
  },
  bid_ask: {
    name: "bid_ask",
    description: "Two-sided bid-ask spread",
    bestFor: ["high_volume", "liquid"],
    riskLevel: "medium",
    binsBelow: 20,
    binsAbove: 20
  }
};

/**
 * Analyze market conditions
 */
export function analyzeMarketConditions(poolData) {
  const conditions = {
    volatility: getVolatilityLevel(poolData.volatility),
    trend: getTrendDirection(poolData.price_change_24h),
    volume: getVolumeLevel(poolData.volume_24h, poolData.tvl),
    liquidity: getLiquidityLevel(poolData.tvl)
  };
  
  return conditions;
}

/**
 * Get volatility level
 */
function getVolatilityLevel(volatility) {
  if (volatility < 1.5) return "low";
  if (volatility < 3.0) return "medium";
  return "high";
}

/**
 * Get trend direction
 */
function getTrendDirection(priceChange) {
  if (priceChange > 10) return "bullish";
  if (priceChange < -10) return "bearish";
  return "sideways";
}

/**
 * Get volume level
 */
function getVolumeLevel(volume, tvl) {
  const ratio = volume / tvl;
  if (ratio > 0.5) return "high";
  if (ratio > 0.1) return "medium";
  return "low";
}

/**
 * Get liquidity level
 */
function getLiquidityLevel(tvl) {
  if (tvl > 100000) return "high";
  if (tvl > 50000) return "medium";
  return "low";
}

/**
 * Select best strategy based on conditions
 */
export function selectStrategy(poolData, walletBalance) {
  const conditions = analyzeMarketConditions(poolData);
  
  // Score each strategy
  const scores = {};
  
  for (const [key, strategy] of Object.entries(STRATEGIES)) {
    let score = 0;
    
    // Match conditions
    for (const condition of strategy.bestFor) {
      if (conditions.volatility === condition) score += 2;
      if (conditions.trend === condition) score += 2;
      if (conditions.volume === condition) score += 1;
      if (conditions.liquidity === condition) score += 1;
    }
    
    // Adjust for wallet size
    if (walletBalance < 1.0 && strategy.riskLevel === "low") {
      score += 2; // Prefer low risk for small wallets
    }
    
    scores[key] = score;
  }
  
  // Get best strategy
  const bestStrategy = Object.entries(scores)
    .sort((a, b) => b[1] - a[1])[0];
  
  const selected = STRATEGIES[bestStrategy[0]];
  
  // Store selection
  storeMemory(`strategy_select_${Date.now()}`, 'decision', {
    timestamp: Date.now(),
    pool: poolData.address,
    conditions,
    selected: selected.name,
    scores,
    reason: `Selected based on ${conditions.volatility} volatility, ${conditions.trend} trend`
  }, { tags: ['strategy', 'selection'] });
  
  log("strategy", `Selected ${selected.name} for ${poolData.symbol} ` +
      `(volatility: ${conditions.volatility}, trend: ${conditions.trend})`);
  
  return {
    strategy: selected.name,
    binsBelow: selected.binsBelow,
    binsAbove: selected.binsAbove,
    conditions,
    scores
  };
}

/**
 * Get strategy performance history
 */
export function getStrategyPerformance(timeframe = '7d') {
  const decisions = queryMemories({
    type: 'decision',
    tags: ['strategy'],
    timeRange: getTimeRange(timeframe),
    limit: 100
  });
  
  const performance = {};
  
  for (const decision of decisions) {
    const strategy = decision.data?.selected;
    if (!strategy) continue;
    
    if (!performance[strategy]) {
      performance[strategy] = {
        count: 0,
        success: 0,
        totalPnl: 0,
        avgPnl: 0
      };
    }
    
    performance[strategy].count++;
    if (decision.data?.outcome?.success) {
      performance[strategy].success++;
    }
    if (decision.data?.outcome?.pnl_pct) {
      performance[strategy].totalPnl += decision.data.outcome.pnl_pct;
    }
  }
  
  // Calculate averages
  for (const strat of Object.values(performance)) {
    strat.successRate = strat.count > 0 ? strat.success / strat.count : 0;
    strat.avgPnl = strat.count > 0 ? strat.totalPnl / strat.count : 0;
  }
  
  return performance;
}

/**
 * Recommend strategy based on historical performance
 */
export function recommendStrategy() {
  const performance = getStrategyPerformance('30d');
  
  if (Object.keys(performance).length === 0) {
    return { recommendation: "spot", reason: "No historical data, using default" };
  }
  
  const bestStrategy = Object.entries(performance)
    .sort((a, b) => b[1].successRate - a[1].successRate)[0];
  
  return {
    recommendation: bestStrategy[0],
    successRate: bestStrategy[1].successRate,
    avgPnl: bestStrategy[1].avgPnl,
    reason: `Best historical performance: ${(bestStrategy[1].successRate * 100).toFixed(1)}% success rate`
  };
}

/**
 * Get time range
 */
function getTimeRange(timeframe) {
  const now = Date.now();
  const ranges = {
    '24h': 24 * 60 * 60 * 1000,
    '7d': 7 * 24 * 60 * 60 * 1000,
    '30d': 30 * 24 * 60 * 60 * 1000,
  };
  
  return {
    start: now - (ranges[timeframe] || ranges['7d']),
    end: now
  };
}

/**
 * Update config with selected strategy
 */
export function applyStrategy(strategySelection) {
  config.strategy.strategy = strategySelection.strategy;
  config.strategy.binsBelow = strategySelection.binsBelow;
  config.strategy.binsAbove = strategySelection.binsAbove;
  
  log("strategy", `Applied strategy: ${strategySelection.strategy} ` +
      `(bins: -${strategySelection.binsBelow}/+${strategySelection.binsAbove})`);
  
  return true;
}
