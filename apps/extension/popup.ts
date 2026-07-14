// ============================================================================
// DUPLI BROWSER EXTENSION - POPUP INTERACTIVE SCRIPT
// Coordinates the extension UI button click controls and calls background APIs.
// ============================================================================

document.addEventListener('DOMContentLoaded', async () => {
  const toggleBtn = document.getElementById('toggle-btn') as HTMLButtonElement;
  const appIdInput = document.getElementById('app-id-input') as HTMLInputElement;
  const statusLabel = document.getElementById('status-label') as HTMLSpanElement;

  // Poll current session status on loading the popup
  chrome.runtime.sendMessage({ action: 'GET_STATUS' }, (response) => {
    updateUiState(response?.activeSession);
  });

  toggleBtn.addEventListener('click', async () => {
    chrome.runtime.sendMessage({ action: 'GET_STATUS' }, async (response) => {
      const activeSession = response?.activeSession;

      if (activeSession && activeSession.recording) {
        // Stop current capture session
        toggleBtn.disabled = true;
        toggleBtn.innerText = 'Stopping...';
        
        chrome.runtime.sendMessage({ action: 'STOP_RECORDING' }, (stopResponse) => {
          toggleBtn.disabled = false;
          if (stopResponse?.success) {
            updateUiState(null);
          } else {
            alert(`Error stopping capture: ${stopResponse?.error}`);
          }
        });
      } else {
        // Start a new capture session
        const appId = appIdInput.value.trim();
        if (!appId) {
          alert('Please enter a target Application ID to begin capture.');
          return;
        }

        // Get currently active tab URL to anchor recording
        const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!activeTab || !activeTab.url) {
          alert('Cannot read target page URL. Make sure tab is loaded.');
          return;
        }

        toggleBtn.disabled = true;
        toggleBtn.innerText = 'Starting...';

        chrome.runtime.sendMessage({
          action: 'START_RECORDING',
          payload: { appId, url: activeTab.url }
        }, (startResponse) => {
          toggleBtn.disabled = false;
          if (startResponse?.success) {
            updateUiState(startResponse.session);
          } else {
            alert(`Error starting capture: ${startResponse?.error}`);
          }
        });
      }
    });
  });

  function updateUiState(session: any) {
    if (session && session.recording) {
      statusLabel.innerText = 'Capturing';
      statusLabel.classList.add('active');
      appIdInput.value = session.appId;
      appIdInput.disabled = true;
      toggleBtn.innerText = 'Stop & Save Capture';
      toggleBtn.classList.add('stop-btn');
    } else {
      statusLabel.innerText = 'Idle';
      statusLabel.classList.remove('active');
      appIdInput.disabled = false;
      toggleBtn.innerText = 'Start Capture';
      toggleBtn.classList.remove('stop-btn');
    }
  }
});
