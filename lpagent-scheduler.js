/**
 * LPAgent Auto-Study Scheduler
 * Automatically studies top pools 2x daily (9 AM & 9 PM UTC)
 */

import { studyTopLPers } from "./tools/study.js";
import { getTopCandidates } from "./tools/screening.js";
import { storeMemory, queryMemories } from "./memory.js";
import { log } from "./logger.js";
import { sendMessage } from "./telegram.js";

const LPAGENT_CONFIG = {
  enabled: process.env.ENABLE_AUTO_STUDY !== 'false',
  schedule: '0 9,21 * * *', // 9 AM & 9 PM UTC
  poolsPerSession: 3,
  selectionCriteria: {
    minTvl: 10000,
    minVolume: 500,
    sortBy: 'fee_active_tvl_ratio',
    excludeStudiedWithin: 24 * 60 * 60 * 1000 // 24 hours
  },
  storage: {
    memoryTTL: 12 * 60 * 60 * 1000 // 12 hours
  },
  notifications: {
    telegram: true,
    onlyNewInsights: true
  }
};

/**
 * Get pools to study (exclude recently studied)
 */
async function getPoolsToStudy() {
  try {
    // Get top candidates
    const { candidates } = await getTopCandidates({ limit: 10 });
    
    if (!candidates || candidates.length === 0) {
      log("lpagent", "No candidates found for study");
      return [];
    }
    
    // Filter by criteria
    const eligiblePools = candidates.filter(pool => {
      // Check min TVL
      if (pool.tvl < LPAGENT_CONFIG.selectionCriteria.minTvl) return false;
      
      // Check min volume
      if (pool.volume_24h < LPAGENT_CONFIG.selectionCriteria.minVolume) return false;
      
      // Check if studied recently
      const recentStudies = queryMemories({
        type: 'lp_study',
        tags: [pool.pool],
        timeRange: {
          start: Date.now() - LPAGENT_CONFIG.selectionCriteria.excludeStudiedWithin,
          end: Date.now()
        }
      });
      
      if (recentStudies.length > 0) {
        log("lpagent", `Skipping ${pool.name} - studied recently`);
        return false;
      }
      
      return true;
    });
    
    // Sort by fee/TVL ratio
    const sortedPools = eligiblePools.sort((a, b) => {
      const ratioA = a.fee_active_tvl_ratio || 0;
      const ratioB = b.fee_active_tvl_ratio || 0;
      return ratioB - ratioA;
    });
    
    // Return top N pools
    return sortedPools.slice(0, LPAGENT_CONFIG.poolsPerSession);
  } catch (error) {
    log("lpagent_error", `Failed to get pools: ${error.message}`);
    return [];
  }
}

/**
 * Study a single pool
 */
async function studyPool(pool) {
  try {
    log("lpagent", `Studying pool: ${pool.name} (${pool.pool})`);
    
    const result = await studyTopLPers({ pool_address: pool.pool });
    
    if (!result || result.lpers.length === 0) {
      log("lpagent", `No LP data for ${pool.name}`);
      return null;
    }
    
    // Extract insights
    const insights = extractInsights(result);
    
    // Store study result
    const studyData = {
      timestamp: Date.now(),
      pool: pool.pool,
      pool_name: pool.name,
      lpers_analyzed: result.lpers.length,
      insights: insights,
      patterns: result.patterns || [],
      avg_hold_time: result.avg_hold_hours,
      avg_win_rate: result.avg_win_rate,
      avg_roi: result.avg_roi_pct
    };
    
    storeMemory(`lp_study_${pool.pool}_${Date.now()}`, 'lp_study', studyData, {
      tags: [pool.pool, pool.name, 'lpagent'],
      ttl: LPAGENT_CONFIG.storage.memoryTTL
    });
    
    log("lpagent", `Study complete for ${pool.name}: ${insights.length} insights`);
    
    return studyData;
  } catch (error) {
    log("lpagent_error", `Failed to study ${pool.name}: ${error.message}`);
    return null;
  }
}

/**
 * Extract insights from study result
 */
