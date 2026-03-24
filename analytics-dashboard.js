/**
 * Performance Analytics Dashboard
 * Provides insights and metrics for the trading bot
 */

import { queryMemories, getMemoryStats } from "./memory.js";
import { log } from "./logger.js";

/**
 * Get comprehensive performance metrics
 */
export function getPerformanceMetrics(timeframe = '7d') {
  const decisions = queryMemories({
    type: 'decision',
    timeRange: getTimeRange(timeframe),
    limit: 200
  });
  
  const trades = queryMemories({
    type: 'trade',
    timeRange: getTimeRange(timeframe),
    limit: 200
  });
  
  return {
    overview: getOverviewMetrics(decisions),
    trading: getTradingMetrics(trades, decisions),
    efficiency: getEfficiencyMetrics(),
    memory: getMemoryStats(),
    patterns: getPatternMetrics(decisions),
    recommendations: generateRecommendations(decisions)
  };
}

/**
 * Get overview metrics
 */
function getOverviewMetrics(decisions) {
  if (decisions.length === 0) {
    return { message: "No data available for this timeframe" };
  }
  
  const completedDecisions = decisions.filter(d => d.data?.outcome);
  const successfulDecisions = completedDecisions.filter(d => d.data.outcome.success);
  
  const totalPnl = completedDecisions.reduce((sum, d) => 
    sum + (d.data.outcome.pnl_pct || 0), 0);
  
  const avgPnl = completedDecisions.length > 0 
    ? totalPnl / completedDecisions.length 
    : 0;
  
  return {
    totalDecisions: decisions.length,
    completedTrades: completedDecisions.length,
    winRate: completedDecisions.length > 0 
      ? (successfulDecisions.length / completedDecisions.length * 100).toFixed(1) + '%'
      : 'N/A',
    totalPnL: totalPnl.toFixed(2) + '%',
    averagePnL: avgPnl.toFixed(2) + '%',
    bestTrade: Math.max(...completedDecisions.map(d => d.data.outcome?.pnl_pct || 0)).toFixed(2) + '%',
    worstTrade: Math.min(...completedDecisions.map(d => d.data.outcome?.pnl_pct || 0)).toFixed(2) + '%'
  };
}

/**
 * Get trading metrics
 */
function getTradingMetrics(trades, decisions) {
  const deployTrades = trades.filter(t => t.data?.action === 'deploy_position');
  const closeTrades = trades.filter(t => t.data?.action === 'close_position');
  const claimTrades = trades.filter(t => t.data?.action === 'claim_fees');
  
  const successfulDeploys = deployTrades.filter(t => t.data?.result === 'success');
  const failedDeploys = deployTrades.filter(t => t.data?.result === 'failed');
  
  // Calculate holding times
  const holdingTimes = [];
  for (const close of closeTrades) {
    const matchingDeploy = deployTrades.find(d => 
      d.data.args?.pool === close.data.args?.position_address
    );
    if (matchingDeploy) {
      const holdTime = close.data.timestamp - matchingDeploy.data.timestamp;
      holdingTimes.push(holdTime);
    }
  }
  
  const avgHoldTime = holdingTimes.length > 0 
    ? holdingTimes.reduce((a, b) => a + b, 0) / holdingTimes.length 
    : 0;
  
  return {
    totalDeploys: deployTrades.length,
    successfulDeploys: successfulDeploys.length,
    failedDeploys: failedDeploys.length,
    successRate: deployTrades.length > 0 
      ? (successfulDeploys.length / deployTrades.length * 100).toFixed(1) + '%'
      : 'N/A',
    totalCloses: closeTrades.length,
    totalClaims: claimTrades.length,
    averageHoldTime: formatDuration(avgHoldTime)
  };
}

/**
 * Get efficiency metrics
 */
function getEfficiencyMetrics() {
  const memoryStats = getMemoryStats();
  
  // Calculate token savings from caching
  const cachedDecisions = queryMemories({
    type: 'decision',
    limit: 100
  }).filter(d => d.accessCount > 1);
  
  const estimatedTokenSavings = cachedDecisions.length * 2000; // Approx 2000 tokens per cached decision
  
  return {
    memoryEntries: memoryStats.totalEntries,
    memorySizeKB: memoryStats.totalSizeKB,
    cacheHitRate: calculateCacheHitRate(),
    estimatedTokenSavings: estimatedTokenSavings.toLocaleString(),
    costSavingsUSD: (estimatedTokenSavings / 1000000 * 2.5).toFixed(3) // Assuming $2.5 per 1M tokens
  };
}

/**
 * Get pattern metrics
 */
function getPatternMetrics(decisions) {
  const patterns = queryMemories({
    type: 'pattern',
    limit: 20
  });
  
  const highConfidencePatterns = patterns.filter(p => p.data.confidence >= 0.7);
  
  return {
    totalPatterns: patterns.length,
    highConfidencePatterns: highConfidencePatterns.length,
    topPatterns: highConfidencePatterns
      .slice(0, 5)
      .map(p => ({
        type: p.data.type,
        pattern: p.data.pattern,
        confidence: (p.data.confidence * 100).toFixed(0) + '%'
      }))
  };
}

