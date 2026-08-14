export interface GoogleAuthResult {
  success: boolean;
  error?: string;
}

export function openGoogleAuthPopup(): Promise<GoogleAuthResult> {
  return new Promise((resolve) => {
    // Open popup window
    const popup = window.open(
      '/api/auth/google?popup=true',
      'googleAuth',
      'width=500,height=600,scrollbars=yes,resizable=yes'
    );

    if (!popup) {
      resolve({ success: false, error: 'Popup blocked' });
      return;
    }

    // Listen for messages from the popup
    const messageListener = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) {
        return;
      }

      if (event.data.type === 'GOOGLE_AUTH_SUCCESS') {
        window.removeEventListener('message', messageListener);
        resolve({ success: true });
      } else if (event.data.type === 'GOOGLE_AUTH_ERROR') {
        window.removeEventListener('message', messageListener);
        resolve({ success: false, error: event.data.error || 'Authentication failed' });
      }
    };

    window.addEventListener('message', messageListener);

    // Handle popup being closed manually
    const checkClosed = setInterval(() => {
      if (popup.closed) {
        clearInterval(checkClosed);
        window.removeEventListener('message', messageListener);
        resolve({ success: false, error: 'Authentication cancelled' });
      }
    }, 1000);
  });
}