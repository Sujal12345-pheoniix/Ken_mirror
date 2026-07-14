// ============================================================================
// DUPLI CLIENT-SIDE SIMULATION RUNTIME
// Intercepts XMLHttpRequests & Fetch, simulates CRUD using local JSON state,
// and orchestrates workflow guidance overlays.
// ============================================================================

export interface InterceptRule {
  urlPattern: RegExp;
  method: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH';
  statePath: string; // Path inside the JSON state representing this resource
}

export interface SimulationConfig {
  envId: string;
  initialState: Record<string, any>;
  interceptRules: InterceptRule[];
  latencyRangeMs: [number, number]; // [min, max] simulated delay
}

export class DupliSimulationRuntime {
  private state: Record<string, any>;
  private originalFetch: typeof window.fetch;
  private originalXHR: typeof window.XMLHttpRequest;

  constructor(private config: SimulationConfig) {
    this.state = JSON.parse(JSON.stringify(config.initialState));
    this.originalFetch = window.fetch;
    this.originalXHR = window.XMLHttpRequest;
  }

  /**
   * Initializes interception hooks in the browser context
   */
  public bootstrap(): void {
    console.log('[Dupli Runtime] Initializing simulation runtime interceptors...');
    this.hookFetch();
    this.hookXHR();
    this.setupGuidanceOverlay();
  }

