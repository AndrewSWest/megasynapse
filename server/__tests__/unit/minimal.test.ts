// Minimal TypeScript test without Jest globals imports
describe('Minimal TypeScript Test', () => {
  test('should work with basic TypeScript', () => {
    const sum = (a: number, b: number): number => a + b;
    expect(sum(2, 3)).toBe(5);
  });
});