/**
 * Reciprocal Rank Fusion (RRF)
 * Combines multiple ranked lists using the formula: score = sum(1/(k + rank))
 * where k is a constant (typically 60) and rank starts from 1
 */

interface RankedItem {
  id: string;
  item: any;
  rank: number;
  originalScore?: number;
}

interface FusedItem {
  id: string;
  item: any;
  rrfScore: number;
  ranks: { [source: string]: number };
  originalScores: { [source: string]: number };
}

class RRFFusion {
  private readonly k: number = 60; // Standard RRF constant

  /**
   * Fuse multiple ranked lists using Reciprocal Rank Fusion
   */
  fuse(rankedLists: { [source: string]: RankedItem[] }): FusedItem[] {
    const itemMap = new Map<string, FusedItem>();
    
    // Process each ranked list
    for (const [source, items] of Object.entries(rankedLists)) {
      items.forEach((rankedItem, index) => {
        const rank = index + 1; // Rank starts from 1
        const rrfContribution = 1 / (this.k + rank);
        
        const existingItem = itemMap.get(rankedItem.id);
        
        if (existingItem) {
          // Add to existing item
          existingItem.rrfScore += rrfContribution;
          existingItem.ranks[source] = rank;
          if (rankedItem.originalScore !== undefined) {
            existingItem.originalScores[source] = rankedItem.originalScore;
          }
        } else {
          // Create new item
          const fusedItem: FusedItem = {
            id: rankedItem.id,
            item: rankedItem.item,
            rrfScore: rrfContribution,
            ranks: { [source]: rank },
            originalScores: rankedItem.originalScore !== undefined 
              ? { [source]: rankedItem.originalScore } 
              : {}
          };
          itemMap.set(rankedItem.id, fusedItem);
        }
      });
    }

    // Sort by RRF score (descending) and return as array
    return Array.from(itemMap.values())
      .sort((a, b) => b.rrfScore - a.rrfScore);
  }

  /**
   * Helper method to create a ranked item with unique ID
   */
  createRankedItem(
    item: any, 
    idGenerator: (item: any) => string,
    originalScore?: number
  ): RankedItem {
    return {
      id: idGenerator(item),
      item,
      rank: 0, // Will be set during fusion
      originalScore
    };
  }

  /**
   * Log fusion results for debugging (disabled to reduce noise)
   */
  logFusionResults(
    fusedResults: FusedItem[], 
    topN: number = 10,
    query?: string
  ): void {
    // Logging disabled to reduce noise
  }
}

export const rrfFusion = new RRFFusion();