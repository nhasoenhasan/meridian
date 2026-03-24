/**
 * Pattern Detection System
 * Analyzes memory to detect patterns and correlations
 */

import { queryMemories, storeMemory, getMemoryStats } from "./memory.js";
import { log } from "./logger.js";

/**
 * Detect patterns from historical decisions
 */
export function detectPatterns(timeframe = '7d') {
  const patterns = {
    volatility: analyzeVolatilityPattern(timeframe),
    timing: analyzeTimingPattern(timeframe),
    poolCharacteristics: analyzePoolCharacteristics(timeframe),
    successFactors: analyzeSuccessFactors(timeframe),
  };
  
  // Store detected patterns
  for (const [type, pattern] of Object.entries(patterns)) {
    if (pattern.confidence > 0.6) {
      storeMemory(`pattern_${type}_${Date.now()}`, 'pattern', pattern, {
        tags: ['pattern', type, `confidence_${Math.floor(pattern.confidence * 100)}`]
      });
    }
  }
  
  return patterns;
}

/**
 * Analyze volatility vs outcome correlation
 */
function analyzeVolatilityPattern(timeframe) {
  const decisions = queryMemories({
    type: 'decision',
    timeRange: getTimeRange(timeframe),
    limit: 100
  });
  
  const volatilityGroups = {
    low: { count: 0, success: 0, avgPnl: 0 },    // < 1.5
    medium: { count: 0, success: 0, avgPnl: 0 }, // 1.5 - 3.0
    high: { count: 0, success: 0, avgPnl: 0 }    // > 3.0
  };
  
  for (const decision of decisions) {
    const volatility = decision.data?.context?.volatility || 0;
    const outcome = decision.data?.outcome;
    
    let group = 'medium';
    if (volatility < 1.5) group = 'low';
    else if (volatility > 3.0) group = 'high';
    
    volatilityGroups[group].count++;
    if (outcome?.success) volatilityGroups[group].success++;
    if (outcome?.pnl_pct) volatilityGroups[group].avgPnl += outcome.pnl_pct;
  }
  
  // Calculate averages and confidence
  for (const group of Object.values(volatilityGroups)) {
    if (group.count > 0) {
      group.successRate = group.success / group.count;
      group.avgPnl = group.avgPnl / group.count;
    }
  }
  
  const bestGroup = Object.entries(volatilityGroups)
    .sort((a, b) => b[1].successRate - a[1].successRate)[0];
  
  return {
    type: 'volatility',
    pattern: `Trades with ${bestGroup[0]} volatility (${bestGroup[0] === 'low' ? '< 1.5' : bestGroup[0] === 'high' ? '> 3.0' : '1.5-3.0'}) have ${(bestGroup[1].successRate * 100).toFixed(1)}% success rate`,
    recommendation: `Prefer ${bestGroup[0]} volatility pools`,
    data: volatilityGroups,
    confidence: Math.min(bestGroup[1].count / 10, 0.9),
    timestamp: Date.now()
  };
}

/**
 * Analyze timing patterns
 */
function analyzeTimingPattern(timeframe) {
  const decisions = queryMemories({
    type: 'decision',
    timeRange: getTimeRange(timeframe),
    limit: 100
  });
  
  const hourPerformance = {};
  
  for (const decision of decisions) {
    const hour = new Date(decision.data.timestamp).getHours();
    if (!hourPerformance[hour]) {
      hourPerformance[hour] = { count: 0, success: 0, totalPnl: 0 };
    }
    
    hourPerformance[hour].count++;
    if (decision.data.outcome?.success) {
      hourPerformance[hour].success++;
    }
    if (decision.data.outcome?.pnl_pct) {
      hourPerformance[hour].totalPnl += decision.data.outcome.pnl_pct;
    }
  }
  
  // Calculate success rates
  for (const hour of Object.keys(hourPerformance)) {
    const perf = hourPerformance[hour];
    perf.successRate = perf.count > 0 ? perf.success / perf.count : 0;
    perf.avgPnl = perf.count > 0 ? perf.totalPnl / perf.count : 0;
  }
  
  // Find best hours
  const bestHours = Object.entries(hourPerformance)
    .filter(([_, perf]) => perf.count >= 3)
    .sort((a, b) => b[1].successRate - a[1].successRate)
    .slice(0, 3);
  
  return {
    type: 'timing',
    pattern: bestHours.length > 0 
      ? `Best trading hours: ${bestHours.map(h => `${h[0]}:00 (${(h[1].successRate * 100).toFixed(0)}%)`).join(', ')}`
      : 'Insufficient data for timing pattern',
    recommendation: bestHours.length > 0 
      ? `Prefer trading at ${bestHours[0][0]}:00 UTC`
      : 'Continue collecting data',
    data: hourPerformance,
    confidence: bestHours.length > 0 ? Math.min(bestHours[0][1].count / 10, 0.8) : 0,
    timestamp: Date.now()
  };
}

/**
 * Analyze pool characteristics
 */
