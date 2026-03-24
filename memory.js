/**
 * Enhanced Memory System for DLMM Agent
 * Phase 1: Core Infrastructure
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { MEMORY_TYPES, getMemoryTypeConfig, validateMemoryData, getDefaultTTL } from "./memory-schema.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MEMORY_DIR = path.join(__dirname, "data", "memory");

// Ensure memory directory exists
if (!fs.existsSync(MEMORY_DIR)) {
  fs.mkdirSync(MEMORY_DIR, { recursive: true });
}

/**
 * Store a memory entry with type validation
 */
export function storeMemory(key, type, data, options = {}) {
  try {
    // Validate type
    const typeConfig = getMemoryTypeConfig(type);
    if (!typeConfig) {
      throw new Error(`Unknown memory type: ${type}`);
    }
    
    // Validate data
    validateMemoryData(type, data);
    
    const { 
      ttl = getDefaultTTL(type), 
      tags = [],
      metadata = {}
    } = options;
    
    const filePath = path.join(MEMORY_DIR, `${key}.json`);
    
    const entry = {
      key,
      type,
      data,
      created: Date.now(),
      updated: Date.now(),
      ttl: ttl ? Date.now() + ttl : null,
      tags: [...tags, type], // Auto-add type as tag
      accessCount: 0,
      metadata
    };
    
    fs.writeFileSync(filePath, JSON.stringify(entry, null, 2));
    return { success: true, entry };
  } catch (error) {
    console.error(`Failed to store memory '${key}':`, error.message);
    return { success: false, error: error.message };
  }
}

/**
 * Retrieve a memory entry
 */
export function getMemory(key, checkExpired = true) {
  try {
    const filePath = path.join(MEMORY_DIR, `${key}.json`);
    
    if (!fs.existsSync(filePath)) {
      return null;
    }
    
    const entry = JSON.parse(fs.readFileSync(filePath, "utf8"));
    
    // Check TTL
    if (checkExpired && entry.ttl && Date.now() > entry.ttl) {
      fs.unlinkSync(filePath);
      return null;
    }
    
    // Update access count
    entry.accessCount++;
    entry.lastAccessed = Date.now();
    fs.writeFileSync(filePath, JSON.stringify(entry, null, 2));
    
    return entry;
  } catch (error) {
    console.error(`Failed to get memory '${key}':`, error.message);
    return null;
  }
}

/**
 * Get only the data from memory (convenience function)
 */
export function getMemoryData(key, defaultValue = null) {
  const entry = getMemory(key);
  return entry ? entry.data : defaultValue;
}

/**
 * Check if memory exists and is valid
 */
export function hasMemory(key) {
  return getMemory(key, true) !== null;
}

/**
 * Update existing memory
 */
export function updateMemory(key, updates, options = {}) {
  try {
    const entry = getMemory(key, false); // Don't check expiry on update
    if (!entry) {
      return { success: false, error: 'Memory not found' };
    }
    
    // Update data
    if (updates.data) {
      entry.data = { ...entry.data, ...updates.data };
    }
    
    // Update tags
    if (updates.tags) {
      entry.tags = [...new Set([...entry.tags, ...updates.tags])];
    }
    
    // Update metadata
    if (updates.metadata) {
      entry.metadata = { ...entry.metadata, ...updates.metadata };
    }
    
    // Update TTL
    if (options.extendTTL) {
      const typeConfig = getMemoryTypeConfig(entry.type);
      entry.ttl = Date.now() + (options.ttl || typeConfig?.defaultTTL || 3600000);
    }
    
    entry.updated = Date.now();
    
    const filePath = path.join(MEMORY_DIR, `${key}.json`);
    fs.writeFileSync(filePath, JSON.stringify(entry, null, 2));
    
    return { success: true, entry };
  } catch (error) {
    console.error(`Failed to update memory '${key}':`, error.message);
    return { success: false, error: error.message };
  }
}

/**
 * Delete a memory entry
 */
export function deleteMemory(key) {
  try {
    const filePath = path.join(MEMORY_DIR, `${key}.json`);
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
      return { success: true };
    }
    return { success: false, error: 'Memory not found' };
  } catch (error) {
    console.error(`Failed to delete memory '${key}':`, error.message);
    return { success: false, error: error.message };
  }
}

/**
 * Query memories with filters
 */
