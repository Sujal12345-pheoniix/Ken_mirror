// ============================================================================
// DUPLI BROWSER EXTENSION - BACKGROUND SERVICE WORKER (Manifest V3)
// Handles session capture management, cookie extraction, and API communication.
// ============================================================================

interface CaptureSession {
  appId: string;
  recording: boolean;
  pagesCaptured: number;
}

let activeSession: CaptureSession | null = null;
const DUPLI_API_URL = 'https://api.dupli.io/v1'; // Configuration fallback

// Listen for lifecycle events and extension actions
chrome.runtime.onInstalled.addListener(() => {
  console.log('[Dupli Background] Service worker initialized successfully');
  chrome.storage.local.set({ recordingStatus: 'idle', sessionData: null });
});

// Receive messages from Popup or Content Scripts
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const { action, payload } = message;

  switch (action) {
    case 'START_RECORDING':
      startRecording(payload.appId, payload.url)
        .then(session => sendResponse({ success: true, session }))
        .catch(err => sendResponse({ success: false, error: err.message }));
      return true; // Keep message channel open for async response

    case 'STOP_RECORDING':
      stopRecording()
        .then(result => sendResponse({ success: true, result }))
        .catch(err => sendResponse({ success: false, error: err.message }));
      return true;

    case 'RECORD_DOM_SNAPSHOT':
      if (activeSession && activeSession.recording) {
        uploadDomSnapshot(sender.tab?.url || '', payload.html, payload.title)
          .then(() => {
            activeSession!.pagesCaptured++;
            sendResponse({ success: true, pagesCaptured: activeSession!.pagesCaptured });
          })
          .catch(err => sendResponse({ success: false, error: err.message }));
        return true;
      }
      sendResponse({ success: false, error: 'No active recording session' });
      break;

    case 'GET_STATUS':
      sendResponse({ activeSession });
      break;

    default:
      sendResponse({ error: `Unknown action: ${action}` });
  }
});

/**
 * Initiates user session recording and extracts cookies for the target host
 */
async function startRecording(appId: string, url: string): Promise<CaptureSession> {
  console.log(`[Dupli Background] Starting recording session for App: ${appId} at ${url}`);
  
  const parsedUrl = new URL(url);
  
  // Extract all cookies associated with target application domain for mirroring
  const cookies = await chrome.cookies.getAll({ domain: parsedUrl.hostname });
  
  activeSession = {
    appId,
    recording: true,
    pagesCaptured: 0
  };

  // Persist session to local extension state
  await chrome.storage.local.set({
    recordingStatus: 'active',
    sessionData: activeSession,
    authCookies: cookies
  });

  // Notify active tab content script to begin action tracking
  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (activeTab?.id) {
    await chrome.tabs.sendMessage(activeTab.id, { action: 'INITIALIZE_CAPTURE', payload: { appId } });
  }

  return activeSession;
}

/**
 * Terminates the recording session and uploads cookies/manifests to the backend
 */
async function stopRecording(): Promise<any> {
  if (!activeSession) {
    throw new Error('No active recording to stop');
  }

  console.log('[Dupli Background] Stopping recording session. Finalizing data...');
  
  const localData = await chrome.storage.local.get(['authCookies', 'sessionData']);
  
  // Upload cookie session auth config to Dupli target application repository
  const response = await fetch(`${DUPLI_API_URL}/crawler/sessions/finalize`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      appId: activeSession.appId,
      cookies: localData.authCookies
    })
  });

  if (!response.ok) {
    throw new Error(`Failed to finalize simulation session on backend: ${response.statusText}`);
  }

  activeSession = null;
  await chrome.storage.local.set({ recordingStatus: 'idle', sessionData: null });
  return { status: 'complete' };
}

/**
 * Directly pushes raw DOM captures from client frame to S3 via backend API
 */
async function uploadDomSnapshot(routeUrl: string, html: string, title: string): Promise<void> {
  if (!activeSession) return;

  const urlPath = new URL(routeUrl).pathname;
  console.log(`[Dupli Background] Uploading DOM snapshot for route: ${urlPath}`);

  const response = await fetch(`${DUPLI_API_URL}/crawler/pages/snapshot`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      appId: activeSession.appId,
      route: urlPath,
      title,
      domHtml: html
    })
  });

  if (!response.ok) {
    throw new Error(`Failed to upload DOM snapshot: ${response.statusText}`);
  }
}
