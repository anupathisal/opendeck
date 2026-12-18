import { expect, test } from '@playwright/test'

test('layout fits the screen with decks, mixer and library reachable', async ({ page }, info) => {
  await page.goto('/')
  await page.getByTestId('start-audio').click()
  const vw = page.viewportSize()!.width
  // Nothing may overflow horizontally.
  const scrollW = await page.evaluate(() => document.documentElement.scrollWidth)
  expect(scrollW).toBeLessThanOrEqual(vw)

  if (vw >= 1024) {
    await expect(page.getByTestId('layout-desktop')).toBeVisible()
    const a = (await page.getByTestId('deck-A').boundingBox())!
    const m = (await page.getByTestId('mixer').boundingBox())!
    const b = (await page.getByTestId('deck-B').boundingBox())!
    const lib = (await page.getByTestId('library').boundingBox())!
    expect(a.x + a.width).toBeLessThanOrEqual(m.x)
    expect(m.x + m.width).toBeLessThanOrEqual(b.x)
    expect(lib.y).toBeGreaterThanOrEqual(Math.max(a.y + a.height, m.y + m.height) - 1)
  } else {
    await expect(page.getByTestId('layout-mobile')).toBeVisible()
    // One panel at a time, switched by tabs.
    await expect(page.getByTestId('deck-A')).toBeVisible()
    await expect(page.getByTestId('mixer')).toBeHidden()
    const play = (await page.getByTestId('deck-A-play').boundingBox())!
    expect(play.height).toBeGreaterThanOrEqual(56) // large touch target
    await page.getByTestId('tab-mixer').click()
    await expect(page.getByTestId('mixer')).toBeVisible()
    await expect(page.getByTestId('crossfader')).toBeVisible()
    await page.getByTestId('tab-B').click()
    await expect(page.getByTestId('deck-B')).toBeVisible()
    await page.getByTestId('tab-library').click()
    await expect(page.getByTestId('library')).toBeVisible()
  }
  await page.screenshot({ path: `test-results/layout-${info.project.name}.png`, fullPage: false })
})
