const { test, expect } = require('@playwright/test');
const fs = require('fs');
const { performance } = require('node:perf_hooks');

const ADMIN_EMAIL = process.env.FONT_AUDIT_ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.FONT_AUDIT_ADMIN_PASSWORD;

const TARGET_TABS = [
  { key: 'scores', label: '週成績登錄' },
  { key: 'termScores', label: '段考成績登錄' },
  { key: 'reviews', label: '週考檢閱紀錄' },
  { key: 'attendance', label: '出缺席管理' },
  { key: 'students', label: '學生管理' },
  { key: 'guardians', label: '家長帳號管理' },
  { key: 'teachers', label: '教師管理' },
  { key: 'alumni', label: '模考成績' },
  { key: 'export', label: '成績匯出' },
  { key: 'logs', label: '登入紀錄' }
];

test('desktop admin tab first-visit and return performance', async ({ page }) => {
  test.setTimeout(180000);
  expect(ADMIN_EMAIL && ADMIN_PASSWORD, 'FONT_AUDIT_ADMIN_EMAIL and FONT_AUDIT_ADMIN_PASSWORD must be configured').toBeTruthy();

  await page.setViewportSize({ width: 2560, height: 1440 });
  const restRequests = [];
  const restRequestRecords = new Map();
  const pendingRestRequests = new Set();
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.pathname.includes('/rest/v1/')) {
      const record = {
        path: url.pathname,
        method: request.method(),
        durationMs: null,
        status: null,
        error: null,
        startedAt: performance.now()
      };
      restRequests.push(record);
      restRequestRecords.set(request, record);
      pendingRestRequests.add(request);
    }
  });
  page.on('response', response => {
    const record = restRequestRecords.get(response.request());
    if (record) record.status = response.status();
  });
  page.on('requestfinished', request => {
    const record = restRequestRecords.get(request);
    if (record) record.durationMs = Number((performance.now() - record.startedAt).toFixed(2));
    pendingRestRequests.delete(request);
  });
  page.on('requestfailed', request => {
    const record = restRequestRecords.get(request);
    if (record) {
      record.durationMs = Number((performance.now() - record.startedAt).toFixed(2));
      record.error = request.failure()?.errorText || 'request failed';
    }
    pendingRestRequests.delete(request);
  });

  await page.goto('/?automation-admin-tab-performance=1');
  await expect(page.locator('#loginForm')).toBeVisible();
  await page.locator('#email').fill(ADMIN_EMAIL);
  await page.locator('#password').fill(ADMIN_PASSWORD);
  await page.getByRole('button', { name: '登入系統' }).click();
  await expect(page.locator('#loginForm')).toBeHidden({ timeout: 30000 });
  await expect(page.locator('#adminTabs')).toBeVisible({ timeout: 30000 });
  await expect(page.locator('#adminContent')).toBeVisible();

  // 等待管理員初始資料載入完成，將九組平行查詢的實際耗時與資料筆數寫入報告。
  await page.waitForFunction(() =>
    typeof adminDataLoadMetrics !== 'undefined' &&
    adminDataLoadMetrics &&
    Array.isArray(adminDataLoadMetrics.queryBreakdown)
  , null, { timeout: 30000 });
  const initialAdminLoad = await page.evaluate(() =>
    JSON.parse(JSON.stringify(adminDataLoadMetrics))
  );

  const results = [];

  async function waitForRestIdle(timeoutMs = 20000) {
    const deadline = Date.now() + timeoutMs;
    while (pendingRestRequests.size && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    expect(pendingRestRequests.size, 'REST requests should settle before recording tab timing').toBe(0);
    await page.evaluate(() => new Promise(resolve =>
      requestAnimationFrame(() => requestAnimationFrame(resolve))
    ));
  }

  async function switchAndMeasure(tab) {
    const link = page.locator(`#adminTabs [data-tab="${tab.key}"]`);
    await expect(link).toBeVisible();
    const requestStart = restRequests.length;
    const startedAt = await page.evaluate(() => performance.now());
    await link.click();
    await expect(page).toHaveURL(new RegExp(`#admin/${tab.key}const { test, expect } = require('@playwright/test');
const fs = require('fs');
const { performance } = require('node:perf_hooks');

const ADMIN_EMAIL = process.env.FONT_AUDIT_ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.FONT_AUDIT_ADMIN_PASSWORD;

const TARGET_TABS = [
  { key: 'scores', label: '週成績登錄' },
  { key: 'termScores', label: '段考成績登錄' },
  { key: 'reviews', label: '週考檢閱紀錄' },
  { key: 'attendance', label: '出缺席管理' },
  { key: 'students', label: '學生管理' },
  { key: 'guardians', label: '家長帳號管理' },
  { key: 'teachers', label: '教師管理' },
  { key: 'alumni', label: '模考成績' },
  { key: 'export', label: '成績匯出' },
  { key: 'logs', label: '登入紀錄' }
];

test('desktop admin tab first-visit and return performance', async ({ page }) => {
  test.setTimeout(180000);
  expect(ADMIN_EMAIL && ADMIN_PASSWORD, 'FONT_AUDIT_ADMIN_EMAIL and FONT_AUDIT_ADMIN_PASSWORD must be configured').toBeTruthy();

  await page.setViewportSize({ width: 2560, height: 1440 });
  const restRequests = [];
  const restRequestRecords = new Map();
  const pendingRestRequests = new Set();
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.pathname.includes('/rest/v1/')) {
      const record = {
        path: url.pathname,
        method: request.method(),
        durationMs: null,
        status: null,
        error: null,
        startedAt: performance.now()
      };
      restRequests.push(record);
      restRequestRecords.set(request, record);
      pendingRestRequests.add(request);
    }
  });
  page.on('response', response => {
    const record = restRequestRecords.get(response.request());
    if (record) record.status = response.status();
  });
  page.on('requestfinished', request => {
    const record = restRequestRecords.get(request);
    if (record) record.durationMs = Number((performance.now() - record.startedAt).toFixed(2));
    pendingRestRequests.delete(request);
  });
  page.on('requestfailed', request => {
    const record = restRequestRecords.get(request);
    if (record) {
      record.durationMs = Number((performance.now() - record.startedAt).toFixed(2));
      record.error = request.failure()?.errorText || 'request failed';
    }
    pendingRestRequests.delete(request);
  });

  await page.goto('/?automation-admin-tab-performance=1');
  await expect(page.locator('#loginForm')).toBeVisible();
  await page.locator('#email').fill(ADMIN_EMAIL);
  await page.locator('#password').fill(ADMIN_PASSWORD);
  await page.getByRole('button', { name: '登入系統' }).click();
  await expect(page.locator('#loginForm')).toBeHidden({ timeout: 30000 });
  await expect(page.locator('#adminTabs')).toBeVisible({ timeout: 30000 });
  await expect(page.locator('#adminContent')).toBeVisible();

  // 等待管理員初始資料載入完成，將九組平行查詢的實際耗時與資料筆數寫入報告。
  await page.waitForFunction(() =>
    typeof adminDataLoadMetrics !== 'undefined' &&
    adminDataLoadMetrics &&
    Array.isArray(adminDataLoadMetrics.queryBreakdown)
  , null, { timeout: 30000 });
  const initialAdminLoad = await page.evaluate(() =>
    JSON.parse(JSON.stringify(adminDataLoadMetrics))
  );

  const results = [];

));
    await expect(page.locator('#adminContent')).toBeVisible();
    await waitForRestIdle();
    const contentLength = (await page.locator('#adminContent').innerText()).trim().length;
    expect(contentLength, tab.key + ' should render visible content').toBeGreaterThan(0);
    const elapsedMs = await page.evaluate(startedAt => performance.now() - startedAt, startedAt);
    return {
      tab: tab.key,
      label: tab.label,
      elapsedMs: Number(elapsedMs.toFixed(2)),
      contentLength,
      restRequestCount: restRequests.length - requestStart,
      restRequests: restRequests.slice(requestStart).map(({ path, method, durationMs, status, error }) => ({
        path, method, durationMs, status, error
      }))
    };
  }

  for (const tab of TARGET_TABS) {
    const firstVisit = await switchAndMeasure(tab);
    await page.locator('#adminTabs [data-tab="overview"]').click();
    await expect(page).toHaveURL(/#admin\/overview$/);
    await expect(page.locator('#adminContent')).toBeVisible();
    await waitForRestIdle();
    const returnVisit = await switchAndMeasure(tab);
    results.push({ tab: tab.key, firstVisit, returnVisit });
  }

  const report = {
    auditedAt: new Date().toISOString(),
    viewport: { width: 2560, height: 1440 },
    userAgent: await page.evaluate(() => navigator.userAgent),
    initialAdminLoad,
    results
  };
  fs.mkdirSync('admin-tab-performance', { recursive: true });
  fs.writeFileSync('admin-tab-performance/desktop-admin-tab-performance.json', JSON.stringify(report, null, 2));
  console.log('DESKTOP ADMIN TAB PERFORMANCE', JSON.stringify(report, null, 2));

  for (const result of results) {
    expect(result.firstVisit.elapsedMs, result.tab + ' first visit should settle within 30 seconds').toBeLessThan(30000);
    expect(result.returnVisit.elapsedMs, result.tab + ' return visit should settle within 30 seconds').toBeLessThan(30000);
    expect(result.firstVisit.restRequests.every(request => !request.error), result.tab + ' first-visit requests should not fail').toBeTruthy();
    expect(result.returnVisit.restRequests.every(request => !request.error), result.tab + ' return-visit requests should not fail').toBeTruthy();
    if (result.tab === 'logs') {
      expect(
        result.firstVisit.restRequests.some(request => request.path.includes('/rest/v1/profiles')),
        'login logs should reuse profiles loaded during admin initialization'
      ).toBe(false);
    }
  }
});


test('three independent admin login and login-log load samples', async ({ browser }) => {
  test.setTimeout(240000);
  expect(ADMIN_EMAIL && ADMIN_PASSWORD, 'FONT_AUDIT_ADMIN_EMAIL and FONT_AUDIT_ADMIN_PASSWORD must be configured').toBeTruthy();

  const samples = [];
  for (let index = 0; index < 3; index += 1) {
    const context = await browser.newContext({ viewport: { width: 2560, height: 1440 } });
    const page = await context.newPage();
    const requestRecords = new Map();
    const restRequests = [];

    page.on('request', request => {
      const url = new URL(request.url());
      if (!url.pathname.includes('/rest/v1/')) return;
      const record = {
        path: url.pathname,
        method: request.method(),
        startedAt: performance.now(),
        durationMs: null,
        status: null,
        error: null
      };
      restRequests.push(record);
      requestRecords.set(request, record);
    });
    page.on('response', response => {
      const record = requestRecords.get(response.request());
      if (record) record.status = response.status();
    });
    page.on('requestfinished', request => {
      const record = requestRecords.get(request);
      if (record) record.durationMs = Number((performance.now() - record.startedAt).toFixed(2));
    });
    page.on('requestfailed', request => {
      const record = requestRecords.get(request);
      if (!record) return;
      record.durationMs = Number((performance.now() - record.startedAt).toFixed(2));
      record.error = request.failure()?.errorText || 'request failed';
    });

    try {
      const loginStartedAt = performance.now();
      await page.goto('/?automation-admin-tab-performance=1');
      await expect(page.locator('#loginForm')).toBeVisible();
      await page.locator('#email').fill(ADMIN_EMAIL);
      await page.locator('#password').fill(ADMIN_PASSWORD);
      await page.getByRole('button', { name: '登入系統' }).click();
      await expect(page.locator('#loginForm')).toBeHidden({ timeout: 30000 });
      await expect(page.locator('#adminTabs')).toBeVisible({ timeout: 30000 });
      await page.waitForFunction(() =>
        typeof adminDataLoadMetrics !== 'undefined' &&
        adminDataLoadMetrics &&
        Array.isArray(adminDataLoadMetrics.queryBreakdown)
      , null, { timeout: 30000 });
      const initialAdminLoad = await page.evaluate(() =>
        JSON.parse(JSON.stringify(adminDataLoadMetrics))
      );
      const loginElapsedMs = Number((performance.now() - loginStartedAt).toFixed(2));

      const requestStart = restRequests.length;
      const tabStartedAt = performance.now();
      await page.locator('#adminTabs [data-tab="logs"]').click();
      await expect(page.locator('#loginLogRows')).toBeVisible({ timeout: 30000 });
      await page.evaluate(() => new Promise(resolve =>
        requestAnimationFrame(() => requestAnimationFrame(resolve))
      ));
      const loginLogsElapsedMs = Number((performance.now() - tabStartedAt).toFixed(2));
      const loginLogRequests = restRequests.slice(requestStart).map(({ path, method, durationMs, status, error }) => ({
        path, method, durationMs, status, error
      }));

      samples.push({
        sample: index + 1,
        loginElapsedMs,
        initialAdminLoad,
        loginLogsElapsedMs,
        loginLogRequests
      });
    } finally {
      await context.close();
    }
  }

  const report = {
    auditedAt: new Date().toISOString(),
    viewport: { width: 2560, height: 1440 },
    sampleCount: samples.length,
    samples
  };
  fs.mkdirSync('admin-tab-performance', { recursive: true });
  fs.writeFileSync('admin-tab-performance/repeated-admin-login-load-samples.json', JSON.stringify(report, null, 2));
  console.log('REPEATED ADMIN LOGIN LOAD SAMPLES', JSON.stringify(report, null, 2));

  expect(samples).toHaveLength(3);
  for (const sample of samples) {
    expect(sample.loginElapsedMs, 'admin login and initial data load should settle within 15 seconds').toBeLessThan(15000);
    expect(sample.loginLogsElapsedMs, 'login logs tab should settle within 10 seconds').toBeLessThan(10000);
    expect(sample.loginLogRequests.every(request => request.status === 200), 'login log REST requests should succeed').toBeTruthy();
  }
});
