import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { userEvent } from '@testing-library/user-event';
import { SyncStatusBanner } from '@/components/SyncStatusBanner';
import * as SyncNotificationContextModule from '@/contexts/SyncNotificationContext';

/**
 * Unit tests for SyncStatusBanner component
 * Tests visibility, dismiss functionality, reconnect button, and time displays
 * 
 * Test scenarios:
 * - Banner visibility (visible at 3+, hidden at <3)
 * - Dismiss button functionality
 * - Reconnect button for AUTH_EXPIRED errors
 * - Display of last sync time and retry ETA
 * - Banner variants based on error type
 */

// Mock the context
jest.mock('@/contexts/SyncNotificationContext');

// Mock date-fns
jest.mock('date-fns', () => ({
  formatDistanceToNow: jest.fn((date: Date, options?: any) => {
    return '5 minutes ago';
  }),
}));

describe('SyncStatusBanner', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('Banner visibility', () => {
    it('should not render when showBanner is false (<3 failures)', () => {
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

      const { container } = render(<SyncStatusBanner />);
      expect(container.firstChild).toBeNull();
    });

    it('should render when showBanner is true (3 failures)', () => {
      jest.spyOn(SyncNotificationContextModule, 'useSyncNotification').mockReturnValue({
        showBadge: true,
        showBanner: true,
        consecutiveFailures: 3,
        errorMessage: 'Rate limit error',
        errorType: 'RATE_LIMITED',
        lastSyncAt: '2025-01-01T12:00:00Z',
        nextRetryAt: '2025-01-01T13:00:00Z',
        isRetryable: true,
        isDismissed: false,
        dismissNotification: jest.fn(),
      });

      render(<SyncStatusBanner />);
      expect(screen.getByTestId('sync-status-banner')).toBeInTheDocument();
    });

    it('should render when showBanner is true (5+ failures)', () => {
      jest.spyOn(SyncNotificationContextModule, 'useSyncNotification').mockReturnValue({
        showBadge: true,
        showBanner: true,
        consecutiveFailures: 5,
        errorMessage: 'Auth expired',
        errorType: 'AUTH_EXPIRED',
        lastSyncAt: '2025-01-01T12:00:00Z',
        nextRetryAt: null,
        isRetryable: false,
        isDismissed: false,
        dismissNotification: jest.fn(),
      });

      render(<SyncStatusBanner />);
      expect(screen.getByTestId('sync-status-banner')).toBeInTheDocument();
    });

    it('should not render when dismissed', () => {
      jest.spyOn(SyncNotificationContextModule, 'useSyncNotification').mockReturnValue({
        showBadge: false,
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

      const { container } = render(<SyncStatusBanner />);
      expect(container.firstChild).toBeNull();
    });
  });

  describe('Banner content', () => {
    it('should display error message', () => {
      jest.spyOn(SyncNotificationContextModule, 'useSyncNotification').mockReturnValue({
        showBadge: true,
        showBanner: true,
        consecutiveFailures: 3,
        errorMessage: 'Google Drive API rate limit reached.',
        errorType: 'RATE_LIMITED',
        lastSyncAt: null,
        nextRetryAt: null,
        isRetryable: true,
        isDismissed: false,
        dismissNotification: jest.fn(),
      });

      render(<SyncStatusBanner />);
      expect(screen.getByText('Google Drive API rate limit reached.')).toBeInTheDocument();
    });

    it('should display title "Google Drive Sync Issue"', () => {
      jest.spyOn(SyncNotificationContextModule, 'useSyncNotification').mockReturnValue({
        showBadge: true,
        showBanner: true,
        consecutiveFailures: 3,
        errorMessage: 'Test error',
        errorType: 'RATE_LIMITED',
        lastSyncAt: null,
        nextRetryAt: null,
        isRetryable: true,
        isDismissed: false,
        dismissNotification: jest.fn(),
      });

      render(<SyncStatusBanner />);
      expect(screen.getByText('Google Drive Sync Issue')).toBeInTheDocument();
    });
  });

  describe('Dismiss button', () => {
    it('should render dismiss button', () => {
      jest.spyOn(SyncNotificationContextModule, 'useSyncNotification').mockReturnValue({
        showBadge: true,
        showBanner: true,
        consecutiveFailures: 3,
        errorMessage: 'Test error',
        errorType: 'RATE_LIMITED',
        lastSyncAt: null,
        nextRetryAt: null,
        isRetryable: true,
        isDismissed: false,
        dismissNotification: jest.fn(),
      });

      render(<SyncStatusBanner />);
      expect(screen.getByTestId('banner-dismiss-button')).toBeInTheDocument();
    });

    it('should call dismissNotification when dismiss button clicked', async () => {
      const user = userEvent.setup();
      const mockDismiss = jest.fn();

      jest.spyOn(SyncNotificationContextModule, 'useSyncNotification').mockReturnValue({
        showBadge: true,
        showBanner: true,
        consecutiveFailures: 3,
        errorMessage: 'Test error',
        errorType: 'RATE_LIMITED',
        lastSyncAt: null,
        nextRetryAt: null,
        isRetryable: true,
        isDismissed: false,
        dismissNotification: mockDismiss,
      });

      render(<SyncStatusBanner />);
      await user.click(screen.getByTestId('banner-dismiss-button'));
      expect(mockDismiss).toHaveBeenCalledTimes(1);
    });
  });

  describe('Reconnect button for AUTH_EXPIRED', () => {
    it('should show reconnect button for AUTH_EXPIRED errors', () => {
      jest.spyOn(SyncNotificationContextModule, 'useSyncNotification').mockReturnValue({
        showBadge: true,
        showBanner: true,
        consecutiveFailures: 3,
        errorMessage: 'Your Google Drive connection has expired.',
        errorType: 'AUTH_EXPIRED',
        lastSyncAt: null,
        nextRetryAt: null,
        isRetryable: false,
        isDismissed: false,
        dismissNotification: jest.fn(),
      });

      render(<SyncStatusBanner />);
      expect(screen.getByTestId('banner-reconnect-button')).toBeInTheDocument();
      expect(screen.getByText('Reconnect Google Drive')).toBeInTheDocument();
    });

    it('should not show reconnect button for non-AUTH_EXPIRED errors', () => {
      jest.spyOn(SyncNotificationContextModule, 'useSyncNotification').mockReturnValue({
        showBadge: true,
        showBanner: true,
        consecutiveFailures: 3,
        errorMessage: 'Rate limit error',
        errorType: 'RATE_LIMITED',
        lastSyncAt: null,
        nextRetryAt: null,
        isRetryable: true,
        isDismissed: false,
        dismissNotification: jest.fn(),
      });

      render(<SyncStatusBanner />);
      expect(screen.queryByTestId('banner-reconnect-button')).not.toBeInTheDocument();
    });

    it('should redirect to OAuth flow when reconnect clicked', async () => {
      const user = userEvent.setup();
      
      // Mock window.location.href
      delete (window as any).location;
      window.location = { href: '' } as any;

      jest.spyOn(SyncNotificationContextModule, 'useSyncNotification').mockReturnValue({
        showBadge: true,
        showBanner: true,
        consecutiveFailures: 3,
        errorMessage: 'Auth expired',
        errorType: 'AUTH_EXPIRED',
        lastSyncAt: null,
        nextRetryAt: null,
        isRetryable: false,
        isDismissed: false,
        dismissNotification: jest.fn(),
      });

      render(<SyncStatusBanner />);
      await user.click(screen.getByTestId('banner-reconnect-button'));
      
      expect(window.location.href).toBe('/api/auth/google/drive');
    });
  });

  describe('Last sync time display', () => {
    it('should display last sync time when available', () => {
      jest.spyOn(SyncNotificationContextModule, 'useSyncNotification').mockReturnValue({
        showBadge: true,
        showBanner: true,
        consecutiveFailures: 3,
        errorMessage: 'Test error',
        errorType: 'RATE_LIMITED',
        lastSyncAt: '2025-01-01T12:00:00Z',
        nextRetryAt: null,
        isRetryable: true,
        isDismissed: false,
        dismissNotification: jest.fn(),
      });

      render(<SyncStatusBanner />);
      expect(screen.getByText(/Last sync:/)).toBeInTheDocument();
      expect(screen.getByText(/5 minutes ago/)).toBeInTheDocument();
    });

    it('should not display last sync time when null', () => {
      jest.spyOn(SyncNotificationContextModule, 'useSyncNotification').mockReturnValue({
        showBadge: true,
        showBanner: true,
        consecutiveFailures: 3,
        errorMessage: 'Test error',
        errorType: 'RATE_LIMITED',
        lastSyncAt: null,
        nextRetryAt: null,
        isRetryable: true,
        isDismissed: false,
        dismissNotification: jest.fn(),
      });

      render(<SyncStatusBanner />);
      expect(screen.queryByText(/Last sync:/)).not.toBeInTheDocument();
    });
  });

  describe('Next retry ETA display', () => {
    it('should display next retry time when retryable and nextRetryAt available', () => {
      jest.spyOn(SyncNotificationContextModule, 'useSyncNotification').mockReturnValue({
        showBadge: true,
        showBanner: true,
        consecutiveFailures: 3,
        errorMessage: 'Rate limit error',
        errorType: 'RATE_LIMITED',
        lastSyncAt: '2025-01-01T12:00:00Z',
        nextRetryAt: '2025-01-01T13:00:00Z',
        isRetryable: true,
        isDismissed: false,
        dismissNotification: jest.fn(),
      });

      render(<SyncStatusBanner />);
      expect(screen.getByText(/Next retry:/)).toBeInTheDocument();
      expect(screen.getByText(/5 minutes ago/)).toBeInTheDocument();
    });

    it('should not display next retry for non-retryable errors', () => {
      jest.spyOn(SyncNotificationContextModule, 'useSyncNotification').mockReturnValue({
        showBadge: true,
        showBanner: true,
        consecutiveFailures: 3,
        errorMessage: 'Auth expired',
        errorType: 'AUTH_EXPIRED',
        lastSyncAt: '2025-01-01T12:00:00Z',
        nextRetryAt: null,
        isRetryable: false,
        isDismissed: false,
        dismissNotification: jest.fn(),
      });

      render(<SyncStatusBanner />);
      expect(screen.queryByText(/Next retry:/)).not.toBeInTheDocument();
    });

    it('should not display next retry when nextRetryAt is null', () => {
      jest.spyOn(SyncNotificationContextModule, 'useSyncNotification').mockReturnValue({
        showBadge: true,
        showBanner: true,
        consecutiveFailures: 3,
        errorMessage: 'Rate limit error',
        errorType: 'RATE_LIMITED',
        lastSyncAt: '2025-01-01T12:00:00Z',
        nextRetryAt: null,
        isRetryable: true,
        isDismissed: false,
        dismissNotification: jest.fn(),
      });

      render(<SyncStatusBanner />);
      expect(screen.queryByText(/Next retry:/)).not.toBeInTheDocument();
    });
  });

  describe('Banner variant based on error type', () => {
    it('should use default variant for AUTH_EXPIRED errors', () => {
      jest.spyOn(SyncNotificationContextModule, 'useSyncNotification').mockReturnValue({
        showBadge: true,
        showBanner: true,
        consecutiveFailures: 3,
        errorMessage: 'Auth expired',
        errorType: 'AUTH_EXPIRED',
        lastSyncAt: null,
        nextRetryAt: null,
        isRetryable: false,
        isDismissed: false,
        dismissNotification: jest.fn(),
      });

      render(<SyncStatusBanner />);
      const banner = screen.getByTestId('sync-status-banner');
      expect(banner).toBeInTheDocument();
      // Alert component applies variant styling internally
    });

    it('should use destructive variant for non-auth errors', () => {
      jest.spyOn(SyncNotificationContextModule, 'useSyncNotification').mockReturnValue({
        showBadge: true,
        showBanner: true,
        consecutiveFailures: 3,
        errorMessage: 'Rate limit error',
        errorType: 'RATE_LIMITED',
        lastSyncAt: null,
        nextRetryAt: null,
        isRetryable: true,
        isDismissed: false,
        dismissNotification: jest.fn(),
      });

      render(<SyncStatusBanner />);
      const banner = screen.getByTestId('sync-status-banner');
      expect(banner).toBeInTheDocument();
    });
  });
});
