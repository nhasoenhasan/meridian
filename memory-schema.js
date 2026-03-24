/**
 * Memory Schema Definitions
 * Defines all memory types and their structures for the DLMM Agent
 */

export const MEMORY_TYPES = {
  // Context & Data Caching
  SCREENING_RESULT: {
    type: 'screening',
    description: 'Cache screening results to avoid re-fetching',
    defaultTTL: 30 * 60 * 1000, // 30 minutes
    fields: ['pools', 'timestamp', 'filters', 'totalResults']
  },
  
  POOL_ANALYSIS: {
    type: 'pool_analysis',
    description: 'LLM analysis results per pool',
    defaultTTL: 60 * 60 * 1000, // 1 hour
    fields: ['pool', 'analysis', 'metrics', 'timestamp']
  },
  
  PRICE_DATA: {
    type: 'price',
    description: 'Price history and volatility data',
    defaultTTL: 5 * 60 * 1000, // 5 minutes
    fields: ['token', 'prices', 'volatility', 'timestamp']
  },
  
  WALLET_STATE: {
    type: 'wallet',
    description: 'Wallet balance and positions snapshot',
    defaultTTL: 60 * 1000, // 1 minute
    fields: ['balance', 'positions', 'timestamp']
  },
  
  // Decision Tracking
  DECISION: {
    type: 'decision',
    description: 'Every decision made by the agent',
    defaultTTL: null, // Permanent
    fields: ['timestamp', 'cycle', 'action', 'pool', 'reasoning', 'context', 'outcome']
  },
  
  TRADE: {
    type: 'trade',
    description: 'Entry and exit records',
    defaultTTL: null, // Permanent
    fields: ['type', 'pool', 'amount', 'price', 'timestamp', 'tx_hash']
  },
  
  OUTCOME: {
    type: 'outcome',
    description: 'Result of decisions after tracking period',
    defaultTTL: null, // Permanent
    fields: ['decision_id', 'pnl_pct', 'fees_earned', 'holding_time', 'success']
  },
  
  // Learning & Patterns
  PATTERN: {
    type: 'pattern',
    description: 'Recognized patterns from historical data',
    defaultTTL: 7 * 24 * 60 * 60 * 1000, // 7 days
    fields: ['pattern_type', 'conditions', 'outcome_correlation', 'confidence', 'occurrences']
  },
  
  LESSON: {
    type: 'lesson',
    description: 'Lessons learned from trades',
    defaultTTL: null, // Permanent
    fields: ['type', 'context', 'lesson', 'outcome', 'weight', 'recency']
  },
  
  THRESHOLD: {
    type: 'threshold',
    description: 'Dynamic threshold values',
    defaultTTL: 24 * 60 * 60 * 1000, // 24 hours
    fields: ['parameter', 'value', 'confidence', 'based_on_decisions']
  },
  
  // System
  ERROR: {
    type: 'error',
    description: 'Error logs for debugging',
    defaultTTL: 7 * 24 * 60 * 60 * 1000, // 7 days
    fields: ['timestamp', 'error', 'context', 'stack']
  },
  
  METRIC: {
    type: 'metric',
    description: 'Performance metrics snapshots',
    defaultTTL: 30 * 24 * 60 * 60 * 1000, // 30 days
    fields: ['timestamp', 'metric_type', 'value', 'labels']
  }
};

/**
 * Get memory type configuration
 */
export function getMemoryTypeConfig(type) {
  return Object.values(MEMORY_TYPES).find(m => m.type === type);
}

/**
 * Validate memory data against schema
 */
export function validateMemoryData(type, data) {
  const config = getMemoryTypeConfig(type);
  if (!config) {
    throw new Error(`Unknown memory type: ${type}`);
  }
  
  // Check required fields
  for (const field of config.fields) {
    if (!(field in data)) {
      console.warn(`Missing field '${field}' in memory type '${type}'`);
    }
  }
  
  return true;
}

/**
 * Get default TTL for memory type
 */
export function getDefaultTTL(type) {
  const config = getMemoryTypeConfig(type);
  return config?.defaultTTL || null;
}
