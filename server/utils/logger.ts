type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'none';

interface LoggerConfig {
  level: LogLevel;
  enableColors: boolean;
}

const LOG_LEVELS: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
  none: 4,
};

class Logger {
  private config: LoggerConfig;

  constructor() {
    this.config = this.getConfig();
  }

  private getConfig(): LoggerConfig {
    const env = process.env.NODE_ENV || 'development';
    
    if (env === 'test') {
      return {
        level: 'none',
        enableColors: false,
      };
    }

    // Normalize and validate LOG_LEVEL
    const rawLevel = (process.env.LOG_LEVEL || 'info').toLowerCase().trim();
    const validLevels: LogLevel[] = ['debug', 'info', 'warn', 'error', 'none'];
    const level: LogLevel = validLevels.includes(rawLevel as LogLevel) 
      ? (rawLevel as LogLevel) 
      : 'info'; // Safe fallback
    
    return {
      level,
      enableColors: env === 'development',
    };
  }

  private shouldLog(level: LogLevel): boolean {
    return LOG_LEVELS[level] >= LOG_LEVELS[this.config.level];
  }

  private formatMessage(level: string, ...args: any[]): any[] {
    const prefix = `[${level.toUpperCase()}]`;
    
    if (!this.config.enableColors) {
      // Production: Include level prefix for log parsing
      return [prefix, ...args];
    }

    const colors: Record<string, string> = {
      debug: '\x1b[36m',
      info: '\x1b[32m',
      warn: '\x1b[33m',
      error: '\x1b[31m',
    };
    const reset = '\x1b[0m';
    const color = colors[level] || '';
    
    return [`${color}${prefix}${reset}`, ...args];
  }

  debug(...args: any[]): void {
    if (this.shouldLog('debug')) {
      console.log(...this.formatMessage('debug', ...args));
    }
  }

  info(...args: any[]): void {
    if (this.shouldLog('info')) {
      console.log(...this.formatMessage('info', ...args));
    }
  }

  warn(...args: any[]): void {
    if (this.shouldLog('warn')) {
      console.warn(...this.formatMessage('warn', ...args));
    }
  }

  error(...args: any[]): void {
    if (this.shouldLog('error')) {
      console.error(...this.formatMessage('error', ...args));
    }
  }

  setLevel(level: LogLevel): void {
    this.config.level = level;
  }
}

export const logger = new Logger();
