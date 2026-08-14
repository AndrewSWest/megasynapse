/**
 * Query preprocessing service for RAG system
 * Normalizes and expands user queries for better document matching
 */

export interface ProcessedQuery {
  original: string;
  normalized: string;
  expanded: string[];
  concepts: string[];
}

export interface QueryExpansionRule {
  terms: string[];
  synonyms: string[];
  related: string[];
}

class QueryPreprocessor {
  private expansionRules: QueryExpansionRule[] = [
    // Fundraising and investment
    {
      terms: ['raising money', 'raise money', 'fundraising', 'raise capital', 'get funding'],
      synonyms: ['fundraising', 'investment', 'capital raising', 'funding', 'financing'],
      related: ['venture capital', 'angel investment', 'seed funding', 'series a', 'investment round']
    },
    
    // Investors
    {
      terms: ['investor', 'investors', 'vc', 'venture capitalist'],
      synonyms: ['investor', 'VC', 'venture capitalist', 'angel investor', 'fund'],
      related: ['limited partner', 'LP', 'general partner', 'GP', 'investment firm']
    },
    
    // Business and company
    {
      terms: ['startup', 'company', 'business', 'venture'],
      synonyms: ['startup', 'company', 'business', 'venture', 'enterprise'],
      related: ['early stage', 'growth stage', 'scale up', 'unicorn']
    },
    
    // Product and development
    {
      terms: ['product', 'mvp', 'minimum viable product', 'solution'],
      synonyms: ['product', 'MVP', 'minimum viable product', 'solution', 'offering'],
      related: ['product market fit', 'PMF', 'user experience', 'feature', 'development']
    },
    
    // Market and industry
    {
      terms: ['market', 'industry', 'sector', 'space'],
      synonyms: ['market', 'industry', 'sector', 'space', 'vertical'],
      related: ['target market', 'addressable market', 'TAM', 'SAM', 'competition']
    },
    
    // Legal and financial
    {
      terms: ['equity', 'shares', 'ownership', 'stock', 'valuation'],
      synonyms: ['equity', 'shares', 'ownership', 'stock', 'valuation', 'cap table'],
      related: ['dilution', 'SAFE', 'convertible', 'preferred shares', 'common stock']
    },
    
    // Pitch and presentation
    {
      terms: ['pitch', 'pitch deck', 'presentation', 'demo'],
      synonyms: ['pitch', 'pitch deck', 'presentation', 'deck', 'demo'],
      related: ['storytelling', 'narrative', 'slides', 'executive summary']
    },
    
    // Traction and growth
    {
      terms: ['traction', 'growth', 'metrics', 'kpis'],
      synonyms: ['traction', 'growth', 'metrics', 'KPIs', 'performance'],
      related: ['revenue', 'users', 'engagement', 'retention', 'acquisition']
    },
    
    // Team and leadership
    {
      terms: ['team', 'founder', 'co-founder', 'leadership'],
      synonyms: ['team', 'founder', 'co-founder', 'leadership', 'management'],
      related: ['hiring', 'talent', 'culture', 'vision', 'execution']
    },
    
    // Due diligence and process
    {
      terms: ['due diligence', 'dd', 'term sheet', 'closing'],
      synonyms: ['due diligence', 'DD', 'term sheet', 'closing', 'negotiation'],
      related: ['data room', 'legal documents', 'valuation', 'timeline']
    }
  ];

  /**
   * Process a user query by normalizing and expanding it
   */
  processQuery(query: string): ProcessedQuery {
    const normalized = this.normalizeQuery(query);
    const { expanded, concepts } = this.expandQuery(normalized);
    
    return {
      original: query,
      normalized,
      expanded,
      concepts
    };
  }

  /**
   * Normalize a query string
   */
  private normalizeQuery(query: string): string {
    return query
      .toLowerCase()
      .trim()
      .replace(/\s+/g, ' ') // Replace multiple spaces with single space
      .replace(/[^\w\s-]/g, ' ') // Replace special chars with space (keep hyphens)
      .replace(/\s+/g, ' ') // Clean up spaces again
      .trim();
  }

