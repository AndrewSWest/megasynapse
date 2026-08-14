export default {
  testEnvironment: 'node',
  preset: 'ts-jest',
  roots: ['<rootDir>/server'],
  setupFilesAfterEnv: ['<rootDir>/jest.setup.js'],
  globalTeardown: '<rootDir>/server/__tests__/eval/globalTeardown.ts',
  testMatch: [
    '**/__tests__/**/*.js',
    '**/__tests__/**/*.ts',
    '**/?(*.)+(spec|test).js',
    '**/?(*.)+(spec|test).ts'
  ],
  testPathIgnorePatterns: [
    '/__tests__/fixtures/',
    '/__tests__/helpers/',
    '/__tests__/__mocks__/',
    '/helpers/',
    '/globalTeardown.ts'
  ],
  transform: {
    '^.+\\.ts$': ['ts-jest', {
      useESM: true,
      transpilation: true,
      diagnostics: {
        warnOnly: true
      },
      tsconfig: {
        sourceMap: true,
        inlineSourceMap: false,
        inlineSources: true
      }
    }]
  },
  // CRITICAL FIX: Allow @xenova/transformers ES6 modules to be transformed
  transformIgnorePatterns: [
    'node_modules/(?!(@xenova/transformers)/)'
  ],
  extensionsToTreatAsEsm: ['.ts'],
  moduleNameMapper: {
    '^@shared/(.*)$': '<rootDir>/shared/$1',
    '^@xenova/transformers$': '<rootDir>/server/__tests__/__mocks__/transformers.js'
  },
  collectCoverageFrom: [
    'server/services/ragService.ts',
    'server/services/embeddingService.ts',
    'server/services/queryPreprocessor.ts', 
    'server/services/bm25Search.ts',
    'server/services/chunkParser.ts',
    'server/services/openai.ts',
    'server/services/crossEncoder.ts',
    'server/services/rrfFusion.ts',
    'server/services/mmrDiversity.ts',
    '!**/__tests__/**',
    '!**/*.test.js',
    '!**/*.spec.js',
    '!**/node_modules/**'
  ],
  coverageDirectory: 'coverage',
  coverageReporters: ['text', 'lcov'],
  testTimeout: 15000, // Increased for complex RAG operations
  maxWorkers: 1,
  detectOpenHandles: true,
  workerIdleMemoryLimit: '1GB',
};