  /**
   * Shims window.fetch to bypass remote server lookups
   */
  private hookFetch(): void {
    const self = this;
    window.fetch = async function (
      input: RequestInfo | URL,
      init?: RequestInit
    ): Promise<Response> {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : (input as Request).url;
      const method = (init?.method || 'GET').toUpperCase() as any;

      const rule = self.findMatchingRule(url, method);
      if (rule) {
        console.log(`[Dupli Interceptor] Intercepted fetch: [${method}] ${url}`);
        await self.simulateLatency();
        
        const responseBody = self.handleStateAccess(rule, method, init?.body);
        return new Response(JSON.stringify(responseBody), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        });
      }

      // Fallback for elements outside simulated endpoints (e.g. static assets)
      return self.originalFetch.apply(window, [input, init]);
    };
  }

  /**
   * Shims window.XMLHttpRequest to redirect AJAX lookups to mock states
   */
  private hookXHR(): void {
    const self = this;
    const OriginalXHR = this.originalXHR;

    // TypeScript mapping override
    (window as any).XMLHttpRequest = function () {
      const xhr = new OriginalXHR();
      let intercepted = false;
      let matchedRule: InterceptRule | null = null;
      let xhrMethod = 'GET';
      let xhrUrl = '';

      const openOverride = xhr.open;
      xhr.open = function (method: string, url: string | URL, ...args: any[]) {
        xhrMethod = method.toUpperCase();
        xhrUrl = url.toString();
        matchedRule = self.findMatchingRule(xhrUrl, xhrMethod as any);
        if (matchedRule) {
          intercepted = true;
        }
        return openOverride.apply(xhr, [method, url, ...args] as any);
      };

      const sendOverride = xhr.send;
      xhr.send = async function (body?: any) {
        if (intercepted && matchedRule) {
          console.log(`[Dupli Interceptor] Intercepted XHR: [${xhrMethod}] ${xhrUrl}`);
          await self.simulateLatency();

          const responseData = self.handleStateAccess(matchedRule, xhrMethod as any, body);

          // Define mock properties on XHR object
          Object.defineProperty(xhr, 'status', { writable: true, value: 200 });
          Object.defineProperty(xhr, 'readyState', { writable: true, value: 4 });
          Object.defineProperty(xhr, 'responseText', { writable: true, value: JSON.stringify(responseData) });
          Object.defineProperty(xhr, 'response', { writable: true, value: responseData });

          if (xhr.onreadystatechange) {
            xhr.onreadystatechange(new Event('readystatechange'));
          }
          xhr.dispatchEvent(new Event('load'));
        } else {
          return sendOverride.apply(xhr, [body]);
        }
      };

      return xhr;
    };
  }

  /**
   * Resolves rule match from URL patterns
   */
  private findMatchingRule(url: string, method: 'GET' | 'POST' | 'PUT' | 'DELETE'): InterceptRule | null {
    const cleanUrl = new URL(url, window.location.origin).pathname;
    for (const rule of this.config.interceptRules) {
      if (rule.method === method && rule.urlPattern.test(cleanUrl)) {
        return rule;
      }
    }
    return null;
  }

  /**
   * Resolves latency bounds to make simulation look natural
   */
  private async simulateLatency(): Promise<void> {
    const [min, max] = this.config.latencyRangeMs;
    const delay = Math.floor(Math.random() * (max - min + 1) + min);
    await new Promise(resolve => setTimeout(resolve, delay));
  }

  /**
   * Local State Read/Write CRUD resolver
   */
  private handleStateAccess(rule: InterceptRule, method: string, payloadBody: any): any {
    const pathParts = rule.statePath.split('.');
    
    // Read state from path
    let current: any = this.state;
    for (const part of pathParts) {
      if (current && current[part] !== undefined) {
        current = current[part];
      } else {
        current = null;
        break;
      }
    }

    if (method === 'GET') {
      return current;
    }

    // Handle mutations locally
    let parsedBody = {};
    if (payloadBody) {
      try {
        parsedBody = typeof payloadBody === 'string' ? JSON.parse(payloadBody) : payloadBody;
      } catch {
        parsedBody = {};
      }
    }

    if (method === 'POST') {
      if (Array.isArray(current)) {
        const newItem = { id: Math.random().toString(36).substr(2, 9), ...parsedBody };
        current.push(newItem);
        this.syncStateToMemory(rule.statePath, current);
        return newItem;
      }
    }

    if (method === 'PUT' || method === 'PATCH') {
      // Basic merge/update of the mock store record
      const updated = { ...current, ...parsedBody };
      this.syncStateToMemory(rule.statePath, updated);
      return updated;
    }

    if (method === 'DELETE') {
      this.syncStateToMemory(rule.statePath, null);
      return { success: true };
    }

    return current;
  }

  private syncStateToMemory(path: string, val: any): void {
    const keys = path.split('.');
    let current = this.state;
    for (let i = 0; i < keys.length - 1; i++) {
      const key = keys[i];
      if (!(key in current)) current[key] = {};
      current = current[key];
    }
    current[keys[keys.length - 1]] = val;
  }

  /**
   * Guidance layout overlay manager.
   * Pulls workflow step instructions and positions floating instruction badges near target elements.
   */
  private setupGuidanceOverlay(): void {
    const styles = `
      .dupli-tooltip {
        position: absolute;
        background: #1e1b4b;
        color: #f3f4f6;
        border: 1px solid #6366f1;
        box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.3);
        padding: 14px 18px;
        border-radius: 8px;
        font-family: sans-serif;
        font-size: 13px;
        z-index: 100000;
        pointer-events: auto;
        max-width: 280px;
        line-height: 1.5;
        transition: transform 0.2s, opacity 0.2s;
      }
      .dupli-tooltip-arrow {
        position: absolute;
        width: 10px;
        height: 10px;
        background: #1e1b4b;
        border: 1px solid #6366f1;
        transform: rotate(45deg);
      }
    `;
    const styleEl = document.createElement('style');
    styleEl.innerHTML = styles;
    document.head.appendChild(styleEl);
  }

  public renderStepGuidance(selector: string, instructions: string, position: 'top' | 'bottom' | 'left' | 'right' = 'bottom'): void {
    // Remove any active tooltip
    const oldTooltip = document.querySelector('.dupli-tooltip');
    if (oldTooltip) oldTooltip.remove();

    const targetEl = document.querySelector(selector) as HTMLElement;
    if (!targetEl) return;

    // Scroll element into view if not visible
    targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });

    const tooltip = document.createElement('div');
    tooltip.className = 'dupli-tooltip';
    tooltip.innerHTML = `
      <div style="font-weight: bold; margin-bottom: 4px; color: #a5b4fc;">DUPLI GUIDE</div>
      <div>${instructions}</div>
      <div class="dupli-tooltip-arrow"></div>
    `;

    document.body.appendChild(tooltip);

    const targetRect = targetEl.getBoundingClientRect();
    const scrollX = window.scrollX;
    const scrollY = window.scrollY;

    let top = 0;
    let left = 0;

    const arrow = tooltip.querySelector('.dupli-tooltip-arrow') as HTMLElement;
    let arrowTop = '';
    let arrowLeft = '';

    const offset = 12;

    switch (position) {
      case 'bottom':
        top = targetRect.bottom + scrollY + offset;
        left = targetRect.left + scrollX + (targetRect.width / 2) - (tooltip.offsetWidth / 2);
        arrowTop = '-5px';
        arrowLeft = 'calc(50% - 5px)';
        arrow.style.borderRight = 'none';
        arrow.style.borderBottom = 'none';
        break;
      case 'top':
        top = targetRect.top + scrollY - tooltip.offsetHeight - offset;
        left = targetRect.left + scrollX + (targetRect.width / 2) - (tooltip.offsetWidth / 2);
        arrowTop = `calc(100% - 5px)`;
        arrowLeft = 'calc(50% - 5px)';
        arrow.style.borderLeft = 'none';
        arrow.style.borderTop = 'none';
        break;
      case 'left':
        top = targetRect.top + scrollY + (targetRect.height / 2) - (tooltip.offsetHeight / 2);
        left = targetRect.left + scrollX - tooltip.offsetWidth - offset;
        arrowTop = 'calc(50% - 5px)';
        arrowLeft = `calc(100% - 5px)`;
        arrow.style.borderLeft = 'none';
        arrow.style.borderBottom = 'none';
        break;
      case 'right':
        top = targetRect.top + scrollY + (targetRect.height / 2) - (tooltip.offsetHeight / 2);
        left = targetRect.right + scrollX + offset;
        arrowTop = 'calc(50% - 5px)';
        arrowLeft = '-5px';
        arrow.style.borderRight = 'none';
        arrow.style.borderTop = 'none';
        break;
    }

    tooltip.style.top = `${top}px`;
    tooltip.style.left = `${left}px`;
    arrow.style.top = arrowTop;
    arrow.style.left = arrowLeft;
  }
}
