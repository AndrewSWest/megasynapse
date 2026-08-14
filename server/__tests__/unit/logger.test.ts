/**
 * Unit tests for centralized logger system
 */

describe('Logger', () => {
  let originalEnv: NodeJS.ProcessEnv;
  let consoleLogSpy: jest.SpyInstance;
  let consoleWarnSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;

  beforeEach(() => {
    // Save original environment
    originalEnv = { ...process.env };
    
    // Spy on console methods
    consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
    consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation();
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();
    
    // Clear module cache to get fresh logger instance
    jest.resetModules();
  });

  afterEach(() => {
    // Restore original environment
    process.env = originalEnv;
    
    // Restore console methods
    consoleLogSpy.mockRestore();
    consoleWarnSpy.mockRestore();
    consoleErrorSpy.mockRestore();
  });

  describe('Environment Detection', () => {
    it('should silence all logs in test environment', () => {
      process.env.NODE_ENV = 'test';
      const { logger } = require('../../utils/logger');

      logger.debug('test message');
      logger.info('test message');
      logger.warn('test message');
      logger.error('test message');

      expect(consoleLogSpy).not.toHaveBeenCalled();
      expect(consoleWarnSpy).not.toHaveBeenCalled();
      expect(consoleErrorSpy).not.toHaveBeenCalled();
    });

    it('should enable colors in development environment', () => {
      process.env.NODE_ENV = 'development';
      process.env.LOG_LEVEL = 'debug';
      const { logger } = require('../../utils/logger');

      logger.info('test message');

      expect(consoleLogSpy).toHaveBeenCalledWith(
        expect.stringContaining('\x1b['), // ANSI color code
        'test message'
      );
    });

    it('should disable colors in production environment', () => {
      process.env.NODE_ENV = 'production';
      process.env.LOG_LEVEL = 'info';
      const { logger } = require('../../utils/logger');

      logger.info('test message');

      const firstArg = consoleLogSpy.mock.calls[0][0];
      expect(firstArg).toBe('[INFO]'); // Plain prefix, no color codes
      expect(firstArg).not.toContain('\x1b[');
    });
  });

  describe('LOG_LEVEL Validation', () => {
    it('should normalize LOG_LEVEL to lowercase', () => {
      process.env.NODE_ENV = 'production';
      process.env.LOG_LEVEL = 'INFO'; // Uppercase
      const { logger } = require('../../utils/logger');

      logger.info('test message');
      expect(consoleLogSpy).toHaveBeenCalled(); // Should work
    });

    it('should trim whitespace from LOG_LEVEL', () => {
      process.env.NODE_ENV = 'production';
      process.env.LOG_LEVEL = '  warn  '; // With whitespace
      const { logger } = require('../../utils/logger');

      logger.debug('debug message');
      logger.warn('warn message');

      expect(consoleLogSpy).not.toHaveBeenCalled(); // debug below warn
      expect(consoleWarnSpy).toHaveBeenCalled(); // warn should log
    });

    it('should default to "info" for invalid LOG_LEVEL values', () => {
      process.env.NODE_ENV = 'production';
      process.env.LOG_LEVEL = 'invalid_level';
      const { logger } = require('../../utils/logger');

      logger.debug('debug message');
      logger.info('info message');

      expect(consoleLogSpy).not.toHaveBeenCalledWith('[DEBUG]', 'debug message');
      expect(consoleLogSpy).toHaveBeenCalledWith('[INFO]', 'info message');
    });

    it('should default to "info" when LOG_LEVEL is empty', () => {
      process.env.NODE_ENV = 'production';
      process.env.LOG_LEVEL = '';
      const { logger } = require('../../utils/logger');

      logger.debug('debug message');
      logger.info('info message');

      expect(consoleLogSpy).not.toHaveBeenCalledWith('[DEBUG]', 'debug message');
      expect(consoleLogSpy).toHaveBeenCalledWith('[INFO]', 'info message');
    });

    it('should handle undefined LOG_LEVEL', () => {
      process.env.NODE_ENV = 'production';
      delete process.env.LOG_LEVEL;
      const { logger } = require('../../utils/logger');

      logger.debug('debug message');
      logger.info('info message');

      expect(consoleLogSpy).not.toHaveBeenCalledWith('[DEBUG]', 'debug message');
      expect(consoleLogSpy).toHaveBeenCalledWith('[INFO]', 'info message');
    });
  });

  describe('Log Level Filtering', () => {
    it('should only log messages at or above configured level (debug)', () => {
      process.env.NODE_ENV = 'production';
      process.env.LOG_LEVEL = 'debug';
      const { logger } = require('../../utils/logger');

      logger.debug('debug message');
      logger.info('info message');
      logger.warn('warn message');
      logger.error('error message');

      expect(consoleLogSpy).toHaveBeenCalledWith('[DEBUG]', 'debug message');
      expect(consoleLogSpy).toHaveBeenCalledWith('[INFO]', 'info message');
      expect(consoleWarnSpy).toHaveBeenCalledWith('[WARN]', 'warn message');
      expect(consoleErrorSpy).toHaveBeenCalledWith('[ERROR]', 'error message');
    });

    it('should only log messages at or above configured level (info)', () => {
      process.env.NODE_ENV = 'production';
      process.env.LOG_LEVEL = 'info';
      const { logger } = require('../../utils/logger');

      logger.debug('debug message');
      logger.info('info message');
      logger.warn('warn message');
      logger.error('error message');

      expect(consoleLogSpy).not.toHaveBeenCalledWith('[DEBUG]', 'debug message');
      expect(consoleLogSpy).toHaveBeenCalledWith('[INFO]', 'info message');
      expect(consoleWarnSpy).toHaveBeenCalledWith('[WARN]', 'warn message');
      expect(consoleErrorSpy).toHaveBeenCalledWith('[ERROR]', 'error message');
    });

    it('should only log messages at or above configured level (warn)', () => {
      process.env.NODE_ENV = 'production';
      process.env.LOG_LEVEL = 'warn';
      const { logger } = require('../../utils/logger');

      logger.debug('debug message');
      logger.info('info message');
      logger.warn('warn message');
      logger.error('error message');

      expect(consoleLogSpy).not.toHaveBeenCalled();
      expect(consoleWarnSpy).toHaveBeenCalledWith('[WARN]', 'warn message');
      expect(consoleErrorSpy).toHaveBeenCalledWith('[ERROR]', 'error message');
    });

    it('should only log messages at or above configured level (error)', () => {
      process.env.NODE_ENV = 'production';
      process.env.LOG_LEVEL = 'error';
      const { logger } = require('../../utils/logger');

      logger.debug('debug message');
      logger.info('info message');
      logger.warn('warn message');
      logger.error('error message');

      expect(consoleLogSpy).not.toHaveBeenCalled();
      expect(consoleWarnSpy).not.toHaveBeenCalled();
      expect(consoleErrorSpy).toHaveBeenCalledWith('[ERROR]', 'error message');
    });

    it('should not log any messages when level is "none"', () => {
      process.env.NODE_ENV = 'production';
      process.env.LOG_LEVEL = 'none';
      const { logger } = require('../../utils/logger');

      logger.debug('debug message');
      logger.info('info message');
      logger.warn('warn message');
      logger.error('error message');

      expect(consoleLogSpy).not.toHaveBeenCalled();
      expect(consoleWarnSpy).not.toHaveBeenCalled();
      expect(consoleErrorSpy).not.toHaveBeenCalled();
    });
  });

  describe('Message Formatting', () => {
    it('should include level prefix in all messages', () => {
      process.env.NODE_ENV = 'production';
      process.env.LOG_LEVEL = 'debug';
      const { logger } = require('../../utils/logger');

      logger.debug('test');
      logger.info('test');
      logger.warn('test');
      logger.error('test');

      expect(consoleLogSpy).toHaveBeenCalledWith('[DEBUG]', 'test');
      expect(consoleLogSpy).toHaveBeenCalledWith('[INFO]', 'test');
      expect(consoleWarnSpy).toHaveBeenCalledWith('[WARN]', 'test');
      expect(consoleErrorSpy).toHaveBeenCalledWith('[ERROR]', 'test');
    });

    it('should handle multiple arguments', () => {
      process.env.NODE_ENV = 'production';
      process.env.LOG_LEVEL = 'info';
      const { logger } = require('../../utils/logger');

      logger.info('message', { key: 'value' }, 123);

      expect(consoleLogSpy).toHaveBeenCalledWith('[INFO]', 'message', { key: 'value' }, 123);
    });

    it('should handle objects and arrays', () => {
      process.env.NODE_ENV = 'production';
      process.env.LOG_LEVEL = 'info';
      const { logger } = require('../../utils/logger');

      const obj = { key: 'value' };
      const arr = [1, 2, 3];

      logger.info('test', obj, arr);

      expect(consoleLogSpy).toHaveBeenCalledWith('[INFO]', 'test', obj, arr);
    });

    it('should preserve error objects', () => {
      process.env.NODE_ENV = 'production';
      process.env.LOG_LEVEL = 'error';
      const { logger } = require('../../utils/logger');

      const error = new Error('test error');
      logger.error('Error occurred:', error);

      expect(consoleErrorSpy).toHaveBeenCalledWith('[ERROR]', 'Error occurred:', error);
    });
  });

  describe('setLevel() method', () => {
    it('should dynamically change log level', () => {
      process.env.NODE_ENV = 'production';
      process.env.LOG_LEVEL = 'info';
      const { logger } = require('../../utils/logger');

      logger.debug('should not log');
      expect(consoleLogSpy).not.toHaveBeenCalled();

      logger.setLevel('debug');
      logger.debug('should log now');
      expect(consoleLogSpy).toHaveBeenCalledWith('[DEBUG]', 'should log now');
    });

    it('should support changing to more restrictive level', () => {
      process.env.NODE_ENV = 'production';
      process.env.LOG_LEVEL = 'debug';
      const { logger } = require('../../utils/logger');

      logger.debug('should log');
      expect(consoleLogSpy).toHaveBeenCalledWith('[DEBUG]', 'should log');

      consoleLogSpy.mockClear();

      logger.setLevel('error');
      logger.debug('should not log');
      logger.info('should not log');
      logger.warn('should not log');

      expect(consoleLogSpy).not.toHaveBeenCalled();
      expect(consoleWarnSpy).not.toHaveBeenCalled();
    });
  });

  describe('Color Codes', () => {
    it('should use cyan color for debug', () => {
      process.env.NODE_ENV = 'development';
      process.env.LOG_LEVEL = 'debug';
      const { logger } = require('../../utils/logger');

      logger.debug('test');

      const call = consoleLogSpy.mock.calls[0][0];
      expect(call).toContain('\x1b[36m'); // Cyan
      expect(call).toContain('[DEBUG]');
      expect(call).toContain('\x1b[0m'); // Reset
    });

    it('should use green color for info', () => {
      process.env.NODE_ENV = 'development';
      process.env.LOG_LEVEL = 'info';
      const { logger } = require('../../utils/logger');

      logger.info('test');

      const call = consoleLogSpy.mock.calls[0][0];
      expect(call).toContain('\x1b[32m'); // Green
      expect(call).toContain('[INFO]');
      expect(call).toContain('\x1b[0m'); // Reset
    });

    it('should use yellow color for warn', () => {
      process.env.NODE_ENV = 'development';
      process.env.LOG_LEVEL = 'warn';
      const { logger } = require('../../utils/logger');

      logger.warn('test');

      const call = consoleWarnSpy.mock.calls[0][0];
      expect(call).toContain('\x1b[33m'); // Yellow
      expect(call).toContain('[WARN]');
      expect(call).toContain('\x1b[0m'); // Reset
    });

    it('should use red color for error', () => {
      process.env.NODE_ENV = 'development';
      process.env.LOG_LEVEL = 'error';
      const { logger } = require('../../utils/logger');

      logger.error('test');

      const call = consoleErrorSpy.mock.calls[0][0];
      expect(call).toContain('\x1b[31m'); // Red
      expect(call).toContain('[ERROR]');
      expect(call).toContain('\x1b[0m'); // Reset
    });
  });
});
