import { pipeline, env } from '@xenova/transformers';

// CRITICAL FIX: Enable remote models if no cache exists, with env flag control  
const CROSS_ENCODER_ENABLED = process.env.CROSS_ENCODER_ENABLED !== 'false';
if (env) {
  env.allowRemoteModels = CROSS_ENCODER_ENABLED && (process.env.CROSS_ENCODER_ALLOW_REMOTE !== 'false');
  env.allowLocalModels = true;
}

interface CrossEncoderScore {
  index: number;
  score: number;
  confidence: number;
}

class CrossEncoder {
  private model: any = null;
  private isInitialized = false;
  private initPromise: Promise<void> | null = null;

  /**
   * Initialize the cross-encoder model
   */
  private async initialize(): Promise<void> {
    if (this.initPromise) {
      return this.initPromise;
    }

    this.initPromise = this.loadModel();
    return this.initPromise;
  }

  private async loadModel(): Promise<void> {
    try {
      // Use a lightweight cross-encoder model for passage ranking
      this.model = await pipeline(
        'text-classification',
        'cross-encoder/ms-marco-MiniLM-L-2-v2',
        {
          device: 'cpu', // Use CPU for compatibility
          revision: 'main'
        }
      );
      
      this.isInitialized = true;
    } catch (error) {
      this.model = null;
      this.isInitialized = true;
    }
  }

  /**
   * Rerank a list of documents for a given query
   */
  async rerank(
    query: string, 
    documents: Array<{ content: string; [key: string]: any }>,
    topK: number = 10
  ): Promise<Array<{ item: any; score: number; confidence: number }>> {
    await this.initialize();

    if (!this.model) {
      // Fallback: use simple text overlap scoring
      return this.fallbackRerank(query, documents, topK);
    }

    try {
      // Prepare query-document pairs for batch processing
      const pairs = documents.map((doc, index) => ({
        text: `${query} [SEP] ${doc.content.substring(0, 512)}`, // Truncate for performance
        index
      }));

      // Batch process in chunks to avoid memory issues
      const batchSize = 16;
      const scores: CrossEncoderScore[] = [];

      for (let i = 0; i < pairs.length; i += batchSize) {
        const batch = pairs.slice(i, i + batchSize);
        const batchTexts = batch.map(p => p.text);
        
        const results = await this.model(batchTexts);
        
        // Process results (assuming binary classification with relevance score)
        for (let j = 0; j < results.length; j++) {
          const result = Array.isArray(results[j]) ? results[j] : results;
          const relevanceScore = this.extractRelevanceScore(result);
          
          scores.push({
            index: batch[j].index,
            score: relevanceScore,
            confidence: Math.abs(relevanceScore - 0.5) * 2 // Convert to confidence [0-1]
          });
        }
      }

      // Sort by score and return top K
      const rankedResults = scores
        .sort((a, b) => b.score - a.score)
        .slice(0, topK)
        .map(scoreItem => ({
          item: documents[scoreItem.index],
          score: scoreItem.score,
          confidence: scoreItem.confidence
        }));

      return rankedResults;

    } catch (error) {
      return this.fallbackRerank(query, documents, topK);
    }
  }

  /**
   * Extract relevance score from model output
   */
  private extractRelevanceScore(result: any): number {
    if (Array.isArray(result)) {
      // Find the "POSITIVE" or high-score label
      const positiveResult = result.find(r => 
        r.label === 'POSITIVE' || r.label === '1' || r.label === 'RELEVANT'
      );
      if (positiveResult) {
        return positiveResult.score;
      }
      // Fallback: use the highest score
      return Math.max(...result.map((r: any) => r.score || 0));
    }
    
    // Single score
    return typeof result === 'number' ? result : (result.score || 0);
  }

  /**
   * Fallback reranking using simple text overlap
   */
  private fallbackRerank(
    query: string,
    documents: Array<{ content: string; [key: string]: any }>,
    topK: number
  ): Array<{ item: any; score: number; confidence: number }> {
    const queryTokens = query.toLowerCase().split(/\s+/);
    
    const scored = documents.map((doc, index) => {
      const docTokens = doc.content.toLowerCase().split(/\s+/);
      const overlap = queryTokens.filter(token => docTokens.includes(token)).length;
      const score = overlap / Math.max(queryTokens.length, 1);
      
      return {
        item: doc,
        score,
        confidence: score,
        index
      };
    });

    const rankedResults = scored
      .sort((a, b) => b.score - a.score)
      .slice(0, topK);

    return rankedResults;
  }


  /**
   * Check if the model is ready
   */
  isReady(): boolean {
    return this.isInitialized;
  }
}

// Singleton instance
export const crossEncoder = new CrossEncoder();