import { expect, type Page } from '@playwright/test';
import { text } from './fixtures';

/** Submits the open window of an invitation or a password reset, and gives the link's address. */
export const createLink = async (page: Page) => {
  await page.getByRole('button', { name: text('settings.users.createLink') }).click();
  const field = page.getByRole('textbox', { name: text('settings.users.ready') });
  await expect(page.getByRole('img', { name: text('settings.users.qr') })).toBeVisible();
  const url = await field.inputValue();
  await page.getByRole('button', { name: text('settings.users.done') }).click();
  return url;
};

/** Fills in a new password and its confirmation. */
export const choosePassword = async (page: Page, password: string) => {
  await page.getByLabel(text('auth.password'), { exact: true }).fill(password);
  await page.getByLabel(text('auth.confirmPassword')).fill(password);
};
