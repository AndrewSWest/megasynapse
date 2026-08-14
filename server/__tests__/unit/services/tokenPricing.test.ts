import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { calculateCost, clearPricingCache, TIER_LIMITS_CENTS } from '../../../services/tokenPricing';

jest.mock('../../../utils/logger', () => ({
  logger: {
    warn: jest.fn(),
    info: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

const mockStorage = {
  getAllTokenPricing: jest.fn().mockResolvedValue([
    { model: 'gpt-5', inputPricePer1M: 5000000, outputPricePer1M: 15000000, cachedInputPricePer1M: 2500000 },
    { model: 'gpt-4o', inputPricePer1M: 2500000, outputPricePer1M: 10000000, cachedInputPricePer1M: 1250000 },
    { model: 'gpt-4o-mini', inputPricePer1M: 150000, outputPricePer1M: 600000, cachedInputPricePer1M: 75000 },
    { model: 'text-embedding-3-small', inputPricePer1M: 20000, outputPricePer1M: 0, cachedInputPricePer1M: 10000 },
  ]),
  upsertTokenPricing: jest.fn(),
};

describe('calculateCost', () => {
  beforeEach(async () => {
    clearPricingCache();
    const { initializePricing } = require('../../../services/tokenPricing');
    await initializePricing(mockStorage as any);
  });

  afterEach(() => {
    clearPricingCache();
    jest.clearAllMocks();
  });

  describe('GPT-5 pricing calculations', () => {
    it('calculates cost for a single input token', () => {
      const cost = calculateCost('gpt-5', 1, 0, 0);
      expect(cost).toBeCloseTo(0.0005, 6);
    });

    it('calculates cost for a single output token', () => {
      const cost = calculateCost('gpt-5', 0, 1, 0);
      expect(cost).toBeCloseTo(0.0015, 6);
    });

    it('calculates cost for a single cached token (50% discount)', () => {
      const cost = calculateCost('gpt-5', 0, 0, 1);
      expect(cost).toBeCloseTo(0.00025, 6);
    });

    it('calculates cost for a typical short chat response', () => {
      const cost = calculateCost('gpt-5', 100, 50, 0);
      expect(cost).toBeCloseTo(0.125, 4);
    });

    it('calculates cost for a typical medium chat response', () => {
      const cost = calculateCost('gpt-5', 500, 200, 0);
      expect(cost).toBeCloseTo(0.55, 4);
    });

    it('calculates cost for a long document generation', () => {
      const cost = calculateCost('gpt-5', 2000, 4000, 0);
      expect(cost).toBeCloseTo(7.0, 2);
    });

    it('calculates cost for a request with cached context', () => {
      const cost = calculateCost('gpt-5', 100, 200, 1000);
      expect(cost).toBeCloseTo(0.6, 3);
    });
  });

  describe('fractional cent precision (critical for limit enforcement)', () => {
    it('returns fractional cents for small token counts', () => {
      const cost = calculateCost('gpt-5', 10, 5, 0);
      expect(cost).toBeLessThan(1);
      expect(cost).toBeGreaterThan(0);
      expect(cost).toBeCloseTo(0.0125, 5);
    });

    it('accumulates fractional cents correctly over multiple small calls', () => {
      let totalCost = 0;
      for (let i = 0; i < 100; i++) {
        totalCost += calculateCost('gpt-5', 10, 5, 0);
      }
      expect(totalCost).toBeCloseTo(1.25, 3);
    });

    it('can detect when usage exceeds limit with fractional precision', () => {
      const limit = 2000;
      const usedCents = 1999.9995;
      const newCost = calculateCost('gpt-5', 2, 0, 0);
      
      const totalAfterCall = usedCents + newCost;
      expect(totalAfterCall).toBeGreaterThan(limit);
    });

    it('respects sub-cent differences for limit checking', () => {
      const limit = 2000;
      const usedCents = 1999.9994;
      const singleTokenCost = calculateCost('gpt-5', 1, 0, 0);
      
      const remaining = limit - usedCents;
      expect(remaining).toBeCloseTo(0.0006, 5);
      expect(remaining).toBeGreaterThan(singleTokenCost);
    });

    it('returns non-integer cents for realistic chat messages', () => {
      const cost = calculateCost('gpt-5', 150, 75, 0);
      expect(cost % 1).not.toBe(0);
    });
  });

  describe('edge cases', () => {
    it('returns 0 for unknown model', () => {
      const { logger } = require('../../../utils/logger');
      const cost = calculateCost('unknown-model', 1000, 500, 0);
      expect(cost).toBe(0);
      expect(logger.warn).toHaveBeenCalledWith(
        expect.stringContaining('Pricing not found for model "unknown-model"')
      );
    });

    it('returns 0 for zero tokens', () => {
      const cost = calculateCost('gpt-5', 0, 0, 0);
      expect(cost).toBe(0);
    });

    it('handles very large token counts', () => {
      const cost = calculateCost('gpt-5', 1_000_000, 1_000_000, 0);
      expect(cost).toBe(2000);
    });

    it('handles maximum realistic usage (1M input, 128K output)', () => {
      const cost = calculateCost('gpt-5', 1_000_000, 128_000, 0);
      expect(cost).toBeCloseTo(692, 0);
    });

    it('handles only cached tokens (no new input/output)', () => {
      const cost = calculateCost('gpt-5', 0, 0, 5000);
      expect(cost).toBeCloseTo(1.25, 3);
    });
  });

  describe('model-specific pricing', () => {
    it('gpt-4o costs less than gpt-5 for same tokens', () => {
      const gpt5Cost = calculateCost('gpt-5', 1000, 500, 0);
      const gpt4oCost = calculateCost('gpt-4o', 1000, 500, 0);
      
      expect(gpt4oCost).toBeLessThan(gpt5Cost);
    });

    it('gpt-4o-mini is the cheapest chat model', () => {
      const gpt5Cost = calculateCost('gpt-5', 1000, 500, 0);
      const gpt4oCost = calculateCost('gpt-4o', 1000, 500, 0);
      const gpt4oMiniCost = calculateCost('gpt-4o-mini', 1000, 500, 0);
      
      expect(gpt4oMiniCost).toBeLessThan(gpt4oCost);
      expect(gpt4oMiniCost).toBeLessThan(gpt5Cost);
    });

    it('embedding models have no output cost', () => {
      const cost = calculateCost('text-embedding-3-small', 1000, 1000, 0);
      const inputOnlyCost = calculateCost('text-embedding-3-small', 1000, 0, 0);
      
      expect(cost).toBe(inputOnlyCost);
    });
  });

  describe('tier limit scenarios', () => {
    it('verifies TIER_LIMITS_CENTS constants are correct', () => {
      expect(TIER_LIMITS_CENTS.trialing).toBe(400);
      expect(TIER_LIMITS_CENTS.basic).toBe(2000);
      expect(TIER_LIMITS_CENTS.premium).toBe(10000);
      expect(TIER_LIMITS_CENTS.elite).toBe(100000);
      expect(TIER_LIMITS_CENTS.complimentary).toBe(2000);
    });

    it('trialing user can afford ~800K input tokens worth', () => {
      const singleTokenCost = calculateCost('gpt-5', 1, 0, 0);
      const tokensThatFitInBudget = TIER_LIMITS_CENTS.trialing / singleTokenCost;
      expect(tokensThatFitInBudget).toBe(800_000);
    });

    it('basic user can afford ~4M input tokens worth', () => {
      const singleTokenCost = calculateCost('gpt-5', 1, 0, 0);
      const tokensThatFitInBudget = TIER_LIMITS_CENTS.basic / singleTokenCost;
      expect(tokensThatFitInBudget).toBe(4_000_000);
    });

    it('premium user can afford ~20M input tokens worth', () => {
      const singleTokenCost = calculateCost('gpt-5', 1, 0, 0);
      const tokensThatFitInBudget = TIER_LIMITS_CENTS.premium / singleTokenCost;
      expect(tokensThatFitInBudget).toBe(20_000_000);
    });

    it('realistic usage stays within basic tier for typical day', () => {
      const messagesPerDay = 50;
      const avgInputTokens = 500;
      const avgOutputTokens = 300;
      
      const costPerMessage = calculateCost('gpt-5', avgInputTokens, avgOutputTokens, 0);
      const dailyCost = costPerMessage * messagesPerDay;
      const monthlyCost = dailyCost * 30;
      
      expect(monthlyCost).toBeLessThan(TIER_LIMITS_CENTS.basic);
    });

    it('heavy usage approaches basic tier limit', () => {
      const messagesPerDay = 200;
      const avgInputTokens = 1000;
      const avgOutputTokens = 500;
      
      const costPerMessage = calculateCost('gpt-5', avgInputTokens, avgOutputTokens, 0);
      const dailyCost = costPerMessage * messagesPerDay;
      const monthlyCost = dailyCost * 30;
      
      expect(monthlyCost).toBeGreaterThan(TIER_LIMITS_CENTS.basic);
      expect(monthlyCost).toBeLessThan(TIER_LIMITS_CENTS.premium);
    });
  });
});
