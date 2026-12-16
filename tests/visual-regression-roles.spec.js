const { test, expect } = require('@playwright/test');
const { logoutAuditSession } = require('./helpers/audit-session-cleanup.cjs');

test.afterEach(async ({ page }) => {
  await logoutAuditSession(page);
});
const fs = require('node:fs');
const path = require('node:path');
const { comparePngBuffers } = require('./helpers/visual-pixel-diff.cjs');

const ACCOUNTS = {
  admin: [process.env.FONT_AUDIT_ADMIN_EMAIL, process.env.FONT_AUDIT_ADMIN_PASSWORD],
  parent: [process.env.FONT_AUDIT_PARENT_TEST_EMAIL, process.env.FONT_AUDIT_PARENT_TEST_PASSWORD],
  teacher: [process.env.FONT_AUDIT_TEACHER_EMAIL, process.env.FONT_AUDIT_TEACHER_PASSWORD]
};

const VIEWPORTS = [
  { label: 'desktop-1440x900', width: 1440, height: 900 },
  { label: 'mobile-390x844', width: 390, height: 844 }
];

const ADMIN_TABS = [
  ['overview', '週成績總覽'],
  ['reviews', '週考檢閱紀錄'],
  ['scores', '週成績登錄'],
  ['termScores', '段考成績登錄'],
  ['students', '學生管理'],
  ['attendance', '出缺席管理'],
  ['guardians', '家長帳號管理'],
  ['teachers', '教師管理'],
  ['alumni', '模考成績'],
  ['export', '成績匯出'],
  ['logs', '登入紀錄']
];

const outputDir = path.join('artifacts', 'visual-regression', 'roles');
fs.mkdirSync(outputDir, { recursive: true });

async function login(page, role) {
  const [email, password] = ACCOUNTS[role] || [];
  expect(email && password, role + ' audit credentials must be configured').toBeTruthy();

  await page.goto('/?automation-visual-audit=1');
  await expect(page.locator('#loginForm')).toBeVisible();
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(password);
  await page.getByRole('button', { name: '登入系統' }).click();
  await expect(page.locator('#loginForm')).toBeHidden({ timeout: 30000 });
  await page.locator('.topbar, .dashboard').first().waitFor({ state: 'visible', timeout: 30000 });
}

async function settleLayout(page) {
  await page.evaluate(() => new Promise(resolve =>
    requestAnimationFrame(() => requestAnimationFrame(resolve))
  ));
}

async function redactVisualAuditPersonalData(page, role) {
  await page.evaluate(({ role }) => {
    const isInteractive = node => Boolean(node.parentElement?.closest(
      'button, a, label, input, select, textarea, [role="button"], [aria-label]'
    ));
    const redactTextNodes = root => {
      if (!root) return;
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const nodes = [];
      while (walker.nextNode()) {
        const node = walker.currentNode;
        if (node.nodeValue.trim() && !isInteractive(node)) nodes.push(node);
      }
      for (const node of nodes) {
        const span = document.createElement('span');
        span.className = 'visual-audit-redacted-text';
        node.parentNode.replaceChild(span, node);
        span.appendChild(node);
      }
    };

    // Table body cells contain real student names, grades, attendance details,
    // account identifiers and login timestamps. Preserve cell geometry and actions.
    document.querySelectorAll('table tbody td').forEach(redactTextNodes);

    // Parent cards can contain student names, attendance totals and grades outside tables.
    if (role === 'parent') {
      document.querySelectorAll('.student-card').forEach(redactTextNodes);
    }

    // Do not expose account or student values entered into form controls.
    document.querySelectorAll('input:not([type="button"]):not([type="submit"]), select, textarea')
      .forEach(control => {
        if (control.value) {
          control.setAttribute('data-visual-audit-redacted', 'true');
          control.style.setProperty('color', 'transparent', 'important');
          control.style.setProperty('-webkit-text-fill-color', 'transparent', 'important');
          control.style.setProperty('text-shadow', 'none', 'important');
        }
      });

    if (!document.getElementById('visual-audit-redaction-style')) {
      const style = document.createElement('style');
      style.id = 'visual-audit-redaction-style';
      style.textContent = '.visual-audit-redacted-text{color:transparent!important;text-shadow:none!important;-webkit-text-fill-color:transparent!important}';
      document.head.appendChild(style);
    }
  }, { role });
}

