import fs from 'fs/promises';
import path from 'path';
import crypto from 'crypto';
import { logger } from '../utils/logger';

export interface MarkdownMetadata {
  title: string;
  category?: string;
  tags?: string[];
  difficulty?: string;
  [key: string]: any;
}

export interface ParsedMarkdown {
  metadata: MarkdownMetadata;
  content: string;
  filePath: string;
  fileHash: string;
}

export class MarkdownParser {
  /**
   * Parse a markdown file with YAML frontmatter
   */
  async parseFile(filePath: string): Promise<ParsedMarkdown> {
    try {
      const fullPath = path.resolve(filePath);
      const fileContent = await fs.readFile(fullPath, 'utf-8');
      const fileHash = this.generateFileHash(fileContent);
      
      const { metadata, content } = this.parseMarkdownContent(fileContent);
      
      return {
        metadata,
        content,
        filePath,
        fileHash,
      };
    } catch (error) {
      logger.error(`Error parsing markdown file ${filePath}:`, error);
      throw new Error(`Failed to parse markdown file: ${filePath}`);
    }
  }

  /**
   * Parse markdown content with YAML frontmatter
   */
  private parseMarkdownContent(fileContent: string): { metadata: MarkdownMetadata; content: string } {
    const lines = fileContent.split('\n');
    
    // Check if file starts with YAML frontmatter
    if (lines[0] !== '---') {
      // No frontmatter, treat entire content as markdown
      return {
        metadata: { title: 'Untitled Document' },
        content: fileContent,
      };
    }

    // Find the end of frontmatter
    let frontmatterEndIndex = -1;
    for (let i = 1; i < lines.length; i++) {
      if (lines[i] === '---') {
        frontmatterEndIndex = i;
        break;
      }
    }

    if (frontmatterEndIndex === -1) {
      throw new Error('Invalid YAML frontmatter: no closing ---');
    }

    // Extract and parse YAML frontmatter
    const frontmatterLines = lines.slice(1, frontmatterEndIndex);
    const frontmatterContent = frontmatterLines.join('\n');
    
    let metadata: MarkdownMetadata;
    try {
      metadata = this.parseYaml(frontmatterContent);
    } catch (error) {
      logger.error('Error parsing YAML frontmatter:', error);
      metadata = { title: 'Untitled Document' };
    }

    // Extract markdown content (after frontmatter)
    const contentLines = lines.slice(frontmatterEndIndex + 1);
    const content = contentLines.join('\n').trim();

    // Ensure title exists
    if (!metadata.title) {
      metadata.title = 'Untitled Document';
    }

    return { metadata, content };
  }

  /**
   * Simple YAML parser for frontmatter (supports basic key-value and arrays)
   */
  private parseYaml(yamlContent: string): MarkdownMetadata {
    const result: MarkdownMetadata = { title: 'Untitled Document' };
    const lines = yamlContent.split('\n');

    for (const line of lines) {
      const trimmedLine = line.trim();
      if (!trimmedLine || trimmedLine.startsWith('#')) continue;

      // Handle arrays (tags: ["tag1", "tag2"])
      const arrayMatch = trimmedLine.match(/^(\w+):\s*\[(.*)\]$/);
      if (arrayMatch) {
        const [, key, arrayContent] = arrayMatch;
        const items = arrayContent
          .split(',')
          .map(item => item.trim().replace(/['"]/g, ''))
          .filter(item => item.length > 0);
        result[key] = items;
        continue;
      }

      // Handle key-value pairs
      const kvMatch = trimmedLine.match(/^(\w+):\s*(.+)$/);
      if (kvMatch) {
        const [, key, value] = kvMatch;
        // Remove quotes and trim
        const cleanValue = value.replace(/^['"]|['"]$/g, '').trim();
        result[key] = cleanValue;
      }
    }

    return result;
  }

  /**
   * Generate SHA-256 hash of file content for change detection
   */
  private generateFileHash(content: string): string {
    return crypto.createHash('sha256').update(content).digest('hex');
  }

  /**
   * Scan directory for markdown files recursively
   */
  async scanMarkdownFiles(dirPath: string): Promise<string[]> {
    const markdownFiles: string[] = [];
    
    try {
      const entries = await fs.readdir(dirPath, { withFileTypes: true });
      
      for (const entry of entries) {
        const fullPath = path.join(dirPath, entry.name);
        
        if (entry.isDirectory()) {
          // Recursively scan subdirectories
          const subFiles = await this.scanMarkdownFiles(fullPath);
          markdownFiles.push(...subFiles);
        } else if (entry.isFile() && entry.name.endsWith('.md')) {
          markdownFiles.push(fullPath);
        }
      }
    } catch (error) {
      logger.error(`Error scanning directory ${dirPath}:`, error);
    }
    
    return markdownFiles;
  }

  /**
   * Get file stats for change detection
   */
  async getFileStats(filePath: string): Promise<{ mtime: Date; size: number } | null> {
    try {
      const stats = await fs.stat(filePath);
      return {
        mtime: stats.mtime,
        size: stats.size,
      };
    } catch (error) {
      logger.error(`Error getting file stats for ${filePath}:`, error);
      return null;
    }
  }
}

export const markdownParser = new MarkdownParser();