  /**
   * Expand a query with synonyms and related terms
   */
  private expandQuery(normalizedQuery: string): { expanded: string[]; concepts: string[] } {
    const queryTerms = normalizedQuery.split(' ');
    const expanded = new Set<string>([normalizedQuery]);
    const concepts = new Set<string>();

    // Find matching expansion rules
    for (const rule of this.expansionRules) {
      let ruleMatches = false;
      
      // Check if any rule terms match the query using word boundaries
      for (const term of rule.terms) {
        if (this.containsWords(normalizedQuery, term.toLowerCase())) {
          ruleMatches = true;
          break;
        }
      }
      
      if (ruleMatches) {
        // Add synonyms as direct query variations
        rule.synonyms.forEach(synonym => {
          expanded.add(synonym.toLowerCase());
          expanded.add(normalizedQuery.replace(/\b(raising money|raise money|fundraising)\b/g, synonym.toLowerCase()));
        });
        
        // Add related terms as concepts
        rule.related.forEach(related => {
          concepts.add(related.toLowerCase());
        });
      }
    }

    // Generate phrase variations
    this.generatePhraseVariations(normalizedQuery).forEach(variation => {
      expanded.add(variation);
    });

    return {
      expanded: Array.from(expanded),
      concepts: Array.from(concepts)
    };
  }

  /**
   * Check if query contains all words from a term using word boundaries
   */
  private containsWords(query: string, term: string): boolean {
    const termWords = term.split(' ');
    
    return termWords.every(word => {
      // Use word boundaries to avoid false positives like "sam" matching "sample"
      const regex = new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
      return regex.test(query);
    });
  }

  /**
   * Generate common phrase variations
   */
  private generatePhraseVariations(query: string): string[] {
    const variations: string[] = [];
    
    // Question to statement conversions
    if (query.startsWith('how to ')) {
      variations.push(query.replace('how to ', ''));
      variations.push(query.replace('how to ', 'guide to '));
      variations.push(query.replace('how to ', 'steps to '));
    }
    
    if (query.startsWith('what is ')) {
      variations.push(query.replace('what is ', ''));
      variations.push(query.replace('what is ', 'definition of '));
      variations.push(query.replace('what is ', 'explanation of '));
    }
    
    if (query.startsWith('why ')) {
      variations.push(query.replace('why ', 'reasons for '));
      variations.push(query.replace('why ', 'benefits of '));
    }
    
    // Add gerund variations
    if (query.includes(' to ')) {
      variations.push(query.replace(' to ', ' for '));
      variations.push(query.replace(' to ', 'ing '));
    }
    
    return variations;
  }

  /**
   * Create search queries for multiple embedding searches
   */
  createSearchQueries(processedQuery: ProcessedQuery): string[] {
    const searchQueries = new Set<string>();
    
    // Original and normalized
    searchQueries.add(processedQuery.original);
    searchQueries.add(processedQuery.normalized);
    
    // Top expanded terms (limit to prevent too many searches)
    processedQuery.expanded.slice(0, 3).forEach(expanded => {
      searchQueries.add(expanded);
    });
    
    // Combine query with key concepts
    processedQuery.concepts.slice(0, 2).forEach(concept => {
      searchQueries.add(`${processedQuery.normalized} ${concept}`);
    });
    
    return Array.from(searchQueries);
  }