async function collectGeometry(page, role, pageLabel, viewport) {
  return page.evaluate(({ role, pageLabel, viewport }) => {
    const visible = element => {
      const style = getComputedStyle(element);
      return element.getClientRects().length > 0 &&
        style.display !== 'none' && style.visibility !== 'hidden' &&
        Number(style.opacity) !== 0;
    };
    const inspect = element => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return {
        tag: element.tagName.toLowerCase(),
        id: element.id || '',
        className: typeof element.className === 'string' ? element.className : '',
        x: Number(rect.x.toFixed(2)),
        y: Number(rect.y.toFixed(2)),
        width: Number(rect.width.toFixed(2)),
        height: Number(rect.height.toFixed(2)),
        fontSize: style.fontSize,
        fontWeight: style.fontWeight,
        lineHeight: style.lineHeight,
        padding: style.padding,
        margin: style.margin,
        display: style.display,
        visibility: style.visibility,
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth
      };
    };
    const content = document.querySelector('#adminContent') ||
      document.querySelector('.dashboard') || document.querySelector('main');
    const keyElements = [
      '#adminTabs', '#adminContent', '.topbar', '.dashboard',
      '.overview-table', '.student-record-table', '.bulk-score-entry-table',
      '.term-bulk-table', '.alumni-score-table', 'table'
    ];
    const elements = {};
    for (const selector of keyElements) {
      const element = document.querySelector(selector);
      elements[selector] = element && visible(element) ? inspect(element) : null;
    }
    const controls = [...document.querySelectorAll('input, select, textarea, button')]
      .filter(visible)
      .slice(0, 250)
      .map(inspect);
    return {
      role,
      page: pageLabel,
      viewport,
      userAgent: navigator.userAgent,
      document: {
        clientWidth: document.documentElement.clientWidth,
        scrollWidth: document.documentElement.scrollWidth,
        scrollHeight: document.documentElement.scrollHeight,
        hasHorizontalOverflow: document.documentElement.scrollWidth > innerWidth
      },
      mainContent: content ? inspect(content) : null,
      elements,
      visibleControls: controls
    };
  }, { role, pageLabel, viewport });
}

