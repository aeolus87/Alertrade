import { test, expect } from '@playwright/test'

test('dashboard shows crypto list', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('dashboard-title')).toBeVisible()
  await expect(page.getByTestId('market-search')).toBeVisible()
  await expect(page.getByTestId('pagination')).toBeVisible({ timeout: 60_000 })
})

test('view link opens detail page', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('market-list')).toBeVisible({ timeout: 60_000 })
  const viewLink = page.getByTestId('view-BTCUSDT')
  await expect(viewLink).toBeVisible({ timeout: 60_000 })
  await viewLink.click()
  await expect(page).toHaveURL(/\/market\/BTCUSDT/)
  await expect(page.getByTestId('detail-confidence')).toBeVisible()
})

test('search xag finds silver KAG', async ({ page }) => {
  await page.goto('/')
  await page.getByTestId('market-search').fill('xag')
  await expect(page.getByTestId('market-list')).toBeVisible({ timeout: 60_000 })
  await expect(page.getByText(/KAG|Silver/i).first()).toBeVisible({ timeout: 60_000 })
})

test('detail trade this opens ladder', async ({ page }) => {
  await page.goto('/market/BTCUSDT')
  await expect(page.getByTestId('detail-confidence')).toBeVisible({ timeout: 60_000 })
  await page.getByTestId('trade-this-btn').click()
  await expect(page).toHaveURL(/\/ladder/)
  await expect(page.getByTestId('ladder-simulator')).toBeVisible()
})
