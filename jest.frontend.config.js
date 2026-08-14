export default {
  testEnvironment: 'jsdom',
  preset: 'ts-jest',
  roots: ['<rootDir>/client'],
  setupFilesAfterEnv: ['<rootDir>/jest.setup.js'],
  testMatch: [
    '**/__tests__/**/*.tsx',
    '**/__tests__/**/*.ts',
    '**/?(*.)+(spec|test).tsx',
    '**/?(*.)+(spec|test).ts'
  ],
  testPathIgnorePatterns: [
    '/__tests__/fixtures/',
    '/__tests__/helpers/',
    '/__tests__/__mocks__/',
    '/helpers/',
    '/node_modules/'
  ],
  transform: {
    '^.+\\.tsx?$': ['ts-jest', {
      useESM: true,
      tsconfig: {
        jsx: 'react-jsx',
        esModuleInterop: true,
        allowSyntheticDefaultImports: true,
      }
    }]
  },
  transformIgnorePatterns: [
    'node_modules/(?!(@tanstack|@radix-ui|date-fns)/)'
  ],
  extensionsToTreatAsEsm: ['.ts', '.tsx'],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/client/src/$1',
    '^@shared/(.*)$': '<rootDir>/shared/$1',
    '^@assets/(.*)$': '<rootDir>/attached_assets/$1',
    '\\.(css|less|scss|sass)$': 'identity-obj-proxy',
  },
  collectCoverageFrom: [
    'client/src/hooks/**/*.{ts,tsx}',
    'client/src/contexts/**/*.{ts,tsx}',
    'client/src/components/SyncStatus*.{ts,tsx}',
    '!**/__tests__/**',
    '!**/*.test.{ts,tsx}',
    '!**/*.spec.{ts,tsx}',
    '!**/node_modules/**'
  ],
  coverageDirectory: 'coverage/frontend',
  coverageReporters: ['text', 'lcov'],
  testTimeout: 10000,
  maxWorkers: 1,
  detectOpenHandles: true,
  workerIdleMemoryLimit: '1GB',
};
