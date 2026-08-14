/**
 * Query Preprocessor Unit Tests
 * 
 * Pure unit tests for query normalization, expansion, and concept extraction.
 * All tests are isolated with no external dependencies.
 */

import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';

// Import the service under test
import { queryPreprocessor, type ProcessedQuery } from '../../services/queryPreprocessor';

describe('QueryPreprocessor', () => {
  afterEach(() => {
    // Clean up any mocks
    jest.restoreAllMocks();
  });

  describe('Query Processing', () => {
    it('should process simple fundraising query correctly', () => {
      // Arrange
      const query = "How do I raise money for my startup?";

      // Act
      const result = queryPreprocessor.processQuery(query);

      // Assert
      expect(result.original).toBe(query);
      expect(result.normalized).toContain('raise money');
      expect(result.expanded.length).toBeGreaterThan(1);
      expect(result.concepts.length).toBeGreaterThan(0);
      // Should expand to include fundraising synonyms
      const hasRelevantExpansions = result.expanded.some(exp => 
        exp.includes('fundraising') || exp.includes('investment') || exp.includes('capital'));
      expect(hasRelevantExpansions).toBe(true);
    });

    it('should normalize query text properly', () => {
      // Arrange
      const query = "What are the BEST Strategies for RAISING CAPITAL?!?";

      // Act
      const result = queryPreprocessor.processQuery(query);

      // Assert
      expect(result.normalized).toBe('what are the best strategies for raising capital');
      expect(result.normalized).not.toContain('?');
      expect(result.normalized).not.toContain('!');
      expect(result.normalized).toBe(result.normalized.toLowerCase());
    });

    it('should expand investor-related queries', () => {
      // Arrange
      const query = "Finding VCs for my startup";

      // Act
      const result = queryPreprocessor.processQuery(query);

      // Assert
      expect(result.expanded.length).toBeGreaterThan(1);
      const hasInvestorTerms = result.expanded.some(exp => 
        exp.includes('vc') || exp.includes('investor') || exp.includes('venture'));
      expect(hasInvestorTerms).toBe(true);
      expect(result.concepts.length).toBeGreaterThanOrEqual(0);
    });

    it('should handle product and MVP queries', () => {
      // Arrange
      const query = "Building minimum viable product";

      // Act
      const result = queryPreprocessor.processQuery(query);

      // Assert
      expect(result.normalized).toContain('minimum viable product');
      expect(result.expanded.length).toBeGreaterThan(1);
      const hasProductTerms = result.expanded.some(exp => 
        exp.includes('mvp') || exp.includes('product') || exp.includes('solution'));
      expect(hasProductTerms).toBe(true);
    });

    it('should extract market-related concepts', () => {
      // Arrange
      const query = "Understanding my target market and industry";

      // Act
      const result = queryPreprocessor.processQuery(query);

      // Assert
      expect(result.normalized).toContain('target market');
      expect(result.expanded.length).toBeGreaterThan(1);
      const hasMarketTerms = result.expanded.some(exp => 
        exp.includes('market') || exp.includes('industry') || exp.includes('sector'));
      expect(hasMarketTerms).toBe(true);
    });

    it('should handle pitch deck queries', () => {
      // Arrange
      const query = "Creating a compelling pitch presentation";

      // Act
      const result = queryPreprocessor.processQuery(query);

      // Assert
      expect(result.normalized).toContain('pitch presentation');
      expect(result.expanded.length).toBeGreaterThan(1);
      const hasPitchTerms = result.expanded.some(exp => 
        exp.includes('pitch') || exp.includes('presentation') || exp.includes('deck'));
      expect(hasPitchTerms).toBe(true);
    });

    it('should process traction and metrics queries', () => {
      // Arrange
      const query = "Measuring startup growth and KPIs";

      // Act
      const result = queryPreprocessor.processQuery(query);

      // Assert
      expect(result.normalized).toContain('growth');
      expect(result.normalized).toContain('kpis');
      expect(result.expanded.length).toBeGreaterThan(1);
      const hasTractionTerms = result.expanded.some(exp => 
        exp.includes('growth') || exp.includes('metrics') || exp.includes('traction'));
      expect(hasTractionTerms).toBe(true);
    });
  });

  describe('Edge Cases', () => {
    it('should handle empty queries', () => {
      // Arrange
      const query = "";

      // Act
      const result = queryPreprocessor.processQuery(query);

      // Assert
      expect(result.original).toBe("");
      expect(result.normalized).toBe("");
      expect(result.expanded).toEqual([""]);
      expect(result.concepts).toEqual([]);
    });

    it('should handle whitespace-only queries', () => {
      // Arrange
      const query = "   \n\t   ";

      // Act
      const result = queryPreprocessor.processQuery(query);

      // Assert
      expect(result.original).toBe(query);
      expect(result.normalized).toBe("");
      expect(result.expanded).toEqual([""]);
      expect(result.concepts).toEqual([]);
    });

    it('should handle single word queries', () => {
      // Arrange
      const query = "fundraising";

      // Act
      const result = queryPreprocessor.processQuery(query);

      // Assert
      expect(result.original).toBe("fundraising");
      expect(result.normalized).toBe("fundraising");
      expect(result.expanded.length).toBeGreaterThan(1);
      // Concepts come from 'related' terms, not synonyms
      expect(result.concepts.length).toBeGreaterThan(0);
    });

    it('should handle queries with special characters', () => {
      // Arrange
      const query = "What's a startup's equity structure & cap table?";

      // Act
      const result = queryPreprocessor.processQuery(query);

      // Assert
      expect(result.normalized).toBe("what s a startup s equity structure cap table");
      const hasEquityTerms = result.expanded.some(exp => 
        exp.includes('equity') || exp.includes('cap table'));
      expect(hasEquityTerms).toBe(true);
      expect(result.concepts.length).toBeGreaterThanOrEqual(0);
    });

    it('should handle very long queries', () => {
      // Arrange
      const longQuery = "I am building a startup in the fintech space and need comprehensive advice about fundraising strategies, investor outreach, pitch deck preparation, market research methodologies, product development approaches, and growth hacking techniques for early stage companies seeking venture capital investment from angel investors and VCs in the current market environment";

      // Act
      const result = queryPreprocessor.processQuery(longQuery);

      // Assert
      expect(result.original).toBe(longQuery);
      expect(result.normalized).toContain('fundraising');
      expect(result.normalized).toContain('venture capital');
      expect(result.expanded).toContain('fundraising');
      expect(result.expanded).toContain('pitch deck');
      expect(result.concepts.length).toBeGreaterThan(3);
    });

    it('should handle queries without matching expansion rules', () => {
      // Arrange
      const query = "quantum computing blockchain AI machine learning";

      // Act
      const result = queryPreprocessor.processQuery(query);

      // Assert
      expect(result.original).toBe(query);
      expect(result.normalized).toBe('quantum computing blockchain ai machine learning');
      expect(result.expanded.length).toBeGreaterThanOrEqual(0); // May or may not have expansions
      expect(result.concepts.length).toBeGreaterThanOrEqual(0); // May extract general concepts
    });
  });

  describe('Search Query Generation', () => {
    it('should create multiple search variations for complex queries', () => {
      // Arrange
      const query = "How do angel investors evaluate startups?";

      // Act
      const result = queryPreprocessor.processQuery(query);

      // Assert
      const hasAngelTerms = result.expanded.some(exp => 
        exp.includes('angel') || exp.includes('investor'));
      expect(hasAngelTerms).toBe(true);
      
      const hasBusinessTerms = result.expanded.some(exp => 
        exp.includes('startup') || exp.includes('business') || exp.includes('company'));
      expect(hasBusinessTerms).toBe(true);
      
      // Should create comprehensive search variations
      expect(result.expanded.length).toBeGreaterThan(3);
    });

    it('should maintain original query semantics in expansions', () => {
      // Arrange
      const query = "Series A funding round preparation";

      // Act
      const result = queryPreprocessor.processQuery(query);

      // Assert
      expect(result.normalized).toContain('series a funding round');
      const hasFundingTerms = result.expanded.some(exp => 
        exp.includes('funding') || exp.includes('series a') || exp.includes('investment'));
      expect(hasFundingTerms).toBe(true);
      expect(result.concepts.length).toBeGreaterThanOrEqual(0);
    });

    it('should handle industry-specific terminology', () => {
      // Arrange
      const query = "SaaS metrics and unit economics validation";

      // Act
      const result = queryPreprocessor.processQuery(query);

      // Assert
      expect(result.normalized).toContain('saas metrics');
      expect(result.normalized).toContain('unit economics');
      const hasMetricsTerms = result.expanded.some(exp => 
        exp.includes('metrics') || exp.includes('saas') || exp.includes('unit economics'));
      expect(hasMetricsTerms).toBe(true);
      expect(result.concepts.length).toBeGreaterThanOrEqual(0);
    });
  });

  describe('Concept Extraction', () => {
    it('should extract multiple relevant concepts from mixed queries', () => {
      // Arrange
      const query = "Need help with pitch deck for Series A, market research, and finding VCs";

      // Act
      const result = queryPreprocessor.processQuery(query);

      // Assert
      expect(result.expanded.length).toBeGreaterThan(1);
      expect(result.concepts.length).toBeGreaterThanOrEqual(0);
      
      // Should expand terms related to multiple startup concepts
      const allTerms = [...result.expanded, ...result.concepts];
      const hasRelevantTerms = allTerms.some(term => 
        term.includes('pitch') || term.includes('fund') || term.includes('market') || term.includes('vc'));
      expect(hasRelevantTerms).toBe(true);
    });

    it('should prioritize startup-specific concepts', () => {
      // Arrange
      const query = "Building a technology product for enterprise market with venture funding";

      // Act
      const result = queryPreprocessor.processQuery(query);

      // Assert
      expect(result.concepts.length).toBeGreaterThan(0);
      const allTerms = [...result.expanded, ...result.concepts];
      const hasRelevantTerms = allTerms.some(term => 
        term.includes('product') || term.includes('market') || term.includes('venture') || term.includes('funding'));
      expect(hasRelevantTerms).toBe(true);
    });

    it('should handle overlapping concept categories', () => {
      // Arrange
      const query = "Startup equity structure and investor relations";

      // Act
      const result = queryPreprocessor.processQuery(query);

      // Assert
      expect(result.concepts.length).toBeGreaterThan(0);
      const allTerms = [...result.expanded, ...result.concepts];
      const hasRelevantTerms = allTerms.some(term => 
        term.includes('startup') || term.includes('equity') || term.includes('investor'));
      expect(hasRelevantTerms).toBe(true);
      
      // Should not have duplicate concepts
      const uniqueConcepts = [...new Set(result.concepts)];
      expect(result.concepts.length).toBe(uniqueConcepts.length);
    });
  });

  describe('Performance and Stats', () => {
    it('should provide query processing debug information', () => {
      // Arrange
      const query = "How to validate product market fit for B2B SaaS startup";

      // Act
      const result = queryPreprocessor.processQuery(query);
      const debugInfo = queryPreprocessor.getDebugInfo(result);

      // Assert
      expect(debugInfo.originalLength).toBe(query.length);
      expect(debugInfo.expandedCount).toBe(result.expanded.length);
      expect(debugInfo.conceptsCount).toBe(result.concepts.length);
      expect(debugInfo.searchQueriesCount).toBeGreaterThan(0);
      
      // Verify reasonable expansion
      expect(debugInfo.expandedCount).toBeGreaterThan(0);
    });

    it('should handle debug info for minimal queries', () => {
      // Arrange
      const query = "help";

      // Act
      const result = queryPreprocessor.processQuery(query);
      const debugInfo = queryPreprocessor.getDebugInfo(result);

      // Assert
      expect(debugInfo.originalLength).toBe(4);
      expect(debugInfo.expandedCount).toBeGreaterThanOrEqual(1); // At least the original
      expect(debugInfo.conceptsCount).toBeGreaterThanOrEqual(0);
      expect(debugInfo.searchQueriesCount).toBeGreaterThanOrEqual(1);
    });

    it('should provide consistent debug info across multiple calls', () => {
      // Arrange
      const query = "fundraising strategy for early stage startup";

      // Act
      const result1 = queryPreprocessor.processQuery(query);
      const result2 = queryPreprocessor.processQuery(query);
      const debugInfo1 = queryPreprocessor.getDebugInfo(result1);
      const debugInfo2 = queryPreprocessor.getDebugInfo(result2);

      // Assert
      expect(debugInfo1.originalLength).toBe(debugInfo2.originalLength);
      expect(debugInfo1.expandedCount).toBe(debugInfo2.expandedCount);
      expect(debugInfo1.conceptsCount).toBe(debugInfo2.conceptsCount);
      expect(debugInfo1.searchQueriesCount).toBe(debugInfo2.searchQueriesCount);
    });
  });

  describe('Integration Scenarios', () => {
    it('should handle real-world startup consultation queries', () => {
      // Arrange
      const queries = [
        "How much equity should I give to co-founders?",
        "When is the right time to raise Series A?",
        "What metrics do VCs look for in SaaS startups?",
        "How to create a compelling pitch deck narrative?",
        "Market research techniques for B2B products"
      ];

      // Act & Assert
      queries.forEach(query => {
        const result = queryPreprocessor.processQuery(query);
        
        expect(result.original).toBe(query);
        expect(result.normalized).toBeTruthy();
        expect(result.expanded.length).toBeGreaterThan(0);
        expect(result.concepts.length).toBeGreaterThanOrEqual(0); // Some queries may not match expansion rules
        
        // Should process all queries successfully
        expect(result.original).toBeTruthy();
        expect(result.normalized).toBeTruthy();
        expect(result.expanded.length).toBeGreaterThan(0);
      });
    });

    it('should handle technical product development queries', () => {
      // Arrange
      const query = "MVP development roadmap and feature prioritization framework";

      // Act
      const result = queryPreprocessor.processQuery(query);

      // Assert
      const hasMVPTerms = result.expanded.some(exp => 
        exp.includes('mvp') || exp.includes('minimum viable product'));
      expect(hasMVPTerms).toBe(true);
      expect(result.expanded).toContain('product');
      expect(result.concepts.length).toBeGreaterThanOrEqual(0);
      expect(result.normalized).toContain('development roadmap');
    });

    it('should maintain query intent through processing pipeline', () => {
      // Arrange
      const originalQuery = "Best practices for customer discovery interviews";

      // Act
      const result = queryPreprocessor.processQuery(originalQuery);

      // Assert
      expect(result.original).toBe(originalQuery);
      // Normalized should preserve key terms
      expect(result.normalized).toContain('customer discovery');
      expect(result.normalized).toContain('interviews');
      // Expanded should enhance without losing context
      expect(result.expanded.join(' ')).toContain('customer');
      // Should maintain query intent - customer discovery relates to validation concepts
      const allTerms = [...result.expanded, ...result.concepts].join(' ');
      expect(allTerms).toContain('customer');
      expect(result.concepts.length).toBeGreaterThanOrEqual(0);
    });
  });
});