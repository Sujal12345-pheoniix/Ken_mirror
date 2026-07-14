// ============================================================================
// DUPLI BROWSER EXTENSION - CONTENT SCRIPT
// Injected into target websites to observe DOM changes, capture layouts, and record events.
// ============================================================================

let captureActive = false;
let appId = '';

// Listen to control instructions from background process
chrome.runtime.onMessage.addListener((message) => {
  const { action, payload } = message;
  if (action === 'INITIALIZE_CAPTURE') {
    appId = payload.appId;
    captureActive = true;
    console.log('[Dupli Content] Capture session initialized for App:', appId);
    triggerDomSnapshot();
    setupInteractionListeners();
  }
});

/**
 * Capture and serialize full page DOM tree including stylesheets
 */
function triggerDomSnapshot() {
  if (!captureActive) return;

  console.log('[Dupli Content] Generating DOM snapshot...');
  
  // Clone document to safely strip sensitive scripts or credentials before sending
  const docClone = document.cloneNode(true) as Document;
  
  // Deactivate script tags to prevent code execution when rendering the simulation mirror
  const scripts = docClone.querySelectorAll('script');
  scripts.forEach(script => script.remove());

  // Inline computed styles for custom component trees (crucial for CSS extractors)
  const styles = Array.from(document.styleSheets);
  const styleContainer = docClone.createElement('style');
  styleContainer.setAttribute('id', 'dupli-extracted-styles');
  
  styles.forEach(sheet => {
    try {
      const rules = Array.from(sheet.cssRules);
      rules.forEach(rule => {
        styleContainer.appendChild(docClone.createTextNode(rule.cssText + '\n'));
      });
    } catch (e) {
      // Ignore cross-origin stylesheet reading exceptions
    }
  });
  docClone.head.appendChild(styleContainer);

  const htmlString = docClone.documentElement.outerHTML;
  const pageTitle = document.title;

  chrome.runtime.sendMessage({
    action: 'RECORD_DOM_SNAPSHOT',
    payload: {
      html: htmlString,
      title: pageTitle
    }
  }, (response) => {
    if (response?.success) {
      console.log(`[Dupli Content] Snapshot uploaded. Total pages: ${response.pagesCaptured}`);
    } else {
      console.error('[Dupli Content] Snapshot failed:', response?.error);
    }
  });
}

/**
 * Listens to standard events (clicks, keypresses) to record navigation journeys and component states
 */
function setupInteractionListeners() {
  // Capture click events on components
  document.addEventListener('click', (event) => {
    if (!captureActive) return;
    
    const target = event.target as HTMLElement;
    if (!target) return;

    // Detect if target is interactive (button, input, select, link)
    const isInteractive = target.matches('button, input, a, select, textarea, [role="button"]');
    if (isInteractive) {
      const selector = getSelectorForElement(target);
      console.log(`[Dupli Content] Recorded Click on selector: ${selector}`);
      
      // Send event analytics to background session
      chrome.runtime.sendMessage({
        action: 'RECORD_INTERACTION',
        payload: {
          type: 'click',
          selector,
          tagName: target.tagName.toLowerCase(),
          text: target.textContent?.trim().substring(0, 50) || ''
        }
      });
    }
  }, true);

  // Monitor SPA routing changes by hooking history updates
  let lastPath = window.location.pathname;
  const routeObserver = new MutationObserver(() => {
    if (window.location.pathname !== lastPath) {
      lastPath = window.location.pathname;
      console.log(`[Dupli Content] SPA Route change detected: ${lastPath}`);
      // Wait briefly for content rendering, then trigger extraction
      setTimeout(triggerDomSnapshot, 1000);
    }
  });
  routeObserver.observe(document.body, { subtree: true, childList: true });
}

/**
 * Builds a CSS selector path for targeted elements
 */
function getSelectorForElement(el: HTMLElement): string {
  if (el.id) return `#${el.id}`;
  let path = el.tagName.toLowerCase();
  let parent = el.parentElement;
  
  while (parent) {
    const siblings = Array.from(parent.children).filter(c => c.tagName === el.tagName);
    const index = siblings.indexOf(el) + 1;
    path = `${parent.tagName.toLowerCase()} > ${path}:nth-of-type(${index})`;
    parent = parent.parentElement;
  }
  return path;
}
