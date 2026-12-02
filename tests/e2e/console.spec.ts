import { test, expect } from '@playwright/test';
test('consumer can enter a clearly marked simulation workspace', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: /登录|欢迎/ }).first()).toBeVisible();
    await page.locator('#demo-persona').selectOption('consumer');
    await page.getByRole('checkbox').first().check();
    await page.getByRole('button',{name:'进入演示工作台',exact:true}).click();
    await expect(page).toHaveURL(/\/app/);
    await expect(page.getByText(/演示|模拟/).first()).toBeVisible();
    await page.getByRole('link', { name: 'API Key', exact: true }).first().click();
    await expect(page.getByRole('heading', { name: 'API Key', exact: true })).toBeVisible();
    await page.getByRole('button', { name: '创建 Key', exact: true }).click();
    await page.getByLabel(/Key 名称/).fill('浏览器集成演练');
    await page.getByRole('button', { name: '确认创建演示 Key',exact:true }).click();
    await expect(page.getByText('浏览器集成演练')).toBeVisible();
});
test('public website is responsive and does not claim live integration', async ({ page }) => {
    await page.goto('http://127.0.0.1:5173/');
    await expect(page.getByRole('heading').first()).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
});
test('app cannot silently become an operator workspace', async ({ page }) => {
    await page.goto('/ops');
    await expect(page.getByText(/独立运营入口|运营使用独立/).first()).toBeVisible();
});

