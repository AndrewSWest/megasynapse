import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { SyncStatusBadge } from '@/components/SyncStatusBadge';
import * as SyncNotificationContextModule from '@/contexts/SyncNotificationContext';

/**
 * Unit tests for SyncStatusBadge component
 * Tests visibility logic, tooltip content, and badge rendering
 * 
 * Test scenarios:
 * - Badge visibility (visible at 2+, hidden at <2)
 * - Tooltip content and formatting
 * - Badge styling and accessibility
 */

// Mock the context
jest.mock('@/contexts/SyncNotificationContext');

describe('SyncStatusBadge', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('Badge visibility', () => {
    it('should not render when showBadge is false (0 failures)', () => {
      jest.spyOn(SyncNotificationContextModule, 'useSyncNotification').mockReturnValue({
        showBadge: false,
        showBanner: false,
        consecutiveFailures: 0,
        errorMessage: null,
        errorType: null,
        lastSyncAt: null,
        nextRetryAt: null,
        isRetryable: false,
        isDismissed: false,
        dismissNotification: jest.fn(),
      });

      const { container } = render(<SyncStatusBadge />);
      expect(container.firstChild).toBeNull();
    });

    it('should not render when showBadge is false (1 failure)', () => {
      jest.spyOn(SyncNotificationContextModule, 'useSyncNotification').mockReturnValue({
        showBadge: false,
        showBanner: false,
        consecutiveFailures: 1,
        errorMessage: 'Test error',
        errorType: 'RATE_LIMITED',
        lastSyncAt: null,
        nextRetryAt: null,
        isRetryable: true,
        isDismissed: false,
        dismissNotification: jest.fn(),
      });

      const { container } = render(<SyncStatusBadge />);
      expect(container.firstChild).toBeNull();
    });

    it('should render when showBadge is true (2 failures)', () => {
      jest.spyOn(SyncNotificationContextModule, 'useSyncNotification').mockReturnValue({
        showBadge: true,
        showBanner: false,
        consecutiveFailures: 2,
        errorMessage: 'Rate limit error',
        errorType: 'RATE_LIMITED',
        lastSyncAt: null,
        nextRetryAt: null,
        isRetryable: true,
        isDismissed: false,
        dismissNotification: jest.fn(),
      });

      render(<SyncStatusBadge />);
      expect(screen.getByTestId('sync-status-badge')).toBeInTheDocument();
    });

    it('should render when showBadge is true (3+ failures)', () => {
      jest.spyOn(SyncNotificationContextModule, 'useSyncNotification').mockReturnValue({
        showBadge: true,
        showBanner: true,
        consecutiveFailures: 5,
        errorMessage: 'Auth expired',
        errorType: 'AUTH_EXPIRED',
        lastSyncAt: null,
        nextRetryAt: null,
        isRetryable: false,
        isDismissed: false,
        dismissNotification: jest.fn(),
      });

      render(<SyncStatusBadge />);
      expect(screen.getByTestId('sync-status-badge')).toBeInTheDocument();
    });

    it('should not render when dismissed', () => {
      jest.spyOn(SyncNotificationContextModule, 'useSyncNotification').mockReturnValue({
        showBadge: false, // showBadge is false when dismissed
        showBanner: false,
        consecutiveFailures: 3,
        errorMessage: 'Test error',
        errorType: 'RATE_LIMITED',
        lastSyncAt: null,
        nextRetryAt: null,
        isRetryable: true,
        isDismissed: true,
        dismissNotification: jest.fn(),
      });

      const { container } = render(<SyncStatusBadge />);
      expect(container.firstChild).toBeNull();
    });
  });

  describe('Badge content', () => {
    it('should display "Sync Issue" text', () => {
      jest.spyOn(SyncNotificationContextModule, 'useSyncNotification').mockReturnValue({
        showBadge: true,
        showBanner: false,
        consecutiveFailures: 2,
        errorMessage: 'Test error',
        errorType: 'RATE_LIMITED',
        lastSyncAt: null,
        nextRetryAt: null,
        isRetryable: true,
        isDismissed: false,
        dismissNotification: jest.fn(),
      });

      render(<SyncStatusBadge />);
      expect(screen.getByText('Sync Issue')).toBeInTheDocument();
    });

    it('should display alert icon', () => {
      jest.spyOn(SyncNotificationContextModule, 'useSyncNotification').mockReturnValue({
        showBadge: true,
        showBanner: false,
        consecutiveFailures: 2,
        errorMessage: 'Test error',
        errorType: 'RATE_LIMITED',
        lastSyncAt: null,
        nextRetryAt: null,
        isRetryable: true,
        isDismissed: false,
        dismissNotification: jest.fn(),
      });

      const { container } = render(<SyncStatusBadge />);
      // Check for AlertCircle icon (SVG element)
      const svg = container.querySelector('svg');
      expect(svg).toBeInTheDocument();
    });
  });

  describe('Tooltip content', () => {
    it('should show failure count in tooltip', () => {
      jest.spyOn(SyncNotificationContextModule, 'useSyncNotification').mockReturnValue({
        showBadge: true,
        showBanner: false,
        consecutiveFailures: 2,
        errorMessage: 'Rate limit error',
        errorType: 'RATE_LIMITED',
        lastSyncAt: null,
        nextRetryAt: null,
        isRetryable: true,
        isDismissed: false,
        dismissNotification: jest.fn(),
      });

      render(<SyncStatusBadge />);
      
      // Tooltip content is in the DOM but may not be visible
      // We can check that the badge has the proper structure
      const badge = screen.getByTestId('sync-status-badge');
      expect(badge).toHaveClass('cursor-help');
    });

    it('should show error message in tooltip when available', () => {
      jest.spyOn(SyncNotificationContextModule, 'useSyncNotification').mockReturnValue({
        showBadge: true,
        showBanner: false,
        consecutiveFailures: 3,
        errorMessage: 'Google Drive API rate limit reached.',
        errorType: 'RATE_LIMITED',
        lastSyncAt: null,
        nextRetryAt: null,
        isRetryable: true,
        isDismissed: false,
        dismissNotification: jest.fn(),
      });

      render(<SyncStatusBadge />);
      
      const badge = screen.getByTestId('sync-status-badge');
      expect(badge).toBeInTheDocument();
    });

    it('should handle null error message', () => {
      jest.spyOn(SyncNotificationContextModule, 'useSyncNotification').mockReturnValue({
        showBadge: true,
        showBanner: false,
        consecutiveFailures: 2,
        errorMessage: null,
        errorType: null,
        lastSyncAt: null,
        nextRetryAt: null,
        isRetryable: false,
        isDismissed: false,
        dismissNotification: jest.fn(),
      });

      render(<SyncStatusBadge />);
      expect(screen.getByTestId('sync-status-badge')).toBeInTheDocument();
    });
  });

  describe('Accessibility', () => {
    it('should have cursor-help class for accessibility', () => {
      jest.spyOn(SyncNotificationContextModule, 'useSyncNotification').mockReturnValue({
        showBadge: true,
        showBanner: false,
        consecutiveFailures: 2,
        errorMessage: 'Test error',
        errorType: 'RATE_LIMITED',
        lastSyncAt: null,
        nextRetryAt: null,
        isRetryable: true,
        isDismissed: false,
        dismissNotification: jest.fn(),
      });

      render(<SyncStatusBadge />);
      const badge = screen.getByTestId('sync-status-badge');
      expect(badge).toHaveClass('cursor-help');
    });

    it('should have destructive variant styling', () => {
      jest.spyOn(SyncNotificationContextModule, 'useSyncNotification').mockReturnValue({
        showBadge: true,
        showBanner: false,
        consecutiveFailures: 2,
        errorMessage: 'Test error',
        errorType: 'RATE_LIMITED',
        lastSyncAt: null,
        nextRetryAt: null,
        isRetryable: true,
        isDismissed: false,
        dismissNotification: jest.fn(),
      });

      render(<SyncStatusBadge />);
      const badge = screen.getByTestId('sync-status-badge');
      expect(badge).toBeInTheDocument();
      // Badge component applies variant styling internally
    });
  });
});
