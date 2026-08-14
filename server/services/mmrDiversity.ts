/**
 * Maximum Marginal Relevance (MMR) for diversity
 * Balances relevance and diversity using the formula:
 * MMR = argmax[λ * sim(Di, Q) - (1-λ) * max(sim(Di, Dj))] for j in selected documents
 */

interface MMRItem {
  item: any;
  relevanceScore: number;
  embedding?: number[];
}

interface MMRResult {
  item: any;
  relevanceScore: number;
  diversityScore: number;
  mmrScore: number;
}

class MMRDiversity {
  private readonly lambda: number = 0.7; // Best practice: 70% relevance, 30% diversity

  /**
   * Apply MMR to select diverse and relevant documents
   */
  selectDiverseDocuments(
    candidates: MMRItem[],
    targetCount: number,
    queryEmbedding?: number[]
  ): MMRResult[] {
    if (candidates.length <= targetCount) {
      // If we have fewer candidates than target, return all with MMR scores
      return candidates.map(candidate => ({
        item: candidate.item,
        relevanceScore: candidate.relevanceScore,
        diversityScore: 1.0, // Max diversity when no comparison needed
        mmrScore: candidate.relevanceScore
      }));
    }

    const selected: MMRResult[] = [];
    const remaining = [...candidates];

    // Select the first document (highest relevance)
    const firstDoc = remaining.splice(0, 1)[0];
    selected.push({
      item: firstDoc.item,
      relevanceScore: firstDoc.relevanceScore,
      diversityScore: 1.0,
      mmrScore: firstDoc.relevanceScore
    });

    // Iteratively select the rest using MMR
    while (selected.length < targetCount && remaining.length > 0) {
      let bestMMRScore = -Infinity;
      let bestIndex = -1;
      let bestDiversityScore = 0;

      for (let i = 0; i < remaining.length; i++) {
        const candidate = remaining[i];
        
        // Calculate maximum similarity to already selected documents
        const maxSimilarity = this.calculateMaxSimilarity(
          candidate,
          selected.map(s => ({ item: s.item, embedding: this.getEmbedding(s.item) || undefined }))
        );

        const diversityScore = 1 - maxSimilarity; // Convert similarity to diversity
        const mmrScore = this.lambda * candidate.relevanceScore - (1 - this.lambda) * maxSimilarity;

        if (mmrScore > bestMMRScore) {
          bestMMRScore = mmrScore;
          bestIndex = i;
          bestDiversityScore = diversityScore;
        }
      }

      if (bestIndex >= 0) {
        const selectedCandidate = remaining.splice(bestIndex, 1)[0];
        selected.push({
          item: selectedCandidate.item,
          relevanceScore: selectedCandidate.relevanceScore,
          diversityScore: bestDiversityScore,
          mmrScore: bestMMRScore
        });
      } else {
        break; // No more candidates
      }
    }

    return selected;
  }

  /**
   * Calculate maximum cosine similarity between a candidate and selected documents
   */
  private calculateMaxSimilarity(
    candidate: MMRItem,
    selectedDocs: Array<{ item: any; embedding?: number[] }>
  ): number {
    if (selectedDocs.length === 0) {
      return 0;
    }

    const candidateEmbedding = candidate.embedding || this.getEmbedding(candidate.item);
    if (!candidateEmbedding) {
      // Fallback: use text-based similarity
      return this.calculateTextSimilarity(candidate, selectedDocs);
    }

    let maxSimilarity = 0;
    
    for (const selectedDoc of selectedDocs) {
      const selectedEmbedding = selectedDoc.embedding || this.getEmbedding(selectedDoc.item);
      if (selectedEmbedding) {
        const similarity = this.cosineSimilarity(candidateEmbedding, selectedEmbedding);
        maxSimilarity = Math.max(maxSimilarity, similarity);
      }
    }

    return maxSimilarity;
  }

  /**
   * Calculate cosine similarity between two embeddings
   */
  private cosineSimilarity(embedding1: number[], embedding2: number[]): number {
    if (embedding1.length !== embedding2.length) {
      return 0;
    }

    let dotProduct = 0;
    let norm1 = 0;
    let norm2 = 0;

    for (let i = 0; i < embedding1.length; i++) {
      dotProduct += embedding1[i] * embedding2[i];
      norm1 += embedding1[i] * embedding1[i];
      norm2 += embedding2[i] * embedding2[i];
    }

    const magnitude = Math.sqrt(norm1) * Math.sqrt(norm2);
    return magnitude === 0 ? 0 : dotProduct / magnitude;
  }

  /**
   * Extract embedding from document item
   */
  private getEmbedding(item: any): number[] | null {
    // CRITICAL FIX: Handle DocumentEmbedding object structure properly
    if (item.embedding?.embedding && Array.isArray(item.embedding.embedding)) {
      return item.embedding.embedding;
    }
    
    // Try various ways to extract embedding from the item
    if (item.embedding && Array.isArray(item.embedding)) {
      return item.embedding;
    }
    
    if (item.chunk?.embedding && Array.isArray(item.chunk.embedding)) {
      return item.chunk.embedding;
    }

    if (item.documentEmbedding?.embedding && Array.isArray(item.documentEmbedding.embedding)) {
      return item.documentEmbedding.embedding;
    }

    return null;
  }

  /**
   * Fallback text-based similarity calculation
   */
  private calculateTextSimilarity(
    candidate: MMRItem,
    selectedDocs: Array<{ item: any }>
  ): number {
    const candidateText = this.extractText(candidate.item).toLowerCase();
    const candidateWords = new Set(candidateText.split(/\s+/));

    let maxSimilarity = 0;

    for (const selectedDoc of selectedDocs) {
      const selectedText = this.extractText(selectedDoc.item).toLowerCase();
      const selectedWords = new Set(selectedText.split(/\s+/));

      // Jaccard similarity
      const intersection = new Set(Array.from(candidateWords).filter(x => selectedWords.has(x)));
      const union = new Set([...Array.from(candidateWords), ...Array.from(selectedWords)]);
      
      const similarity = intersection.size / union.size;
      maxSimilarity = Math.max(maxSimilarity, similarity);
    }

    return maxSimilarity;
  }

  /**
   * Extract text content from document item
   */
  private extractText(item: any): string {
    if (typeof item === 'string') {
      return item;
    }

    if (item.content) {
      return item.content;
    }

    if (item.chunk?.content) {
      return item.chunk.content;
    }

    if (item.title) {
      return item.title;
    }

    return JSON.stringify(item);
  }

  /**
   * Log MMR selection results (disabled to reduce noise)
   */
  logMMRResults(results: MMRResult[], query?: string): void {
    // Logging disabled to reduce noise
  }
}

export const mmrDiversity = new MMRDiversity();