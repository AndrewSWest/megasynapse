/**
 * BM25 keyword search implementation for hybrid RAG
 */
import { DocumentChunk } from '@shared/schema';

export interface BM25Document {
  chunkId: number;
  text: string;
  tokens: string[];
  termFreqs: Map<string, number>;
}

export interface BM25SearchResult {
  chunkId: number;
  score: number;
}

export class BM25Search {
  private documents: Map<number, BM25Document> = new Map();
  private documentFreqs: Map<string, number> = new Map(); // How many documents contain each term
  private averageDocumentLength = 0;
  private totalDocuments = 0;
  
  // BM25 parameters
  private readonly k1 = 1.5; // Controls term frequency saturation
  private readonly b = 0.75; // Controls length normalization

  /**
   * Add or update a document in the BM25 index
   */
  addDocument(chunkId: number, text: string): void {
    // Remove old document if it exists
    this.removeDocument(chunkId);

    // Tokenize and process text
    const tokens = this.tokenize(text);
    const termFreqs = this.calculateTermFrequencies(tokens);

    const document: BM25Document = {
      chunkId,
      text,
      tokens,
      termFreqs
    };

    this.documents.set(chunkId, document);

    // Update document frequencies
    const uniqueTerms = Array.from(new Set(tokens));
    for (const term of uniqueTerms) {
      this.documentFreqs.set(term, (this.documentFreqs.get(term) || 0) + 1);
    }

    this.updateStats();
  }

  /**
   * Remove a document from the BM25 index
   */
  removeDocument(chunkId: number): void {
    const document = this.documents.get(chunkId);
    if (!document) return;

    // Update document frequencies
    const uniqueTerms = Array.from(new Set(document.tokens));
    for (const term of uniqueTerms) {
      const currentFreq = this.documentFreqs.get(term) || 0;
      if (currentFreq <= 1) {
        this.documentFreqs.delete(term);
      } else {
        this.documentFreqs.set(term, currentFreq - 1);
      }
    }

    this.documents.delete(chunkId);
    this.updateStats();
  }

  /**
   * Search for documents matching the query
   */
  search(query: string, limit: number = 10): BM25SearchResult[] {
    if (this.documents.size === 0) {
      return [];
    }

    const queryTerms = this.tokenize(query);
    const scores: BM25SearchResult[] = [];

    for (const [chunkId, document] of Array.from(this.documents.entries())) {
      const score = this.calculateBM25Score(queryTerms, document);
      if (score > 0) {
        scores.push({ chunkId, score });
      }
    }

    // Sort by score descending and limit results
    return scores
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }

  /**
   * Get statistics about the search index
   */
  getStats(): {
    totalDocuments: number;
    totalTerms: number;
    averageDocumentLength: number;
  } {
    return {
      totalDocuments: this.totalDocuments,
      totalTerms: this.documentFreqs.size,
      averageDocumentLength: this.averageDocumentLength
    };
  }

  /**
   * Clear all documents from the index
   */
  clear(): void {
    this.documents.clear();
    this.documentFreqs.clear();
    this.averageDocumentLength = 0;
    this.totalDocuments = 0;
  }

  /**
   * Tokenize text into lowercase terms
   */
  private tokenize(text: string): string[] {
    return text
      .toLowerCase()
      .replace(/[^\w\s-]/g, ' ') // Replace punctuation with spaces (keep hyphens)
      .split(/\s+/)
      .filter(token => token.length > 2) // Filter out very short tokens
      .map(token => token.trim())
      .filter(token => token.length > 0);
  }

  /**
   * Calculate term frequencies in a document
   */
  private calculateTermFrequencies(tokens: string[]): Map<string, number> {
    const termFreqs = new Map<string, number>();
    
    for (const token of tokens) {
      termFreqs.set(token, (termFreqs.get(token) || 0) + 1);
    }
    
    return termFreqs;
  }

  /**
   * Calculate BM25 score for a document given query terms
   */
  private calculateBM25Score(queryTerms: string[], document: BM25Document): number {
    let score = 0;
    const documentLength = document.tokens.length;

    for (const term of queryTerms) {
      const termFreq = document.termFreqs.get(term) || 0;
      if (termFreq === 0) continue;

      const documentFreq = this.documentFreqs.get(term) || 0;
      if (documentFreq === 0) continue;

      // IDF calculation: log((N - df + 0.5) / (df + 0.5))
      const idf = Math.log((this.totalDocuments - documentFreq + 0.5) / (documentFreq + 0.5));
      
      // TF calculation with BM25 normalization
      const tf = (termFreq * (this.k1 + 1)) / 
                 (termFreq + this.k1 * (1 - this.b + this.b * (documentLength / this.averageDocumentLength)));

      score += idf * tf;
    }

    return score;
  }

  /**
   * Update statistics after document changes
   */
  private updateStats(): void {
    this.totalDocuments = this.documents.size;
    
    if (this.totalDocuments === 0) {
      this.averageDocumentLength = 0;
      return;
    }

    let totalLength = 0;
    for (const document of Array.from(this.documents.values())) {
      totalLength += document.tokens.length;
    }
    
    this.averageDocumentLength = totalLength / this.totalDocuments;
  }
}

export const bm25Search = new BM25Search();