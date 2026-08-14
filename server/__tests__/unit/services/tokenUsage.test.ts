import { describe, it, expect } from '@jest/globals';
import { calculateRollover } from '../../../services/tokenUsage';
import type { UsagePeriod } from '../../../../shared/schema';

function createMockUsagePeriod(overrides: Partial<UsagePeriod> = {}): UsagePeriod {
  return {
    id: 1,
    userId: 'test-user',
    periodStart: new Date(),
    periodEnd: new Date(),
    baseLimitCentsUsd: 2000,
    rolloverCentsUsd: 0,
    limitCentsUsd: 2000,
    promptTokensUsed: 0,
    completionTokensUsed: 0,
    cachedTokensUsed: 0,
    costCentsUsed: 0,
    status: 'closed',
    createdAt: new Date(),
    ...overrides,
  };
}

describe('calculateRollover', () => {
  const BASE_LIMIT = 2000; // $20 in cents

  describe('when no previous period exists', () => {
    it('returns zero rollover and base limit as total', () => {
      const result = calculateRollover(undefined, BASE_LIMIT);
      
      expect(result.rolloverCents).toBe(0);
      expect(result.totalLimitCents).toBe(BASE_LIMIT);
    });
  });

  describe('when previous period exists', () => {
    it('rolls over full unused amount when under base limit', () => {
      const lastPeriod = createMockUsagePeriod({
        limitCentsUsd: 2000,
        costCentsUsed: 500, // Used $5, unused = $15
      });
      
      const result = calculateRollover(lastPeriod, BASE_LIMIT);
      
      expect(result.rolloverCents).toBe(1500); // $15 rollover
      expect(result.totalLimitCents).toBe(3500); // $20 + $15 = $35
    });

    it('caps rollover at base limit (2x cap)', () => {
      const lastPeriod = createMockUsagePeriod({
        limitCentsUsd: 4000, // Previous period had rollover too
        costCentsUsed: 0, // Used nothing, unused = $40
      });
      
      const result = calculateRollover(lastPeriod, BASE_LIMIT);
      
      // Max is 2x base = $40, so rollover = $40 - $20 = $20
      expect(result.rolloverCents).toBe(2000);
      expect(result.totalLimitCents).toBe(4000); // Capped at 2x base
    });

    it('returns zero rollover when all budget was used', () => {
      const lastPeriod = createMockUsagePeriod({
        limitCentsUsd: 2000,
        costCentsUsed: 2000, // Used everything
      });
      
      const result = calculateRollover(lastPeriod, BASE_LIMIT);
      
      expect(result.rolloverCents).toBe(0);
      expect(result.totalLimitCents).toBe(BASE_LIMIT);
    });

    it('returns zero rollover when over budget', () => {
      const lastPeriod = createMockUsagePeriod({
        limitCentsUsd: 2000,
        costCentsUsed: 2500, // Somehow exceeded (edge case)
      });
      
      const result = calculateRollover(lastPeriod, BASE_LIMIT);
      
      expect(result.rolloverCents).toBe(0);
      expect(result.totalLimitCents).toBe(BASE_LIMIT);
    });

    it('handles null costCentsUsed as zero', () => {
      const lastPeriod = createMockUsagePeriod({
        limitCentsUsd: 2000,
        costCentsUsed: null as any, // null edge case
      });
      
      const result = calculateRollover(lastPeriod, BASE_LIMIT);
      
      // Unused = 2000 - 0 = 2000, capped at base
      expect(result.rolloverCents).toBe(2000);
      expect(result.totalLimitCents).toBe(4000); // 2x base cap
    });

    it('handles null limitCentsUsd as zero', () => {
      const lastPeriod = createMockUsagePeriod({
        limitCentsUsd: null as any, // null edge case
        costCentsUsed: 500,
      });
      
      const result = calculateRollover(lastPeriod, BASE_LIMIT);
      
      // Unused = 0 - 500 = -500, but max(0, -500) = 0
      expect(result.rolloverCents).toBe(0);
      expect(result.totalLimitCents).toBe(BASE_LIMIT);
    });

    it('calculates correct rollover for different tier limits', () => {
      const premiumBase = 10000; // $100 in cents
      const lastPeriod = createMockUsagePeriod({
        limitCentsUsd: 10000,
        costCentsUsed: 3000, // Used $30, unused = $70
      });
      
      const result = calculateRollover(lastPeriod, premiumBase);
      
      expect(result.rolloverCents).toBe(7000); // $70 rollover
      expect(result.totalLimitCents).toBe(17000); // $100 + $70 = $170
    });

    it('enforces 2x cap for premium tier', () => {
      const premiumBase = 10000; // $100 in cents
      const lastPeriod = createMockUsagePeriod({
        limitCentsUsd: 20000, // Had max rollover last period
        costCentsUsed: 0, // Used nothing
      });
      
      const result = calculateRollover(lastPeriod, premiumBase);
      
      // Max is 2x base = $200, rollover = $100
      expect(result.rolloverCents).toBe(10000);
      expect(result.totalLimitCents).toBe(20000); // Capped at $200
    });
  });
});
