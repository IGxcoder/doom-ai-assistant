// Bridge between the Doom Android app (WebView + native bridge "DoomNative") and this web UI.
// In a normal browser all functions are harmless no-ops.
const N = typeof window !== 'undefined' && window.DoomNative ? window.DoomNative : null;
export const isApp = !!N;

export const app = {
  isApp,
  onToken(token) { try { N && N.onToken(token || ''); } catch { } },
  onLogout() { try { N && N.onLogout(); } catch { } },
  getServer() { try { return N ? N.getServer() : ''; } catch { return ''; } },
  setServer(url) { try { N && N.setServer(url); } catch { } },
  nativeStatus() { try { return N ? JSON.parse(N.getNativeStatus()) : null; } catch { return null; } },
  openAccessibility() { try { N && N.openAccessibilitySettings(); } catch { } },
  openNotificationListener() { try { N && N.openNotificationListenerSettings(); } catch { } },
  openOverlay() { try { N && N.openOverlaySettings(); } catch { } },
  openBattery() { try { N && N.openBatterySettings(); } catch { } },
  openDeviceAdmin() { try { N && N.openDeviceAdmin(); } catch { } },
  setAutoAnswer(on) { try { N && N.setAutoAnswer(!!on); } catch { } },
  setAlwaysListen(on) { try { N && N.setAlwaysListen(!!on); } catch { } },
  isListening() { try { return N ? !!N.isListening() : false; } catch { return false; } },
  setOverlay(on) { try { N && N.setOverlay(!!on); } catch { } },
  setPaymentMode(on) { try { N && N.setPaymentMode(!!on); } catch { } },
  isPaymentMode() { try { return N ? !!N.isPaymentMode() : false; } catch { return false; } },
  startService() { try { N && N.startService(); } catch { } },
  stopService() { try { N && N.stopService(); } catch { } },
  requestPermissions() { try { N && N.requestPermissions(); } catch { } },
  call(number) { try { N && N.callPhone(number); } catch { } }
};

// Called once at boot: read token from hash (#token=...) that the native app passes in; write token to native prefs.
export function initAppBridge() {
  if (typeof window === 'undefined') return;
  try {
    const m = window.location.hash.match(/token=([^&]+)/);
    if (m) { const t = decodeURIComponent(m[1]); localStorage.setItem('doom_token', t); window.history.replaceState(null, '', window.location.pathname + window.location.search); }
  } catch { }
  if (isApp) { try { const t = localStorage.getItem('doom_token'); if (t && N) N.onToken(t); } catch { } }
}
