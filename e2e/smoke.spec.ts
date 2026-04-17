import { test, expect } from '@playwright/test';

test('smoke: home page responds', async ({ page }) => {
  const response = await page.goto('/');
  expect(response?.status(), 'home page should return 2xx').toBeLessThan(400);
});
