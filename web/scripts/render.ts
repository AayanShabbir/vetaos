import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium, type Browser } from 'playwright-core';

export const DEFAULT_CLOCK = '2026-12-01T15:00:00.000Z';

export interface ViewportSpec {
  width: number;
  height: number;
}

interface FailedRequest {
  url: string;
  method: string;
  status?: number;
  errorText?: string;
}

export function parseArgs(argv: string[]) {
  const args = new Map<string, string | boolean>();
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token || !token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = argv[i + 1];
    if (key === 'headed' || key === 'fail-on-errors') {
      args.set(key, true);
    } else if (next !== undefined && !next.startsWith('--')) {
      args.set(key, next);
      i++;
    } else {
      throw new Error(`Missing value for --${key}`);
    }
  }

  const url = args.get('url');
  const out = args.get('out');
  if (typeof url !== 'string' || !url) {
    throw new Error('Missing required --url <url>');
  }
  if (typeof out !== 'string' || !out) {
    throw new Error('Missing required --out <dir>');
  }

  const viewportRaw =
    typeof args.get('viewport') === 'string' ? (args.get('viewport') as string) : '1440x900';
  const viewports: ViewportSpec[] = viewportRaw.split(',').map((part) => {
    const [wStr, hStr] = part.trim().split('x');
    const width = Number(wStr);
    const height = Number(hStr);
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
      throw new Error(`Invalid viewport "${part}"`);
    }
    return { width, height };
  });

  const waitMsRaw = args.get('wait-ms');
  const waitMs = typeof waitMsRaw === 'string' ? Number(waitMsRaw) : 500;
  if (!Number.isFinite(waitMs) || waitMs < 0) {
    throw new Error(`Invalid --wait-ms "${String(waitMsRaw)}"`);
  }

  let routeName = typeof args.get('route-name') === 'string' ? (args.get('route-name') as string) : '';
  if (!routeName) {
    try {
      const parsed = new URL(url);
      const slug = parsed.pathname.replace(/^\/+|\/+$/g, '').replace(/[^a-zA-Z0-9_-]+/g, '-');
      routeName = slug || 'route';
    } catch {
      routeName = 'route';
    }
  }

  const clockRaw = args.get('clock');
  let clock: string | null = DEFAULT_CLOCK;
  if (typeof clockRaw === 'string') {
    if (clockRaw.toLowerCase() === 'off') {
      clock = null;
    } else {
      const parsedMs = Date.parse(clockRaw);
      if (!Number.isFinite(parsedMs)) {
        throw new Error(`Invalid --clock "${clockRaw}"`);
      }
      clock = new Date(parsedMs).toISOString();
    }
  }

  return {
    url,
    outDir: path.resolve(out),
    viewports,
    waitMs,
    routeName,
    clock,
    headed: Boolean(args.get('headed')),
    failOnErrors: Boolean(args.get('fail-on-errors')),
  };
}

export { parseArgs as parseRenderArgs };

export function buildClockInitScript(fixedIso: string): string {
  const fixedMs = Date.parse(fixedIso);
  if (!Number.isFinite(fixedMs)) {
    throw new Error(`Invalid clock timestamp "${fixedIso}"`);
  }
  return `(() => {
    const FIXED_MS = ${fixedMs};
    const OrigDate = Date;
    function MockDate(...args) {
      if (!(this instanceof MockDate)) {
        return new OrigDate(FIXED_MS).toString();
      }
      if (args.length === 0) {
        return new OrigDate(FIXED_MS);
      }
      return new OrigDate(...args);
    }
    MockDate.prototype = OrigDate.prototype;
    MockDate.now = () => FIXED_MS;
    MockDate.parse = OrigDate.parse;
    MockDate.UTC = OrigDate.UTC;
    Object.setPrototypeOf(MockDate, OrigDate);
    globalThis.Date = MockDate;
  })();`;
}

