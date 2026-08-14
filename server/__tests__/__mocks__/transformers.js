/**
 * Mock for @xenova/transformers package
 *
 * **Why this mock is needed:**
 * The @xenova/transformers package uses ES6 module syntax (export/import) which Jest
 * cannot process without complex configuration. When tests import server/services/crossEncoder.ts,
 * which imports @xenova/transformers, Jest fails with:
 *
 * Error: "SyntaxError: Unexpected token 'export'"
 * Location: node_modules/@xenova/transformers/src/transformers.js:14
 *
 * **Original error message:**
 * ```
 * export * from './pipelines.js';
 * ^^^^^^
 * SyntaxError: Unexpected token 'export'
 * ```
 *
 * **Solution:**
 * This mock provides a simple CommonJS replacement that Jest can handle. The cross-encoder
 * functionality is disabled in tests anyway via CROSS_ENCODER_ENABLED=false, so we only
 * need to provide stub exports that match the module's interface.
 *
 * **Alternative considered:**
 * We could configure Jest to transform this module, but that adds complexity and the
 * cross-encoder isn't used in eval tests, so a mock is simpler.
 */
module.exports = {
  pipeline: jest.fn(),
  env: {
    allowLocalModels: true,
    allowRemoteModels: false,
    cacheDir: './.cache/transformers',
  },
};
