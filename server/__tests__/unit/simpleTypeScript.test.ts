import { describe, it, expect } from '@jest/globals';

// Simple TypeScript test to verify ts-jest is working
describe('TypeScript Test Suite', () => {
  it('should handle TypeScript types correctly', () => {
    interface User {
      id: string;
      name: string;
      email: string;
    }

    function createUser(id: string, name: string, email: string): User {
      return { id, name, email };
    }

    const user = createUser('123', 'Test User', 'test@example.com');

    expect(user.id).toBe('123');
    expect(user.name).toBe('Test User');
    expect(user.email).toBe('test@example.com');
  });

  it('should work with TypeScript functions', () => {
    function calculateTotal(items: number[]): number {
      return items.reduce((sum, item) => sum + item, 0);
    }

    const prices = [10.99, 25.50, 5.00];
    const total = calculateTotal(prices);
    
    expect(total).toBe(41.49);
    expect(typeof total).toBe('number');
  });

  it('should handle async/await', async () => {
    async function fetchUserName(id: string): Promise<string> {
      // Simulate async operation
      return new Promise((resolve) => {
        setTimeout(() => resolve(`User-${id}`), 10);
      });
    }

    const userName = await fetchUserName('456');
    expect(userName).toBe('User-456');
  });
});