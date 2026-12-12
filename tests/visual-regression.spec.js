const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');

const outputDir = path.join('artifacts', 'visual-regression');
fs.mkdirSync(outputDir, { recursive: true });

async function collectLayout(page, label) {
  return page.evaluate(label => {
    const selectors = ['body', '.login-card', '#loginForm', '#email', '#password', '#loginForm button'];
    const elements = {};
    for (const selector of selectors) {
      const element = document.querySelector(selector);
      if (!element) {
        elements[selector] = null;
        continue;
      }
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      elements[selector] = {
        x: Number(rect.x.toFixed(2)),
        y: Number(rect.y.toFixed(2)),
        width: Number(rect.width.toFixed(2)),
        height: Number(rect.height.toFixed(2)),
        fontSize: style.fontSize,
        fontWeight: style.fontWeight,
        lineHeight: style.lineHeight,
        padding: style.padding,
        margin: style.margin,
        borderRadius: style.borderRadius,
        boxSizing: style.boxSizing,
        display: style.display,
        visibility: style.visibility
      };
    }
    return {
      label,
      viewport: { width: innerWidth, height: innerHeight },
      document: {
        clientWidth: document.documentElement.clientWidth,
        scrollWidth: document.documentElement.scrollWidth,
        scrollHeight: document.documentElement.scrollHeight,
        hasHorizontalOverflow: document.documentElement.scrollWidth > innerWidth
      },
      userAgent: navigator.userAgent,
      elements
    };
  }, label);
}

test('WebKit login layout geometry and screenshot audit (desktop and mobile)', async ({ page }) => {
  test.setTimeout(60000);
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error') pageErrors.push(message.text());
  });

  const records = [];
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await expect(page).toHaveTitle(/小象文教機構/);
  await expect(page.locator('.login-card')).toBeVisible();
  records.push(await collectLayout(page, 'desktop'));
  await page.screenshot({ path: path.join(outputDir, 'webkit-login-desktop.png'), fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => new Promise(resolve =>
    requestAnimationFrame(() => requestAnimationFrame(resolve))
  ));
  await expect(page.locator('.login-card')).toBeVisible();
  records.push(await collectLayout(page, 'mobile-390x844'));
  await page.screenshot({ path: path.join(outputDir, 'webkit-login-mobile-390x844.png'), fullPage: true });

  for (const record of records) {
    expect(record.document.hasHorizontalOverflow,
      record.label + ' must not have horizontal document overflow').toBe(false);
    for (const selector of ['.login-card', '#email', '#password', '#loginForm button']) {
      const box = record.elements[selector];
      expect(box, record.label + ' must contain ' + selector).not.toBeNull();
      expect(box.width, record.label + ' ' + selector + ' width').toBeGreaterThan(0);
      expect(box.height, record.label + ' ' + selector + ' height').toBeGreaterThan(0);
    }
  }
  expect(pageErrors, 'WebKit page must not emit JavaScript errors').toEqual([]);

  fs.writeFileSync(
    path.join(outputDir, 'webkit-login-layout.json'),
    JSON.stringify({ auditedAt: new Date().toISOString(), engine: 'WebKit', records, pageErrors }, null, 2)
  );
});
