// Simple JavaScript test to verify Jest is working
describe('Simple Jest Test', () => {
  test('should pass basic assertion', () => {
    expect(2 + 2).toBe(4);
  });

  test('should handle string operations', () => {
    const greeting = 'Hello Jest';
    expect(greeting).toContain('Jest');
    expect(greeting.length).toBe(10);
  });

  test('should work with arrays', () => {
    const fruits = ['apple', 'banana', 'orange'];
    expect(fruits).toHaveLength(3);
    expect(fruits).toContain('banana');
  });
});