  /**
   * Create BM25-optimized keyword queries from processed query or raw string
   * Generates concise keyword combinations optimized for BM25 search
   */
  createBM25Queries(input: ProcessedQuery | string): string[] {
    const bm25Queries = new Set<string>();
    const processedQuery = typeof input === 'string' ? this.processQuery(input) : input;
    const original = processedQuery.original.toLowerCase();
    
    // Extract keywords by removing stopwords and common phrases
    const keywords = this.extractKeywords(processedQuery.normalized);
    
    // Add domain-specific mappings and boosts
    const enhancedKeywords = this.addDomainMappings(keywords, original);
    
    // Generate 2-4 targeted keyword combinations
    this.generateBM25Combinations(enhancedKeywords, original).forEach(query => {
      bm25Queries.add(query);
    });
    
    // Fallback: simple keywordified original query
    if (bm25Queries.size === 0) {
      bm25Queries.add(this.keywordify(processedQuery.normalized));
    }
    
    return Array.from(bm25Queries).slice(0, 4); // Limit to 4 variants
  }

  /**
   * Extract meaningful keywords by removing stopwords
   */
  private extractKeywords(text: string): string[] {
    const stopwords = new Set([
      'what', 'are', 'the', 'main', 'to', 'with', 'for', 'in', 'on', 'at', 'by', 'is', 'and', 'or', 
      'but', 'of', 'a', 'an', 'this', 'that', 'these', 'those', 'how', 'why', 'when', 'where', 'who',
      'reasons', 'ways', 'methods', 'benefits', 'advantages'
    ]);
    
    return text.split(/\s+/)
      .filter(word => word.length > 2 && !stopwords.has(word))
      .map(word => word.replace(/s$/, '')); // Simple stemming: remove trailing 's'
  }

  /**
   * Add domain-specific keyword mappings and boosts
   */
  private addDomainMappings(keywords: string[], originalQuery: string): string[] {
    const enhanced = new Set(keywords);
    
    // Angel investor mappings
    if (originalQuery.includes('angel')) {
      enhanced.add('angel');
      enhanced.add('investor');
      enhanced.add('funding');
      if (originalQuery.includes('reason') || originalQuery.includes('work')) {
        enhanced.add('benefit');
        enhanced.add('advantage');
      }
    }
    
    // Fundraising mappings
    if (originalQuery.includes('rais') || originalQuery.includes('fund')) {
      enhanced.add('fundraising');
      enhanced.add('capital');
      enhanced.add('investment');
    }
    
    // Startup/business mappings
    if (originalQuery.includes('startup') || originalQuery.includes('business')) {
      enhanced.add('startup');
      enhanced.add('entrepreneur');
      enhanced.add('founder');
    }
    
    return Array.from(enhanced);
  }

  /**
   * Generate effective BM25 keyword combinations
   */
  private generateBM25Combinations(keywords: string[], originalQuery: string): string[] {
    const combinations: string[] = [];
    
    if (keywords.length === 0) return combinations;
    
    // Single most important keywords
    combinations.push(keywords.slice(0, 3).join(' '));
    
    // Domain-specific combinations
    if (keywords.includes('angel')) {
      combinations.push('angel investor');
      combinations.push('angel funding');
      if (keywords.some(k => ['benefit', 'advantage', 'reason'].includes(k))) {
        combinations.push('angel investor benefit');
      }
    }
    
    // Two-word combinations from top keywords
    for (let i = 0; i < Math.min(2, keywords.length); i++) {
      for (let j = i + 1; j < Math.min(3, keywords.length); j++) {
        combinations.push(`${keywords[i]} ${keywords[j]}`);
      }
    }
    
    return combinations;
  }

  /**
   * Convert natural language to keyword-optimized string
   */
  private keywordify(text: string): string {
    return this.extractKeywords(text).slice(0, 4).join(' ');
  }

  /**
   * Debug information about query processing
   */
  getDebugInfo(processedQuery: ProcessedQuery): {
    originalLength: number;
    expandedCount: number;
    conceptsCount: number;
    searchQueriesCount: number;
  } {
    const searchQueries = this.createSearchQueries(processedQuery);
    
    return {
      originalLength: processedQuery.original.length,
      expandedCount: processedQuery.expanded.length,
      conceptsCount: processedQuery.concepts.length,
      searchQueriesCount: searchQueries.length
    };
  }
}

export const queryPreprocessor = new QueryPreprocessor();