test('WebKit screenshots and DOM geometry across admin tabs and user roles', async ({ page }) => {
  test.setTimeout(240000);
  expect(['admin', 'teacher'].every(role => ACCOUNTS[role].every(Boolean)),
    'Admin and teacher audit credentials must be configured').toBeTruthy();
  expect(Boolean(ACCOUNTS.parent[0]) === Boolean(ACCOUNTS.parent[1]),
    'Optional isolated parent audit credentials must be configured as a complete pair').toBeTruthy();

  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  const records = [];
  const pixelDiffRecords = [];
  const candidateDir = path.join('artifacts', 'visual-regression', 'pixel-baseline-candidates');
  fs.mkdirSync(candidateDir, { recursive: true });

  await login(page, 'admin');
  await expect(page.locator('#adminTabs')).toBeVisible();

  for (const viewport of VIEWPORTS) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await settleLayout(page);

    for (const [tab, label] of ADMIN_TABS) {
      const tabLink = page.locator('#adminTabs [data-tab="' + tab + '"]');
      await expect(tabLink, 'Admin tab should be available: ' + tab).toBeVisible();
      await tabLink.click();
      await expect(page.locator('#adminContent')).toBeVisible();
      await settleLayout(page);
      await page.waitForTimeout(350);

      const record = await collectGeometry(page, 'admin', tab, viewport);
      records.push(record);
      await page.screenshot({
        path: path.join(outputDir, 'admin-' + tab + '-' + viewport.label + '.png'),
        fullPage: true
      });

      // Viewport-only candidates keep future pixel baselines compact and consistent.
      const baselineName = tab + '-' + viewport.label + '.png';
      const baselinePath = path.join(__dirname, 'visual-baselines', 'admin', baselineName);
      const candidatePath = path.join(candidateDir, baselineName);
      const candidateBuffer = await page.screenshot({
        path: candidatePath,
        fullPage: false,
        animations: 'disabled',
        caret: 'hide'
      });
      if (fs.existsSync(baselinePath)) {
        const metrics = await comparePngBuffers(
          page,
          fs.readFileSync(baselinePath),
          candidateBuffer,
          {
            overlayPath: path.join(candidateDir, 'overlays', baselineName),
            diffPath: path.join(candidateDir, 'diffs', baselineName),
            channelThreshold: 24
          }
        );
        pixelDiffRecords.push({
          role: 'admin',
          page: tab,
          viewport: viewport.label,
          baseline: baselineName,
          status: 'compared',
          ...metrics
        });
      } else {
        pixelDiffRecords.push({
          role: 'admin',
          page: tab,
          viewport: viewport.label,
          baseline: baselineName,
          candidate: candidatePath,
          status: 'baseline_pending_review'
        });
      }
    }
  }

  const auditedRoles = ACCOUNTS.parent.every(Boolean) ? ['parent', 'teacher'] : ['teacher'];
  for (const role of auditedRoles) {
    await page.getByRole('button', { name: '登出' }).click();
    await login(page, role);

    for (const viewport of VIEWPORTS) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      if (role === 'parent') {
        // 家長首頁會先非同步讀取綁定學生、成績與出缺席資料；必須等到真正的內容區完成渲染。
        await expect(page.locator('.student-card, .system-message').first()).toBeVisible({ timeout: 60000 });
        await expect(page.locator('.parent-bottom-nav')).toBeVisible({ timeout: 60000 });
      } else {
        // 教師首頁會先顯示載入提示，再依授課權限載入名冊與成績；不可在 loading 狀態截圖。
        await expect(page.locator('.teacher-dashboard:visible, .system-message:visible').first()).toBeVisible({ timeout: 60000 });
        await expect(page.getByText('正在載入教師授課資料', { exact: false })).toHaveCount(0, { timeout: 60000 });
        await expect(page.locator('.parent-bottom-nav')).toBeVisible({ timeout: 60000 });
      }
      await settleLayout(page);
      if (role === 'parent') {
        await redactVisualAuditPersonalData(page, role);
      }
      const pageLabel = role + '-home';
      records.push(await collectGeometry(page, role, pageLabel, viewport));
      await page.screenshot({
        path: path.join(outputDir, role + '-home-' + viewport.label + '.png'),
        fullPage: true
      });
    }
  }

  if (!ACCOUNTS.parent.every(Boolean)) {
    console.log('PARENT VISUAL AUDIT SKIPPED: isolated FONT_AUDIT_PARENT_TEST credentials are not configured.');
  }
  expect(pageErrors, 'WebKit role visual audit must not emit page errors').toEqual([]);
  fs.writeFileSync(
    path.join(candidateDir, 'pixel-diff-report.json'),
    JSON.stringify({
      generatedAt: new Date().toISOString(),
      engine: 'WebKit',
      comparisonMode: 'report-only; no CI threshold is enforced',
      channelThreshold: 24,
      records: pixelDiffRecords
    }, null, 2)
  );

  fs.writeFileSync(
    path.join(outputDir, 'role-layout-geometry.json'),
    JSON.stringify({
      auditedAt: new Date().toISOString(),
      engine: 'WebKit',
      viewports: VIEWPORTS,
      pagesAudited: records.map(record => ({ role: record.role, page: record.page, viewport: record.viewport })),
      records,
      pageErrors
    }, null, 2)
  );
});