export function queryMemories(filters = {}) {
  try {
    const {
      type = null,
      tags = [],
      timeRange = null, // { start: timestamp, end: timestamp }
      pool = null,
      outcome = null,
      limit = null,
      sortBy = 'updated', // 'created', 'updated', 'accessCount'
      sortOrder = 'desc'
    } = filters;
    
    const files = fs.readdirSync(MEMORY_DIR).filter(f => f.endsWith('.json'));
    let results = [];
    
    for (const file of files) {
      try {
        const entry = JSON.parse(fs.readFileSync(path.join(MEMORY_DIR, file), "utf8"));
        
        // Filter by type
        if (type && entry.type !== type) continue;
        
        // Filter by tags (must have all specified tags)
        if (tags.length > 0 && !tags.every(tag => entry.tags.includes(tag))) continue;
        
        // Filter by time range
        if (timeRange) {
          if (timeRange.start && entry.created < timeRange.start) continue;
          if (timeRange.end && entry.created > timeRange.end) continue;
        }
        
        // Filter by pool
        if (pool && entry.data?.pool !== pool) continue;
        
        // Filter by outcome
        if (outcome && entry.data?.outcome?.success !== outcome) continue;
        
        results.push(entry);
      } catch (e) {
        // Skip corrupted files
        continue;
      }
    }
    
    // Sort
    results.sort((a, b) => {
      const valA = a[sortBy] || 0;
      const valB = b[sortBy] || 0;
      return sortOrder === 'desc' ? valB - valA : valA - valB;
    });
    
    // Limit
    if (limit) {
      results = results.slice(0, limit);
    }
    
    return results;
  } catch (error) {
    console.error('Failed to query memories:', error.message);
    return [];
  }
}

/**
 * Get memories by tag
 */
export function getMemoriesByTag(tag, limit = null) {
  return queryMemories({ tags: [tag], limit, sortBy: 'updated', sortOrder: 'desc' });
}

/**
 * Clean expired memories
 */
export function cleanExpiredMemories() {
  try {
    const files = fs.readdirSync(MEMORY_DIR).filter(f => f.endsWith('.json'));
    let cleaned = 0;
    const cleanedKeys = [];
    
    for (const file of files) {
      try {
        const filePath = path.join(MEMORY_DIR, file);
        const entry = JSON.parse(fs.readFileSync(filePath, "utf8"));
        
        if (entry.ttl && Date.now() > entry.ttl) {
          fs.unlinkSync(filePath);
          cleaned++;
          cleanedKeys.push(entry.key);
        }
      } catch (e) {
        // Skip corrupted files
        continue;
      }
    }
    
    return { success: true, cleaned, keys: cleanedKeys };
  } catch (error) {
    console.error('Failed to clean expired memories:', error.message);
    return { success: false, error: error.message };
  }
}

/**
 * Get memory statistics
 */
export function getMemoryStats() {
  try {
    const files = fs.readdirSync(MEMORY_DIR).filter(f => f.endsWith('.json'));
    let totalSize = 0;
    let expired = 0;
    const typeCount = {};
    const tagCount = {};
    
    for (const file of files) {
      try {
        const filePath = path.join(MEMORY_DIR, file);
        const stats = fs.statSync(filePath);
        totalSize += stats.size;
        
        const entry = JSON.parse(fs.readFileSync(filePath, "utf8"));
        
        // Count by type
        typeCount[entry.type] = (typeCount[entry.type] || 0) + 1;
        
        // Count by tags
        for (const tag of entry.tags) {
          tagCount[tag] = (tagCount[tag] || 0) + 1;
        }
        
        // Check expired
        if (entry.ttl && Date.now() > entry.ttl) {
          expired++;
        }
      } catch (e) {
        continue;
      }
    }
    
    return {
      success: true,
      totalEntries: files.length,
      expiredEntries: expired,
      totalSizeBytes: totalSize,
      totalSizeKB: (totalSize / 1024).toFixed(2),
      typeDistribution: typeCount,
      tagDistribution: tagCount
    };
  } catch (error) {
    console.error('Failed to get memory stats:', error.message);
    return { success: false, error: error.message };
  }
}

/**
 * Export all memories
 */
export function exportMemories() {
  try {
    const allMemories = queryMemories({});
    return {
      success: true,
      exportedAt: Date.now(),
      count: allMemories.length,
      memories: allMemories
    };
  } catch (error) {
    console.error('Failed to export memories:', error.message);
    return { success: false, error: error.message };
  }
}

/**
 * Import memories
 */
export function importMemories(data, options = {}) {
  try {
    const { overwrite = false } = options;
    let imported = 0;
    let skipped = 0;
    
    for (const entry of data.memories || []) {
      const filePath = path.join(MEMORY_DIR, `${entry.key}.json`);
      
      if (fs.existsSync(filePath) && !overwrite) {
        skipped++;
        continue;
      }
      
      fs.writeFileSync(filePath, JSON.stringify(entry, null, 2));
      imported++;
    }
    
    return { success: true, imported, skipped };
  } catch (error) {
    console.error('Failed to import memories:', error.message);
    return { success: false, error: error.message };
  }
}

/**
 * Get cache hit/miss stats
 */
export function getCacheStats() {
  const memories = queryMemories({});
  let hits = 0;
  let totalAccess = 0;
  
  for (const entry of memories) {
    if (entry.accessCount > 0) {
      hits++;
      totalAccess += entry.accessCount;
    }
  }
  
  return {
    totalMemories: memories.length,
    accessedMemories: hits,
    cacheHitRate: memories.length > 0 ? (hits / memories.length * 100).toFixed(2) : 0,
    totalAccesses: totalAccess,
    avgAccessesPerMemory: hits > 0 ? (totalAccess / hits).toFixed(2) : 0
  };
}

// Export memory types for convenience
export { MEMORY_TYPES, getMemoryTypeConfig, validateMemoryData, getDefaultTTL };
