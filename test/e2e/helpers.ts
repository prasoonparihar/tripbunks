/** Shared by the browser tests. */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { CODES } from './codes';

export const GROUP = `/t/${CODES.GROUP_CODE}`;
export const OWNER = `/o/${CODES.ORGANISER_CODE}`;

/** A separate phone, with its own cookies. */
export async function phone(browser: Browser, path = GROUP): Promise<Page> {
  const { baseURL, ...device } = test.info().project.use;
  const page = await (await browser.newContext({ ...device, baseURL: baseURL! })).newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror', (error) => {
    throw error;
  });
  await page.goto(path);
  return page;
}

export async function signIn(page: Page, name: string, pin = '4821'): Promise<void> {
  await page.getByRole('button', { name, exact: true }).click();
  await page.getByLabel(/4-digit PIN/).fill(pin);
  const go = page.getByRole('button', { name: "Let's go" });
  if (await go.isVisible()) await go.click();
}

export async function noFaults(page: Page, where: string): Promise<void> {
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(wide, `${where} is too wide`).toBeLessThanOrEqual(0);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map((v) => `${where}: ${v.id} on ${v.nodes.slice(0, 3).map((n) => n.target).join(' and ')}`)).toEqual([]);
}
