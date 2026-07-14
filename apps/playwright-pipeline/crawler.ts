import { chromium, Browser, Page, BrowserContext, ElementHandle } from 'playwright';
import * as fs from 'fs';
import * as path from 'path';
import { v4 as uuidv4 } from 'uuid';
import * as crypto from 'crypto';

export interface CrawlOptions {
  baseUrl: string;
  authCookies?: any[];
  maxDepth?: number;
  maxPages?: number;
  outputDirectory: string;
}

export interface CrawlResult {
  appId: string;
  name: string;
  baseUrl: string;
  pages: CapturedPageSnapshot[];
  assets: AssetManifest[];
}

export interface CapturedPageSnapshot {
  id: string;
  route: string;
  title: string;
  htmlContent: string;
  screenshotPath: string;
  accessibilityTree: any;
  components: ExtractedComponent[];
  links: string[];
}

export interface AssetManifest {
  originalUrl: string;
  localPath: string;
  contentType: string;
  hash: string;
}

export interface ExtractedComponent {
  id: string;
  selector: string;
  tagName: string;
  role: string;
  text: string;
  attributes: Record<string, string>;
  boundingBox: { x: number; y: number; width: number; height: number };
  computedStyles: Record<string, string>;
}

export class PlaywrightCrawlerPipeline {
  private browser!: Browser;
  private context!: BrowserContext;
  private visitedRoutes: Set<string> = new Set();
  private crawledPages: CapturedPageSnapshot[] = [];
  private assetsManifest: Map<string, AssetManifest> = new Map();
  private appId: string = uuidv4();

  constructor(private options: CrawlOptions) {
    if (!fs.existsSync(options.outputDirectory)) {
      fs.mkdirSync(options.outputDirectory, { recursive: true });
    }
  }

  /**
   * Orchestrates the entire crawling workflow
   */
  public async execute(): Promise<CrawlResult> {
    console.log(`[Dupli Crawler] Starting crawl for ${this.options.baseUrl}...`);
    
    // 1. Initialize Browser
    this.browser = await chromium.launch({ headless: true });
    this.context = await this.browser.newContext({
      viewport: { width: 1440, height: 900 },
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 DupliCrawler/1.0'
    });

    // Inject cookies if auth is required
    if (this.options.authCookies) {
      await this.context.addCookies(this.options.authCookies);
    }

    // Register global network interceptor to record asset requests
    await this.setupNetworkInterception();

    try {
      // 2. Begin Recursive Crawling starting from BaseUrl
      await this.crawlRoute('/');
    } finally {
      await this.browser.close();
    }

    return {
      appId: this.appId,
      name: new URL(this.options.baseUrl).hostname,
      baseUrl: this.options.baseUrl,
      pages: this.crawledPages,
      assets: Array.from(this.assetsManifest.values())
    };
  }

  /**
   * Recursive URL crawling and extraction
   */
  private async crawlRoute(route: string, currentDepth: number = 0): Promise<void> {
    const maxDepth = this.options.maxDepth ?? 3;
    const maxPages = this.options.maxPages ?? 50;

    if (currentDepth > maxDepth || this.visitedRoutes.has(route) || this.visitedRoutes.size >= maxPages) {
      return;
    }

    this.visitedRoutes.add(route);
    const fullUrl = new URL(route, this.options.baseUrl).toString();
    console.log(`[Dupli Crawler] Crawling route [Depth ${currentDepth}]: ${route} (${fullUrl})`);

    const page = await this.context.newPage();

    try {
      // Navigate & wait until networks are idle (capturing AJAX applications)
      await page.goto(fullUrl, { waitUntil: 'networkidle', timeout: 30000 });
      
      // Framework & SPA detection logic running in client browser context
      const frameworkDetection = await page.evaluate(() => {
        return {
          isReact: !!((window as any).React || document.querySelector('[data-reactroot]')),
          isAngular: !!((window as any).angular || document.querySelector('[ng-version]')),
          isVue: !!((window as any).__VUE__),
          isNext: !!((window as any).__NEXT_DATA__),
          hasRouting: !!(window.history && window.history.pushState)
        };
      });
      console.log(`[Dupli Crawler] Route analysis for ${route}:`, frameworkDetection);

      // Wait a moment for dynamic lazy-loaded contents
      await page.waitForTimeout(1500);

      // 3. Serialize DOM & CSS
      const htmlContent = await page.content();

      // 4. Capture screenshot
      const pageId = uuidv4();
      const screenshotFilename = `screenshot_${pageId}.png`;
      const screenshotPath = path.join(this.options.outputDirectory, screenshotFilename);
      await page.screenshot({ path: screenshotPath, fullPage: true });

      // 5. Extract Accessibility Tree
      const accessibilityTree = await (page as any).accessibility.snapshot();

      // 6. Component Extraction & Analysis
      const components = await this.extractInteractiveComponents(page);

      // 7. Discovery of new links on the page (for next crawl iteration)
      const rawLinks = await page.evaluate(() => {
        const anchors = Array.from(document.querySelectorAll('a'));
        return anchors
          .map(a => a.getAttribute('href'))
          .filter(href => href && !href.startsWith('javascript:') && !href.startsWith('#'));
      });

      const cleanRoutes: string[] = [];
      for (const link of rawLinks) {
        if (!link) continue;
        try {
          const resolvedUrl = new URL(link, fullUrl);
          // Only crawl within the same origin (domain)
          if (resolvedUrl.origin === new URL(this.options.baseUrl).origin) {
            cleanRoutes.push(resolvedUrl.pathname);
          }
        } catch {
          // Skip invalid URLs
        }
      }

      // Add page snapshot to database payloads
      this.crawledPages.push({
        id: pageId,
        route,
        title: await page.title(),
        htmlContent,
        screenshotPath: screenshotFilename,
        accessibilityTree,
        components,
        links: cleanRoutes
      });

      await page.close();

      // Recurse into discovered paths
      for (const nextRoute of cleanRoutes) {
        await this.crawlRoute(nextRoute, currentDepth + 1);
      }

    } catch (error) {
      console.error(`[Dupli Crawler] Failed to crawl route ${route}:`, error);
      await page.close();
    }
  }