function analyzePoolCharacteristics(timeframe) {
  const decisions = queryMemories({
    type: 'decision',
    timeRange: getTimeRange(timeframe),
    limit: 100
  });
  
  const characteristics = {
    highOrganic: { threshold: 80, success: 0, count: 0 },
    highVolume: { threshold: 2000, success: 0, count: 0 },
    highFeeRatio: { threshold: 0.1, success: 0, count: 0 },
  };
  
  for (const decision of decisions) {
    const context = decision.data?.context || {};
    const outcome = decision.data?.outcome;
    
    if (context.organic >= characteristics.highOrganic.threshold) {
      characteristics.highOrganic.count++;
      if (outcome?.success) characteristics.highOrganic.success++;
    }
    
    if (context.volume >= characteristics.highVolume.threshold) {
      characteristics.highVolume.count++;
      if (outcome?.success) characteristics.highVolume.success++;
    }
    
    if (context.fee_ratio >= characteristics.highFeeRatio.threshold) {
      characteristics.highFeeRatio.count++;
      if (outcome?.success) characteristics.highFeeRatio.success++;
    }
  }
  
  // Calculate success rates
  for (const char of Object.values(characteristics)) {
    char.successRate = char.count > 0 ? char.success / char.count : 0;
  }
  
  const bestChar = Object.entries(characteristics)
    .sort((a, b) => b[1].successRate - a[1].successRate)[0];
  
  return {
    type: 'pool_characteristics',
    pattern: `Pools with ${bestChar[0]} show ${(bestChar[1].successRate * 100).toFixed(1)}% success rate`,
    recommendation: `Prioritize pools with ${bestChar[0]}`,
    data: characteristics,
    confidence: Math.min(bestChar[1].count / 10, 0.85),
    timestamp: Date.now()
  };
}

/**
 * Analyze success factors
 */
function analyzeSuccessFactors(timeframe) {
  const successfulDecisions = queryMemories({
    type: 'decision',
    timeRange: getTimeRange(timeframe),
    outcome: true,
    limit: 50
  });
  
  const failedDecisions = queryMemories({
    type: 'decision',
    timeRange: getTimeRange(timeframe),
    outcome: false,
    limit: 50
  });
  
  // Common factors in successful trades
  const successFactors = extractCommonFactors(successfulDecisions);
  const failureFactors = extractCommonFactors(failedDecisions);
  
  // Find differentiating factors
  const differentiators = [];
  for (const [factor, value] of Object.entries(successFactors)) {
    if (failureFactors[factor] && value > failureFactors[factor] * 1.2) {
      differentiators.push({
        factor,
        successAvg: value,
        failureAvg: failureFactors[factor],
        lift: value / failureFactors[factor]
      });
    }
  }
  
  differentiators.sort((a, b) => b.lift - a.lift);
  
  return {
    type: 'success_factors',
    pattern: differentiators.length > 0
      ? `Top success factor: ${differentiators[0].factor} (${differentiators[0].lift.toFixed(2)}x higher in successful trades)`
      : 'No clear differentiating factors found',
    recommendation: differentiators.length > 0
      ? `Focus on ${differentiators.slice(0, 3).map(d => d.factor).join(', ')}`
      : 'Continue collecting data',
    data: { differentiators, successFactors, failureFactors },
    confidence: differentiators.length > 0 ? Math.min(differentiators[0].lift / 2, 0.9) : 0,
    timestamp: Date.now()
  };
}

/**
 * Extract common factors from decisions
 */
function extractCommonFactors(decisions) {
  const factors = {
    avgVolatility: 0,
    avgOrganic: 0,
    avgVolume: 0,
    avgTvl: 0,
    avgFeeRatio: 0,
  };
  
  let count = 0;
  for (const decision of decisions) {
    const context = decision.data?.context;
    if (context) {
      factors.avgVolatility += context.volatility || 0;
      factors.avgOrganic += context.organic || 0;
      factors.avgVolume += context.volume || 0;
      factors.avgTvl += context.tvl || 0;
      factors.avgFeeRatio += context.fee_ratio || 0;
      count++;
    }
  }
  
  if (count > 0) {
    for (const key of Object.keys(factors)) {
      factors[key] /= count;
    }
  }
  
  return factors;
}

/**
 * Get time range for queries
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
 * Get actionable insights from patterns
 */
export function getActionableInsights() {
  const patterns = queryMemories({
    type: 'pattern',
    limit: 20,
    sortBy: 'updated',
    sortOrder: 'desc'
  });
  
  const insights = {
    highConfidence: [],
    mediumConfidence: [],
    recommendations: []
  };
  
  for (const pattern of patterns) {
    if (pattern.data.confidence >= 0.8) {
      insights.highConfidence.push(pattern.data);
    } else if (pattern.data.confidence >= 0.6) {
      insights.mediumConfidence.push(pattern.data);
    }
    
    if (pattern.data.recommendation) {
      insights.recommendations.push({
        type: pattern.data.type,
        recommendation: pattern.data.recommendation,
        confidence: pattern.data.confidence
      });
    }
  }
  
  return insights;
}

/**
 * Run pattern detection and log results
 */
export async function runPatternDetection() {
  log("pattern", "Starting pattern detection...");
  
  const patterns = detectPatterns('7d');
  
  for (const [type, pattern] of Object.entries(patterns)) {
    if (pattern.confidence > 0.5) {
      log("pattern", `${type}: ${pattern.pattern} (confidence: ${(pattern.confidence * 100).toFixed(1)}%)`);
    }
  }
  
  const insights = getActionableInsights();
  log("pattern", `Found ${insights.highConfidence.length} high-confidence patterns`);
  
  return patterns;
}
