import { describe, it, expect } from '@jest/globals';
import { isOptimisticMessageId } from '../../hooks/useSendMessage';

describe('isOptimisticMessageId', () => {
  describe('identifies optimistic (client-generated) IDs', () => {
    it('should return true for Date.now() style IDs', () => {
      const clientGeneratedId = Date.now();
      expect(isOptimisticMessageId(clientGeneratedId)).toBe(true);
    });

    it('should return true for IDs at the threshold boundary', () => {
      expect(isOptimisticMessageId(1700000000000)).toBe(true);
    });

    it('should return true for IDs above the threshold', () => {
      expect(isOptimisticMessageId(1700000000001)).toBe(true);
      expect(isOptimisticMessageId(1800000000000)).toBe(true);
      expect(isOptimisticMessageId(2000000000000)).toBe(true);
    });
  });

  describe('identifies server-generated IDs', () => {
    it('should return false for small sequential IDs (typical PostgreSQL)', () => {
      expect(isOptimisticMessageId(1)).toBe(false);
      expect(isOptimisticMessageId(100)).toBe(false);
      expect(isOptimisticMessageId(1000)).toBe(false);
      expect(isOptimisticMessageId(10000)).toBe(false);
    });

    it('should return false for IDs below the threshold', () => {
      expect(isOptimisticMessageId(1699999999999)).toBe(false);
      expect(isOptimisticMessageId(1000000000000)).toBe(false);
    });
  });

  describe('handles edge cases', () => {
    it('should return false for string IDs', () => {
      expect(isOptimisticMessageId('12345' as any)).toBe(false);
      expect(isOptimisticMessageId('abc' as any)).toBe(false);
    });

    it('should return false for non-numeric values', () => {
      expect(isOptimisticMessageId(undefined as any)).toBe(false);
      expect(isOptimisticMessageId(null as any)).toBe(false);
    });

    it('should return false for zero and negative numbers', () => {
      expect(isOptimisticMessageId(0)).toBe(false);
      expect(isOptimisticMessageId(-1)).toBe(false);
      expect(isOptimisticMessageId(-1700000000000)).toBe(false);
    });
  });

  describe('real-world scenarios', () => {
    it('should correctly distinguish server vs optimistic in mixed array', () => {
      const messages = [
        { id: 1, role: 'user', content: 'Server message 1' },
        { id: 2, role: 'assistant', content: 'Server message 2' },
        { id: Date.now(), role: 'user', content: 'Optimistic message' },
      ];

      const serverMessages = messages.filter(m => !isOptimisticMessageId(m.id));
      const optimisticMessages = messages.filter(m => isOptimisticMessageId(m.id));

      expect(serverMessages).toHaveLength(2);
      expect(optimisticMessages).toHaveLength(1);
      expect(serverMessages.map(m => m.id)).toEqual([1, 2]);
    });
  });
});