  /**
   * Set up route interceptors to fetch and cache static assets
   */
  private async setupNetworkInterception(): Promise<void> {
    await this.context.route('**/*', async (route, request) => {
      const url = request.url();
      const resourceType = request.resourceType();

      // We intercept fonts, css, stylesheets, and images for caching
      const isAsset = ['stylesheet', 'font', 'image', 'media'].includes(resourceType);
      
      if (isAsset && url.startsWith(this.options.baseUrl)) {
        try {
          const response = await this.context.request.get(url);
          const buffer = await response.body();
          
          const hash = crypto.createHash('sha256').update(buffer).digest('hex');
          const ext = path.extname(new URL(url).pathname) || `.${resourceType}`;
          const localFilename = `${hash}${ext}`;
          const localPath = path.join(this.options.outputDirectory, 'assets', localFilename);

          if (!this.assetsManifest.has(hash)) {
            // Ensure subdirectory exists
            fs.mkdirSync(path.dirname(localPath), { recursive: true });
            fs.writeFileSync(localPath, buffer);

            this.assetsManifest.set(hash, {
              originalUrl: url,
              localPath: path.relative(this.options.outputDirectory, localPath),
              contentType: response.headers()['content-type'] || 'application/octet-stream',
              hash
            });
          }
        } catch (err) {
          // Fallback if resource download fails
        }
      }
      await route.continue();
    });
  }

  /**
   * Extracts interactive visual nodes to map components onto database schemas
   */
  private async extractInteractiveComponents(page: Page): Promise<ExtractedComponent[]> {
    return await page.evaluate(() => {
      const selectors = [
        'button', 'input', 'select', 'textarea', 'a.btn', 'a.button',
        '[role="button"]', '[role="checkbox"]', '[role="tab"]', 'table',
        '[data-action]', '.card', 'nav', 'form'
      ];
      
      const elements = Array.from(document.querySelectorAll(selectors.join(',')));
      
      return elements.map((el, index) => {
        const rect = el.getBoundingClientRect();
        
        // Extract basic computed styles to map colors, padding, and layout variables
        const styles = window.getComputedStyle(el);
        const computedStyles = {
          backgroundColor: styles.backgroundColor,
          color: styles.color,
          borderColor: styles.borderColor,
          borderRadius: styles.borderRadius,
          fontFamily: styles.fontFamily,
          fontSize: styles.fontSize,
          fontWeight: styles.fontWeight,
          padding: styles.padding,
          margin: styles.margin,
          display: styles.display,
          position: styles.position
        };

        // Build a unique CSS selector chain for runtime step targeting
        const getSelector = (element: Element): string => {
          if (element.id) return `#${element.id}`;
          let path = element.tagName.toLowerCase();
          let parent = element.parentElement;
          while (parent) {
            const index = Array.from(parent.children).filter(c => c.tagName === element.tagName).indexOf(element) + 1;
            path = `${parent.tagName.toLowerCase()} > ${path}:nth-of-type(${index})`;
            parent = parent.parentElement;
          }
          return path;
        };

        // Extract raw attributes
        const attributes: Record<string, string> = {};
        for (let i = 0; i < el.attributes.length; i++) {
          const attr = el.attributes[i];
          attributes[attr.name] = attr.value;
        }

        return {
          id: `comp_${index}_${Math.random().toString(36).substr(2, 9)}`,
          selector: getSelector(el),
          tagName: el.tagName.toLowerCase(),
          role: el.getAttribute('role') || el.tagName.toLowerCase(),
          text: (el.textContent || '').trim().substring(0, 100),
          attributes,
          boundingBox: {
            x: rect.x + window.scrollX,
            y: rect.y + window.scrollY,
            width: rect.width,
            height: rect.height
          },
          computedStyles
        };
      });
    });
  }
}

// Simple test executor script when ran directly
if (require.main === module) {
  const crawler = new PlaywrightCrawlerPipeline({
    baseUrl: 'https://example.com', // Replace with test target URL
    outputDirectory: path.join(__dirname, '..', '..', 'crawls_debug'),
    maxDepth: 1,
    maxPages: 2
  });

  crawler.execute().then(res => {
    console.log(`[Crawler Debug] Complete! Crawled ${res.pages.length} pages.`);
    console.log(`[Crawler Debug] Saved to files.`);
  }).catch(err => {
    console.error('[Crawler Debug] Error:', err);
  });
}