export function resolveExecutablePath(): string | undefined {
  const envPath = process.env.CHROMIUM_PATH;
  if (envPath && fs.existsSync(envPath)) {
    return envPath;
  }
  const macChrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  if (fs.existsSync(macChrome)) {
    return macChrome;
  }
  return undefined;
}

export function buildLaunchArgs(headed: boolean): string[] {
  const args = ['--ignore-gpu-blocklist'];
  if (process.platform === 'linux') {
    args.push('--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader');
  } else if (process.platform === 'darwin' && headed) {
    args.push('--enable-gpu-rasterization', '--use-angle=metal');
  }
  return args;
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));
  fs.mkdirSync(opts.outDir, { recursive: true });

  const executablePath = resolveExecutablePath();
  let browser: Browser | null = null;
  let totalErrorCount = 0;

  try {
    browser = await chromium.launch({
      headless: !opts.headed,
      ...(executablePath ? { executablePath } : {}),
      args: buildLaunchArgs(opts.headed),
    });

    for (const vp of opts.viewports) {
      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        deviceScaleFactor: 2,
      });
      if (opts.clock) {
        await context.addInitScript(buildClockInitScript(opts.clock));
      }
      const page = await context.newPage();

      const consoleErrors: string[] = [];
      const pageErrors: string[] = [];
      const failedRequests: FailedRequest[] = [];

      page.on('console', (msg) => {
        if (msg.type() === 'error') {
          consoleErrors.push(msg.text());
        }
      });
      page.on('pageerror', (err) => {
        pageErrors.push(String(err));
      });
      page.on('requestfailed', (req) => {
        failedRequests.push({
          url: req.url(),
          method: req.method(),
          errorText: req.failure()?.errorText ?? 'requestfailed',
        });
      });
      page.on('response', (res) => {
        if (res.status() >= 400) {
          failedRequests.push({
            url: res.url(),
            method: res.request().method(),
            status: res.status(),
          });
        }
      });

      await page
        .goto(opts.url, { waitUntil: 'networkidle', timeout: 30000 })
        .catch(() => page.goto(opts.url, { waitUntil: 'load', timeout: 30000 }));
      // The cold start covers the app and takes the first clicks and keys.
      await page.waitForSelector('[data-testid="cold-start"]', { state: 'detached' });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(opts.waitMs);

      const baseName = `${opts.routeName}-${vp.width}x${vp.height}`;
      const screenshotPath = path.join(opts.outDir, `${baseName}.png`);
      const metaPath = path.join(opts.outDir, `${baseName}.meta.json`);

      await page.screenshot({
        path: screenshotPath,
        fullPage: false,
        animations: 'disabled',
      });

      const errors: string[] = [
        ...consoleErrors,
        ...pageErrors,
        ...failedRequests.map((req) =>
          req.status !== undefined
            ? `${req.method} ${req.url} (${req.status})`
            : `${req.method} ${req.url} (${req.errorText ?? 'requestfailed'})`,
        ),
      ];

      const meta = {
        url: opts.url,
        routeName: opts.routeName,
        viewport: { width: vp.width, height: vp.height },
        deviceScaleFactor: 2,
        physicalDimensions: { width: vp.width * 2, height: vp.height * 2 },
        clock: opts.clock,
        timestamp: opts.clock ?? new Date().toISOString(),
        screenshotPath,
        errors,
        consoleErrors,
        pageErrors,
        failedRequests,
      };
      fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2));

      totalErrorCount += consoleErrors.length + pageErrors.length + failedRequests.length;
      console.log(
        JSON.stringify({
          viewport: `${vp.width}x${vp.height}`,
          screenshotPath,
          metaPath,
          errors: consoleErrors.length + pageErrors.length + failedRequests.length,
        }),
      );

      await context.close();
    }
  } finally {
    if (browser) {
      await browser.close();
    }
  }

  if (opts.failOnErrors && totalErrorCount > 0) {
    process.exitCode = 1;
  }
}

const isDirectRun =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectRun) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
