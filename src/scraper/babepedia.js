import { chromium } from 'playwright';
import { parseBabepediaProfile } from './parse-profile.js';
import { toBabepediaUrl } from '../input/performers.js';

const CHALLENGE_PATTERN =
  /just a moment|checking your browser|verify you are human|cf-chl-|challenge-platform/i;

export class BabepediaScraper {
  #browser = null;
  #timeoutMs;
  #browserFallback;
  #baseUrl;

  constructor({ timeoutMs, browserFallback, baseUrl }) {
    this.#timeoutMs = timeoutMs;
    this.#browserFallback = browserFallback;
    this.#baseUrl = baseUrl;
  }

  async scrape(performer) {
    const url = toBabepediaUrl(performer.name, this.#baseUrl);
    let html;
    let method = 'http';
    let httpError;

    try {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(this.#timeoutMs),
        headers: {
          accept: 'text/html,application/xhtml+xml',
          'user-agent': 'PerformerMetadataScraper/1.0',
        },
      });
      html = await response.text();
      if (CHALLENGE_PATTERN.test(html)) {
        throw new Error(
          'Babepedia returned an anti-bot challenge; the scraper will not attempt to bypass it.',
        );
      }
      if (!response.ok) throw new Error(`Babepedia returned HTTP ${response.status}.`);
    } catch (error) {
      httpError = error;
      if (/anti-bot challenge/i.test(error.message) || !this.#browserFallback) throw error;
    }

    let parsed;
    if (html && !httpError) {
      try {
        parsed = parseBabepediaProfile(html, { name: performer.name, url });
      } catch (error) {
        if (/anti-bot challenge/i.test(error.message) || !this.#browserFallback) throw error;
        httpError = error;
      }
    }

    if (!parsed) {
      method = 'playwright';
      try {
        const browser = await this.#getBrowser();
        const page = await browser.newPage({ timeout: this.#timeoutMs });
        try {
          await page.route('**/*', (route) => {
            const type = route.request().resourceType();
            return ['image', 'media', 'font'].includes(type) ? route.abort() : route.continue();
          });
          const response = await page.goto(url, {
            waitUntil: 'domcontentloaded',
            timeout: this.#timeoutMs,
          });
          await page
            .waitForLoadState('networkidle', { timeout: Math.min(5_000, this.#timeoutMs) })
            .catch(() => {});
          html = await page.content();
          if (CHALLENGE_PATTERN.test(html)) {
            throw new Error(
              'Babepedia returned an anti-bot challenge; the scraper will not attempt to bypass it.',
            );
          }
          if (response && !response.ok())
            throw new Error(`Babepedia returned HTTP ${response.status()} in the browser.`);
          parsed = parseBabepediaProfile(html, { name: performer.name, url: page.url() });
        } finally {
          await page.close();
        }
      } catch (browserError) {
        if (httpError && browserError.message === 'page.goto: net::ERR_ABORTED') throw httpError;
        throw new Error(
          `${browserError.message}${httpError ? ` (HTTP attempt: ${httpError.message})` : ''}`,
          { cause: browserError },
        );
      }
    }

    return { ...parsed, url, method };
  }

  async #getBrowser() {
    if (!this.#browser) this.#browser = await chromium.launch({ headless: true });
    return this.#browser;
  }

  async close() {
    if (this.#browser) await this.#browser.close();
    this.#browser = null;
  }
}
