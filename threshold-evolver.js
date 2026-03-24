/**
 * Threshold Evolution System
 * Auto-adjusts screening and management thresholds based on performance
 */

import { queryMemories, storeMemory } from "./memory.js";
import { config, reloadScreeningThresholds } from "./config.js";
import { log } from "./logger.js";

const THRESHOLD_PARAMS = {
  // Screening thresholds
  minFeeActiveTvlRatio: { min: 0.01, max: 0.2, step: 0.01 },
  minOrganic: { min: 40, max: 90, step: 5 },
  minVolume: { min: 100, max: 5000, step: 100 },
  minTvl: { min: 5000, max: 50000, step: 1000 },
  
  // Management thresholds
  takeProfitFeePct: { min: 2, max: 15, step: 1 },
  emergencyPriceDropPct: { min: -50, max: -10, step: 5 },
  outOfRangeWaitMinutes: { min: 10, max: 120, step: 10 },
};

/**
 * Analyze threshold performance and suggest adjustments
 */
export function analyzeThresholdPerformance(thresholdName, timeframe = '7d') {
  const decisions = queryMemories({
    type: 'decision',
    timeRange: getTimeRange(timeframe),
    limit: 100
  });
  
  if (decisions.length < 10) {
    return { 
      canOptimize: false, 
      reason: 'Insufficient data (need at least 10 decisions)',
      confidence: 0 
    };
  }
  
  // Group decisions by threshold value ranges
  const paramConfig = THRESHOLD_PARAMS[thresholdName];
  if (!paramConfig) {
    return { canOptimize: false, reason: 'Unknown threshold', confidence: 0 };
  }
  
  const rangeSize = (paramConfig.max - paramConfig.min) / 5;
  const ranges = [];
  
  for (let i = 0; i < 5; i++) {
    const rangeMin = paramConfig.min + (i * rangeSize);
    const rangeMax = rangeMin + rangeSize;
    
    const rangeDecisions = decisions.filter(d => {
      const value = d.data?.context?.thresholds?.[thresholdName];
      return value >= rangeMin && value < rangeMax;
    });
    
    if (rangeDecisions.length >= 3) {
      const successCount = rangeDecisions.filter(d => d.data?.outcome?.success).length;
      const avgPnl = rangeDecisions.reduce((sum, d) => sum + (d.data?.outcome?.pnl_pct || 0), 0) / rangeDecisions.length;
      
      ranges.push({
        min: rangeMin,
        max: rangeMax,
        count: rangeDecisions.length,
        successRate: successCount / rangeDecisions.length,
        avgPnl: avgPnl
      });
    }
  }
  
  if (ranges.length < 2) {
    return { 
      canOptimize: false, 
      reason: 'Insufficient range diversity',
      confidence: 0 
    };
  }
  
  // Find best performing range
  const bestRange = ranges.sort((a, b) => b.successRate - a.successRate)[0];
  const currentValue = config.screening[thresholdName] || config.management[thresholdName];
  
  // Suggest new value
  const suggestedValue = (bestRange.min + bestRange.max) / 2;
  const improvement = ((bestRange.successRate - getCurrentSuccessRate(decisions)) * 100).toFixed(1);
  
  return {
    canOptimize: true,
    thresholdName,
    currentValue,
    suggestedValue: roundToStep(suggestedValue, paramConfig.step),
    confidence: Math.min(bestRange.count / 20, 0.9),
    expectedImprovement: improvement,
    data: {
      ranges,
      bestRange,
      sampleSize: decisions.length
    }
  };
}

/**
 * Get current success rate from decisions
 */
function getCurrentSuccessRate(decisions) {
  if (decisions.length === 0) return 0;
  const successCount = decisions.filter(d => d.data?.outcome?.success).length;
  return successCount / decisions.length;
}

/**
 * Round value to nearest step
 */
function roundToStep(value, step) {
  return Math.round(value / step) * step;
}

/**
 * Evolve all thresholds
 */
export function evolveAllThresholds() {
  log("evolve", "Starting threshold evolution analysis...");
  
  const results = [];
  
  for (const thresholdName of Object.keys(THRESHOLD_PARAMS)) {
    const analysis = analyzeThresholdPerformance(thresholdName);
    
    if (analysis.canOptimize && analysis.confidence >= 0.6) {
      results.push(analysis);
      
      // Store evolution suggestion
      storeMemory(`evolve_${thresholdName}_${Date.now()}`, 'threshold', {
        parameter: thresholdName,
        oldValue: analysis.currentValue,
        newValue: analysis.suggestedValue,
        confidence: analysis.confidence,
        expectedImprovement: analysis.expectedImprovement,
        applied: false
      }, { tags: ['evolution', 'suggestion', thresholdName] });
      
      log("evolve", `${thresholdName}: ${analysis.currentValue} → ${analysis.suggestedValue} ` +
          `(confidence: ${(analysis.confidence * 100).toFixed(0)}%, ` +
          `improvement: +${analysis.expectedImprovement}%)`);
    }
  }
  
  return results;
}

/**
 * Apply evolved thresholds
 */
export function applyEvolvedThresholds(suggestions) {
  let applied = 0;
  
  for (const suggestion of suggestions) {
    if (suggestion.confidence >= 0.7) {
      // Update config
      if (config.screening.hasOwnProperty(suggestion.thresholdName)) {
        config.screening[suggestion.thresholdName] = suggestion.suggestedValue;
      } else if (config.management.hasOwnProperty(suggestion.thresholdName)) {
        config.management[suggestion.thresholdName] = suggestion.suggestedValue;
      }
      
      // Update user-config.json
      updateUserConfig(suggestion.thresholdName, suggestion.suggestedValue);
      
      applied++;
      log("evolve", `Applied: ${suggestion.thresholdName} = ${suggestion.suggestedValue}`);
    }
  }
  
  if (applied > 0) {
    reloadScreeningThresholds();
  }
  
  return applied;
}

/**
 * Update user-config.json with new threshold
 */
function updateUserConfig(key, value) {
  try {
    const fs = require('fs');
    const path = require('path');
    const configPath = path.join(process.cwd(), 'user-config.json');
    
    let userConfig = {};
    if (fs.existsSync(configPath)) {
      userConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    }
    
    userConfig[key] = value;
    fs.writeFileSync(configPath, JSON.stringify(userConfig, null, 2));
    
    return true;
  } catch (error) {
    log("error", `Failed to update user-config: ${error.message}`);
    return false;
  }
}

/**
 * Get evolution history
 */
export function getEvolutionHistory(thresholdName = null, limit = 10) {
  const filters = { type: 'threshold', limit };
  if (thresholdName) {
    filters.tags = ['evolution', thresholdName];
  } else {
    filters.tags = ['evolution'];
  }
  
  return queryMemories(filters);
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
 * Run evolution cycle
 */
export async function runEvolutionCycle() {
  log("evolve", "Running threshold evolution cycle...");
  
  const suggestions = evolveAllThresholds();
  
  if (suggestions.length === 0) {
    log("evolve", "No threshold optimizations found");
    return { optimized: false };
  }
  
  // Only apply high-confidence suggestions
  const highConfidence = suggestions.filter(s => s.confidence >= 0.7);
  
  if (highConfidence.length > 0) {
    const applied = applyEvolvedThresholds(highConfidence);
    log("evolve", `Applied ${applied} threshold optimizations`);
    return { optimized: true, applied, suggestions };
  } else {
    log("evolve", `Found ${suggestions.length} suggestions but none with high confidence`);
    return { optimized: false, suggestions };
  }
}
