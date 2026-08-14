import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';
import { render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { SyncNotificationProvider, useSyncNotification } from '@/contexts/SyncNotificationContext';
import * as useSyncStatusModule from '@/hooks/useSyncStatus';
import * as useToastModule from '@/hooks/use-toast';

/**
 * Unit tests for SyncNotificationProvider
 * Tests state management, tiered alerts, dismiss functionality, and toast triggering
 * 
 * Test scenarios:
 * - Tiered alerts: showBadge (2+ failures), showBanner (3+ failures)
 * - Dismiss functionality and localStorage persistence
 * - Toast triggering for new error types
 * - Error type changes
 */

// Mock dependencies
jest.mock('@/hooks/useSyncStatus');
jest.mock('@/hooks/use-toast');

// Test component that uses the context
function TestComponent() {
  const context = useSyncNotification();
  
  return (
    <div>
      <div data-testid="consecutive-failures">{context.consecutiveFailures}</div>
      <div data-testid="error-message">{context.errorMessage || 'none'}</div>
      <div data-testid="error-type">{context.errorType || 'none'}</div>
      <div data-testid="show-badge">{context.showBadge ? 'yes' : 'no'}</div>
      <div data-testid="show-banner">{context.showBanner ? 'yes' : 'no'}</div>
      <div data-testid="is-dismissed">{context.isDismissed ? 'yes' : 'no'}</div>
      <button data-testid="dismiss-button" onClick={context.dismissNotification}>
        Dismiss
      </button>
    </div>
  );
}

describe('SyncNotificationProvider', () => {
  let mockToast: jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();

    // Mock toast
    mockToast = jest.fn().mockReturnValue({
      id: 'test-toast-id',
      dismiss: jest.fn(),
      update: jest.fn(),
    });
    jest.spyOn(useToastModule, 'useToast').mockReturnValue({
      toast: mockToast as any,
      dismiss: jest.fn(),
      toasts: [],
    });
  });

  afterEach(() => {
    localStorage.clear();
  });

  describe('Tiered alerts - showBadge (2+ failures)', () => {
    it('should not show badge with 0 failures', () => {
      jest.spyOn(useSyncStatusModule, 'useSyncStatus').mockReturnValue({
        data: {
          consecutiveFailures: 0,
          hasPersistentError: false,
          errorMessage: null,
          errorType: null,
          lastSyncAt: null,
          lastError: null,
          lastErrorAt: null,
          isRetryable: null,
          nextRetryAt: null,
        },
        isError: false,
        isLoading: false,
      } as any);

      render(
        <SyncNotificationProvider>
          <TestComponent />
        </SyncNotificationProvider>
      );

      expect(screen.getByTestId('show-badge').textContent).toBe('no');
      expect(screen.getByTestId('show-banner').textContent).toBe('no');
    });

    it('should not show badge with 1 failure', () => {
      jest.spyOn(useSyncStatusModule, 'useSyncStatus').mockReturnValue({
        data: {
          consecutiveFailures: 1,
          hasPersistentError: false,
          errorMessage: null,
          errorType: null,
          lastSyncAt: null,
          lastError: null,
          lastErrorAt: null,
          isRetryable: null,
          nextRetryAt: null,
        },
        isError: false,
        isLoading: false,
      } as any);

      render(
        <SyncNotificationProvider>
          <TestComponent />
        </SyncNotificationProvider>
      );

      expect(screen.getByTestId('show-badge').textContent).toBe('no');
    });

    it('should show badge at 2 failures', () => {
      jest.spyOn(useSyncStatusModule, 'useSyncStatus').mockReturnValue({
        data: {
          consecutiveFailures: 2,
          hasPersistentError: false,
          errorMessage: null,
          errorType: null,
          lastSyncAt: null,
          lastError: null,
          lastErrorAt: null,
          isRetryable: null,
          nextRetryAt: null,
        },
        isError: false,
        isLoading: false,
      } as any);

      render(
        <SyncNotificationProvider>
          <TestComponent />
        </SyncNotificationProvider>
      );

      expect(screen.getByTestId('show-badge').textContent).toBe('yes');
      expect(screen.getByTestId('show-banner').textContent).toBe('no'); // Not 3+ yet
    });
  });

  describe('Tiered alerts - showBanner (3+ failures)', () => {
    it('should show banner at 3 failures', () => {
      jest.spyOn(useSyncStatusModule, 'useSyncStatus').mockReturnValue({
        data: {
          consecutiveFailures: 3,
          hasPersistentError: true,
          errorMessage: 'Test error message',
          errorType: 'RATE_LIMITED',
          lastSyncAt: null,
          lastError: 'RATE_LIMITED',
          lastErrorAt: null,
          isRetryable: true,
          nextRetryAt: null,
        },
        isError: false,
        isLoading: false,
      } as any);

      render(
        <SyncNotificationProvider>
          <TestComponent />
        </SyncNotificationProvider>
      );

      expect(screen.getByTestId('show-badge').textContent).toBe('yes');
      expect(screen.getByTestId('show-banner').textContent).toBe('yes');
    });

    it('should show banner at 5 failures', () => {
      jest.spyOn(useSyncStatusModule, 'useSyncStatus').mockReturnValue({
        data: {
          consecutiveFailures: 5,
          hasPersistentError: true,
          errorMessage: 'Test error message',
          errorType: 'AUTH_EXPIRED',
          lastSyncAt: null,
          lastError: 'AUTH_EXPIRED',
          lastErrorAt: null,
          isRetryable: false,
          nextRetryAt: null,
        },
        isError: false,
        isLoading: false,
      } as any);

      render(
        <SyncNotificationProvider>
          <TestComponent />
        </SyncNotificationProvider>
      );

      expect(screen.getByTestId('show-banner').textContent).toBe('yes');
    });
  });

  describe('Dismiss functionality', () => {
    it('should hide badge and banner when dismissed', async () => {
      const user = userEvent.setup();

      jest.spyOn(useSyncStatusModule, 'useSyncStatus').mockReturnValue({
        data: {
          consecutiveFailures: 3,
          hasPersistentError: true,
          errorMessage: 'Test error',
          errorType: 'RATE_LIMITED',
          lastSyncAt: null,
          lastError: 'RATE_LIMITED',
          lastErrorAt: null,
          isRetryable: true,
          nextRetryAt: null,
        },
        isError: false,
        isLoading: false,
      } as any);

      render(
        <SyncNotificationProvider>
          <TestComponent />
        </SyncNotificationProvider>
      );

      expect(screen.getByTestId('show-badge').textContent).toBe('yes');
      expect(screen.getByTestId('show-banner').textContent).toBe('yes');

      await user.click(screen.getByTestId('dismiss-button'));

      expect(screen.getByTestId('show-badge').textContent).toBe('no');
      expect(screen.getByTestId('show-banner').textContent).toBe('no');
      expect(screen.getByTestId('is-dismissed').textContent).toBe('yes');
    });

    it('should persist dismissal to localStorage', async () => {
      const user = userEvent.setup();

      jest.spyOn(useSyncStatusModule, 'useSyncStatus').mockReturnValue({
        data: {
          consecutiveFailures: 3,
          hasPersistentError: true,
          errorMessage: 'Test error',
          errorType: 'RATE_LIMITED',
          lastSyncAt: null,
          lastError: 'RATE_LIMITED',
          lastErrorAt: null,
          isRetryable: true,
          nextRetryAt: null,
        },
        isError: false,
        isLoading: false,
      } as any);

      render(
        <SyncNotificationProvider>
          <TestComponent />
        </SyncNotificationProvider>
      );

      await user.click(screen.getByTestId('dismiss-button'));

      expect(localStorage.getItem('sync-notification-dismissed')).toBe('RATE_LIMITED');
    });

    it('should restore dismissal state from localStorage', () => {
      localStorage.setItem('sync-notification-dismissed', 'RATE_LIMITED');

      jest.spyOn(useSyncStatusModule, 'useSyncStatus').mockReturnValue({
        data: {
          consecutiveFailures: 3,
          hasPersistentError: true,
          errorMessage: 'Test error',
          errorType: 'RATE_LIMITED',
          lastSyncAt: null,
          lastError: 'RATE_LIMITED',
          lastErrorAt: null,
          isRetryable: true,
          nextRetryAt: null,
        },
        isError: false,
        isLoading: false,
      } as any);

      render(
        <SyncNotificationProvider>
          <TestComponent />
        </SyncNotificationProvider>
      );

      expect(screen.getByTestId('is-dismissed').textContent).toBe('yes');
      expect(screen.getByTestId('show-badge').textContent).toBe('no');
    });

    it('should clear dismissal when error type changes', () => {
      localStorage.setItem('sync-notification-dismissed', 'RATE_LIMITED');

      jest.spyOn(useSyncStatusModule, 'useSyncStatus').mockReturnValue({
        data: {
          consecutiveFailures: 3,
          hasPersistentError: true,
          errorMessage: 'Auth error',
          errorType: 'AUTH_EXPIRED', // Different error type
          lastSyncAt: null,
          lastError: 'AUTH_EXPIRED',
          lastErrorAt: null,
          isRetryable: false,
          nextRetryAt: null,
        },
        isError: false,
        isLoading: false,
      } as any);

      render(
        <SyncNotificationProvider>
          <TestComponent />
        </SyncNotificationProvider>
      );

      expect(screen.getByTestId('is-dismissed').textContent).toBe('no');
      expect(screen.getByTestId('show-badge').textContent).toBe('yes');
      expect(localStorage.getItem('sync-notification-dismissed')).toBeNull();
    });
  });

  describe('Toast triggering for new error types', () => {
    it('should show toast when persistent error first appears', async () => {
      jest.spyOn(useSyncStatusModule, 'useSyncStatus').mockReturnValue({
        data: {
          consecutiveFailures: 3,
          hasPersistentError: true,
          errorMessage: 'Rate limit error',
          errorType: 'RATE_LIMITED',
          lastSyncAt: null,
          lastError: 'RATE_LIMITED',
          lastErrorAt: null,
          isRetryable: true,
          nextRetryAt: null,
        },
        isError: false,
        isLoading: false,
      } as any);

      render(
        <SyncNotificationProvider>
          <TestComponent />
        </SyncNotificationProvider>
      );

      await waitFor(() => {
        expect(mockToast).toHaveBeenCalledWith({
          title: 'Sync Issue Detected',
          description: 'Rate limit error',
          variant: 'destructive',
          duration: 8000,
        });
      });
    });

    it('should use default variant for AUTH_EXPIRED errors', async () => {
      jest.spyOn(useSyncStatusModule, 'useSyncStatus').mockReturnValue({
        data: {
          consecutiveFailures: 3,
          hasPersistentError: true,
          errorMessage: 'Auth expired',
          errorType: 'AUTH_EXPIRED',
          lastSyncAt: null,
          lastError: 'AUTH_EXPIRED',
          lastErrorAt: null,
          isRetryable: false,
          nextRetryAt: null,
        },
        isError: false,
        isLoading: false,
      } as any);

      render(
        <SyncNotificationProvider>
          <TestComponent />
        </SyncNotificationProvider>
      );

      await waitFor(() => {
        expect(mockToast).toHaveBeenCalledWith({
          title: 'Sync Issue Detected',
          description: 'Auth expired',
          variant: 'default', // Special variant for auth errors
          duration: 8000,
        });
      });
    });

    it('should not show duplicate toasts for same error type', async () => {
      const { rerender } = render(
        <SyncNotificationProvider>
          <TestComponent />
        </SyncNotificationProvider>
      );

      jest.spyOn(useSyncStatusModule, 'useSyncStatus').mockReturnValue({
        data: {
          consecutiveFailures: 3,
          hasPersistentError: true,
          errorMessage: 'Rate limit error',
          errorType: 'RATE_LIMITED',
          lastSyncAt: null,
          lastError: 'RATE_LIMITED',
          lastErrorAt: null,
          isRetryable: true,
          nextRetryAt: null,
        },
        isError: false,
        isLoading: false,
      } as any);

      rerender(
        <SyncNotificationProvider>
          <TestComponent />
        </SyncNotificationProvider>
      );

      await waitFor(() => {
        expect(mockToast).toHaveBeenCalledTimes(1);
      });

      // Rerender with same error
      rerender(
        <SyncNotificationProvider>
          <TestComponent />
        </SyncNotificationProvider>
      );

      // Should not trigger another toast
      expect(mockToast).toHaveBeenCalledTimes(1);
    });

    it('should clear toast state when error is resolved', async () => {
      const { rerender } = render(
        <SyncNotificationProvider>
          <TestComponent />
        </SyncNotificationProvider>
      );

      // First render with error
      jest.spyOn(useSyncStatusModule, 'useSyncStatus').mockReturnValue({
        data: {
          consecutiveFailures: 3,
          hasPersistentError: true,
          errorMessage: 'Rate limit error',
          errorType: 'RATE_LIMITED',
          lastSyncAt: null,
          lastError: 'RATE_LIMITED',
          lastErrorAt: null,
          isRetryable: true,
          nextRetryAt: null,
        },
        isError: false,
        isLoading: false,
      } as any);

      rerender(
        <SyncNotificationProvider>
          <TestComponent />
        </SyncNotificationProvider>
      );

      await waitFor(() => {
        expect(mockToast).toHaveBeenCalledTimes(1);
      });

      // Resolve error
      jest.spyOn(useSyncStatusModule, 'useSyncStatus').mockReturnValue({
        data: {
          consecutiveFailures: 0,
          hasPersistentError: false,
          errorMessage: null,
          errorType: null,
          lastSyncAt: null,
          lastError: null,
          lastErrorAt: null,
          isRetryable: null,
          nextRetryAt: null,
        },
        isError: false,
        isLoading: false,
      } as any);

      rerender(
        <SyncNotificationProvider>
          <TestComponent />
        </SyncNotificationProvider>
      );

      expect(screen.getByTestId('is-dismissed').textContent).toBe('no');
    });
  });

  describe('Context data exposure', () => {
    it('should expose all sync status data', () => {
      const lastSyncAt = '2025-01-01T12:00:00Z';
      const nextRetryAt = '2025-01-01T13:00:00Z';

      jest.spyOn(useSyncStatusModule, 'useSyncStatus').mockReturnValue({
        data: {
          consecutiveFailures: 3,
          hasPersistentError: true,
          errorMessage: 'Test error',
          errorType: 'RATE_LIMITED',
          lastSyncAt,
          lastError: 'RATE_LIMITED',
          lastErrorAt: '2025-01-01T12:30:00Z',
          isRetryable: true,
          nextRetryAt,
        },
        isError: false,
        isLoading: false,
      } as any);

      render(
        <SyncNotificationProvider>
          <TestComponent />
        </SyncNotificationProvider>
      );

      expect(screen.getByTestId('consecutive-failures').textContent).toBe('3');
      expect(screen.getByTestId('error-message').textContent).toBe('Test error');
      expect(screen.getByTestId('error-type').textContent).toBe('RATE_LIMITED');
    });
  });
});