/**
 * Calculate cache hit rate
 */
function calculateCacheHitRate() {
  const decisions = queryMemories({ type: 'decision', limit: 100 });
  if (decisions.length === 0) return '0%';
  
  const accessed = decisions.filter(d => d.accessCount > 0).length;
  return ((accessed / decisions.length) * 100).toFixed(1) + '%';
}

/**
 * Generate recommendations
 */
function generateRecommendations(decisions) {
  const recommendations = [];
  
  // Check win rate
  const completed = decisions.filter(d => d.data?.outcome);
  const successful = completed.filter(d => d.data.outcome.success);
  const winRate = completed.length > 0 ? successful.length / completed.length : 0;
  
  if (winRate < 0.4) {
    recommendations.push({
      priority: 'high',
      category: 'risk',
      message: 'Win rate below 40%. Consider tightening entry criteria or reducing position sizes.',
      action: 'Review screening thresholds'
    });
  }
  
  // Check for consecutive losses
  let consecutiveLosses = 0;
  for (let i = decisions.length - 1; i >= 0; i--) {
    if (decisions[i].data?.outcome && !decisions[i].data.outcome.success) {
      consecutiveLosses++;
    } else {
      break;
    }
  }
  
  if (consecutiveLosses >= 3) {
    recommendations.push({
      priority: 'high',
      category: 'risk',
      message: `3+ consecutive losses detected. Consider pausing trading and reviewing strategy.`,
      action: 'Pause and analyze recent trades'
    });
  }
  
  // Check memory usage
  const stats = getMemoryStats();
  if (stats.totalEntries > 1000) {
    recommendations.push({
      priority: 'medium',
      category: 'maintenance',
      message: 'Memory storage growing large. Consider cleaning old entries.',
      action: 'Run memory cleanup'
    });
  }
  
  return recommendations;
}

/**
 * Format duration
 */
function formatDuration(ms) {
  if (ms === 0) return 'N/A';
  
  const hours = Math.floor(ms / (1000 * 60 * 60));
  const minutes = Math.floor((ms % (1000 * 60 * 60)) / (1000 * 60));
  
  if (hours > 0) {
    return `${hours}h ${minutes}m`;
  }
  return `${minutes}m`;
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
 * Display dashboard in CLI
 */
export function displayDashboard(timeframe = '7d') {
  const metrics = getPerformanceMetrics(timeframe);
  
  console.log('\n╔══════════════════════════════════════════════════════════╗');
  console.log('║           PERFORMANCE ANALYTICS DASHBOARD                ║');
  console.log('╚══════════════════════════════════════════════════════════╝\n');
  
  console.log('📊 OVERVIEW');
  console.log('─'.repeat(50));
  Object.entries(metrics.overview).forEach(([key, value]) => {
    console.log(`  ${key.padEnd(20)}: ${value}`);
  });
  
  console.log('\n💰 TRADING METRICS');
  console.log('─'.repeat(50));
  Object.entries(metrics.trading).forEach(([key, value]) => {
    console.log(`  ${key.padEnd(20)}: ${value}`);
  });
  
  console.log('\n⚡ EFFICIENCY');
  console.log('─'.repeat(50));
  Object.entries(metrics.efficiency).forEach(([key, value]) => {
    console.log(`  ${key.padEnd(20)}: ${value}`);
  });
  
  console.log('\n🧠 PATTERNS');
  console.log('─'.repeat(50));
  console.log(`  Total Patterns: ${metrics.patterns.totalPatterns}`);
  console.log(`  High Confidence: ${metrics.patterns.highConfidencePatterns}`);
  
  if (metrics.patterns.topPatterns.length > 0) {
    console.log('  Top Patterns:');
    metrics.patterns.topPatterns.forEach((p, i) => {
      console.log(`    ${i + 1}. ${p.type} (${p.confidence})`);
    });
  }
  
  if (metrics.recommendations.length > 0) {
    console.log('\n⚠️  RECOMMENDATIONS');
    console.log('─'.repeat(50));
    metrics.recommendations.forEach((rec, i) => {
      const icon = rec.priority === 'high' ? '🔴' : '🟡';
      console.log(`  ${icon} ${rec.message}`);
      console.log(`     Action: ${rec.action}\n`);
    });
  }
  
  console.log('\n' + '═'.repeat(58) + '\n');
  
  return metrics;
}

/**
 * Export metrics to JSON
 */
export function exportMetrics(filename = null) {
  const metrics = getPerformanceMetrics('30d');
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const fname = filename || `metrics_${timestamp}.json`;
  
  const fs = require('fs');
  fs.writeFileSync(fname, JSON.stringify(metrics, null, 2));
  
  log("analytics", `Metrics exported to ${fname}`);
  return fname;
}