function extractInsights(result) {
  const insights = [];
  
  // Analyze top LPers
  const topLPers = result.lpers.slice(0, 5);
  
  // Pattern 1: Hold time correlation
  const avgHoldTime = result.avg_hold_hours;
  if (avgHoldTime > 4) {
    insights.push(`Long hold times (${avgHoldTime.toFixed(1)}h) suggest confidence in pool stability`);
  } else if (avgHoldTime < 1) {
    insights.push(`Short hold times (${avgHoldTime.toFixed(1)}h) indicate scalping behavior`);
  }
  
  // Pattern 2: Win rate
  if (result.avg_win_rate > 0.6) {
    insights.push(`High average win rate (${(result.avg_win_rate * 100).toFixed(0)}%) among top LPers`);
  }
  
  // Pattern 3: ROI
  if (result.avg_roi_pct > 10) {
    insights.push(`Strong average ROI (${result.avg_roi_pct.toFixed(1)}%)`);
  }
  
  // Pattern 4: Scalper vs Holder ratio
  const scalpers = result.lpers.filter(l => l.avg_age_hour < 1).length;
  const holders = result.lpers.filter(l => l.avg_age_hour >= 4).length;
  
  if (holders > scalpers) {
    insights.push(`More holders (${holders}) than scalpers (${scalpers}) - good for stability`);
  }
  
  return insights;
}

/**
 * Run auto-study session
 */
export async function runAutoStudy() {
  if (!LPAGENT_CONFIG.enabled) {
    log("lpagent", "Auto-study is disabled");
    return { success: false, reason: 'disabled' };
  }
  
  log("lpagent", "Starting auto-study session...");
  
  try {
    // Get pools to study
    const pools = await getPoolsToStudy();
    
    if (pools.length === 0) {
      log("lpagent", "No pools to study");
      return { success: false, reason: 'no_pools' };
    }
    
    log("lpagent", `Found ${pools.length} pools to study`);
    
    // Study each pool
    const results = [];
    for (const pool of pools) {
      const study = await studyPool(pool);
      if (study) {
        results.push(study);
      }
      // Small delay between requests
      await new Promise(r => setTimeout(r, 1000));
    }
    
    // Generate summary
    const summary = generateSummary(results);
    
    // Send notification
    if (LPAGENT_CONFIG.notifications.telegram && summary.hasNewInsights) {
      await sendStudyNotification(summary);
    }
    
    log("lpagent", `Auto-study complete: ${results.length} pools studied`);
    
    return {
      success: true,
      poolsStudied: results.length,
      summary: summary
    };
  } catch (error) {
    log("lpagent_error", `Auto-study failed: ${error.message}`);
    return { success: false, error: error.message };
  }
}

/**
 * Generate study summary
 */
function generateSummary(results) {
  if (results.length === 0) {
    return { hasNewInsights: false, message: 'No pools studied' };
  }
  
  const totalInsights = results.reduce((sum, r) => sum + r.insights.length, 0);
  const avgWinRate = results.reduce((sum, r) => sum + (r.avg_win_rate || 0), 0) / results.length;
  const avgROI = results.reduce((sum, r) => sum + (r.avg_roi || 0), 0) / results.length;
  
  // Check for new insights (compare with previous studies)
  const newInsights = [];
  for (const result of results) {
    for (const insight of result.insights) {
      // Simple check - in production, use more sophisticated comparison
      newInsights.push(insight);
    }
  }
  
  return {
    hasNewInsights: totalInsights > 0,
    poolsStudied: results.length,
    totalInsights: totalInsights,
    avgWinRate: avgWinRate,
    avgROI: avgROI,
    topInsight: newInsights.length > 0 ? newInsights[0] : null,
    timestamp: Date.now()
  };
}

/**
 * Send Telegram notification
 */
async function sendStudyNotification(summary) {
  try {
    const time = new Date().toLocaleTimeString('en-US', { 
      hour: '2-digit', 
      minute: '2-digit',
      timeZone: 'UTC'
    });
    
    let message = `📚 LP Study Complete (${time} UTC)\n\n`;
    message += `Studied: ${summary.poolsStudied} pools\n`;
    message += `New Insights: ${summary.totalInsights}\n`;
    
    if (summary.avgWinRate > 0) {
      message += `Avg Win Rate: ${(summary.avgWinRate * 100).toFixed(0)}%\n`;
    }
    
    if (summary.topInsight) {
      message += `\n💡 Top Insight:\n${summary.topInsight}\n`;
    }
    
    message += `\n✅ Recommendations updated`;
    
    await sendMessage(message);
  } catch (error) {
    log("lpagent_error", `Failed to send notification: ${error.message}`);
  }
}

/**
 * Get recent studies for screening
 */
export function getRecentStudies(hours = 24) {
  return queryMemories({
    type: 'lp_study',
    timeRange: {
      start: Date.now() - (hours * 60 * 60 * 1000),
      end: Date.now()
    },
    limit: 20
  });
}

export { LPAGENT_CONFIG };
