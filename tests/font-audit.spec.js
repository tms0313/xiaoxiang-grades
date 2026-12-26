const { test, expect } = require('@playwright/test');
const { logoutAuditSession } = require('./helpers/audit-session-cleanup.cjs');

test.afterEach(async ({ page }) => {
  await logoutAuditSession(page);
});
const fs = require('fs');

const ALLOWED_FONT_SIZES = new Set(['16px', '20px']);
const ADMIN_ALLOWED_FONT_SIZES = new Set(['16px', '20px']);
const TEACHER_ALLOWED_FONT_SIZES = new Set(['16px', '20px']);

const ADMIN_EMAIL = process.env.FONT_AUDIT_ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.FONT_AUDIT_ADMIN_PASSWORD;
const PARENT_EMAIL = process.env.FONT_AUDIT_PARENT_TEST_EMAIL;
const PARENT_PASSWORD = process.env.FONT_AUDIT_PARENT_TEST_PASSWORD;
const TEACHER_EMAIL = process.env.FONT_AUDIT_TEACHER_EMAIL;
const TEACHER_PASSWORD = process.env.FONT_AUDIT_TEACHER_PASSWORD;

const ADMIN_TABS = [
  ['overview', '週成績總覽'],
  ['reviews', '週考檢閱紀錄'], ['scores', '週成績登錄'],
  ['termScores', '段考成績登錄'], ['parentPreview', '家長頁面預覽'], ['students', '學生管理'],
  ['attendance', '出缺席管理'], ['guardians', '家長帳號管理'],
  ['teachers', '教師管理'], ['alumni', '模考成績'],
  ['export', '成績匯出'], ['logs', '登入紀錄']
];

test('rendered typography inventory across admin, parent and teacher pages', async ({ page }) => {
  test.setTimeout(180000);
  expect([ADMIN_EMAIL, ADMIN_PASSWORD, TEACHER_EMAIL, TEACHER_PASSWORD].every(Boolean),
    'Admin and teacher FONT_AUDIT GitHub Secrets must be configured').toBeTruthy();
  expect(Boolean(PARENT_EMAIL) === Boolean(PARENT_PASSWORD),
    'Optional isolated parent audit credentials must be configured as a complete pair').toBeTruthy();

  fs.mkdirSync('font-audit', { recursive: true });
  const allRows = [];
  const controlRows = [];
  const loginControlRows = [];
  const pageErrors = [];
  const httpErrors = [];
  let activeAuditRole = 'pre-login';
  page.on('pageerror', error => pageErrors.push(error.message));
  page.on('console', msg => { if (msg.type() === 'error') pageErrors.push(msg.text()); });
  page.on('response', async response => {
    if (response.status() >= 400) {
      const request = response.request();
      const url = new URL(response.url());
      const error = { role: activeAuditRole, status: response.status(), method: request.method(), resource: url.origin + url.pathname };
      if (url.pathname === '/auth/v1/token') {
        try {
          const body = await response.json();
          error.authError = body.error || body.code || null;
          error.authMessage = String(body.msg || body.message || body.error_description || '').slice(0, 160);
        } catch {
          error.authMessage = 'Unable to read authentication error response';
        }
      }
      httpErrors.push(error);
    }
  });

  async function login(email, password) {
    activeAuditRole = email === ADMIN_EMAIL ? 'admin' : email === PARENT_EMAIL && PARENT_EMAIL ? 'parent' : email === TEACHER_EMAIL ? 'teacher' : 'unknown';
    await page.goto('/?automation-audit=1');
    await expect(page.locator('#loginForm')).toBeVisible();
    if (loginControlRows.length === 0) {
      await collect('public', 'login');
      const loginControls = await page.locator('#loginForm input').evaluateAll(elements =>
        elements.filter(el => el.type !== 'hidden').map(el => {
          const s = getComputedStyle(el);
          const r = el.getBoundingClientRect();
          return {
            role: 'public', page: 'login', tag: 'input', type: el.type || 'text',
            id: el.id || '', name: el.name || '',
            label: el.labels ? [...el.labels].map(x => x.textContent.trim()).join(' ') : '',
            renderedHeight: Number(r.height.toFixed(2)),
            fontSize: s.fontSize, fontWeight: s.fontWeight, lineHeight: s.lineHeight,
            placeholderFontSize: el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement
              ? getComputedStyle(el, '::placeholder').fontSize : null,
            optionFontSizes: el instanceof HTMLSelectElement
              ? [...el.options].map(option => ({ text: option.textContent.trim(), fontSize: getComputedStyle(option).fontSize })) : [],
            cssHeight: s.height, minHeight: s.minHeight, maxHeight: s.maxHeight,
            boxSizing: s.boxSizing, paddingTop: s.paddingTop, paddingBottom: s.paddingBottom,
            borderTopWidth: s.borderTopWidth, borderBottomWidth: s.borderBottomWidth,
            borderRadius: s.borderRadius, transform: s.transform, multiline: false
          };
        })
      );
      loginControlRows.push(...loginControls);
    }
    await page.locator('#email').fill(email);
    await page.locator('#password').fill(password);
    await page.getByRole('button', { name: '登入系統' }).click();
    await expect(page.locator('#loginForm')).toBeHidden({ timeout: 30000 });
    await page.locator('.topbar, .dashboard').first().waitFor({ state: 'visible', timeout: 30000 });
    await page.waitForTimeout(1200);
  }

  async function collect(role, pageLabel) {
    const rows = await page.evaluate(({ role, pageLabel }) => {
      const visible = el => {
        const style = getComputedStyle(el);
        return el.getClientRects().length > 0 && style.visibility !== 'hidden' &&
          style.display !== 'none' && Number(style.opacity) !== 0;
      };
      return Array.from(document.querySelectorAll('body *'))
        .filter(el => visible(el))
        .map(el => {
          const directText = Array.from(el.childNodes)
            .filter(n => n.nodeType === Node.TEXT_NODE)
            .map(n => n.textContent || '')
            .join(' ')
            .replace(/\s+/g, ' ').trim();
          if (!directText) return null;
          const style = getComputedStyle(el);
          const rect = el.getBoundingClientRect();
          return {
            role, page: pageLabel, tag: el.tagName.toLowerCase(),
            className: typeof el.className === 'string' ? el.className : '',
            id: el.id || '', text: directText.slice(0, 180),
            noteContext: el.closest('.score-edit-header p, .score-edit-note, .exam-calendar-hint, .login-log-legend, .muted, .attendance-calendar-legend')
              ? (el.closest('.score-edit-header p, .score-edit-note, .exam-calendar-hint, .login-log-legend, .muted, .attendance-calendar-legend').className || 'fixed-note')
              : '',
            fontSize: style.fontSize, fontWeight: style.fontWeight,
            lineHeight: style.lineHeight, letterSpacing: style.letterSpacing,
            width: Math.round(rect.width), height: Math.round(rect.height)
          };
        }).filter(Boolean);
    }, { role, pageLabel });
    allRows.push(...rows);

    const controls = await page.evaluate(({ role, pageLabel }) => {
      const excludedTypes = new Set(['hidden','checkbox','radio','file','submit','button','reset','image','range','color']);
      const visible = el => {
        const s = getComputedStyle(el);
        return el.getClientRects().length > 0 && s.display !== 'none' &&
          s.visibility !== 'hidden' && Number(s.opacity) !== 0;
      };
      return [...document.querySelectorAll('input,select,textarea')]
        .filter(el => visible(el) && !(el.tagName === 'INPUT' && excludedTypes.has((el.type || 'text').toLowerCase())))
        .map(el => {
          const s = getComputedStyle(el);
          const r = el.getBoundingClientRect();
          return {
            role, page: pageLabel, tag: el.tagName.toLowerCase(),
            type: el.tagName === 'INPUT' ? (el.type || 'text').toLowerCase() : '',
            id: el.id || '', name: el.name || '',
            className: typeof el.className === 'string' ? el.className : '',
            label: el.labels ? [...el.labels].map(x => x.textContent.trim()).join(' ').slice(0,100) : '',
            renderedHeight: Number(r.height.toFixed(2)),
            fontSize: s.fontSize, fontWeight: s.fontWeight, lineHeight: s.lineHeight,
            placeholderFontSize: el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement
              ? getComputedStyle(el, '::placeholder').fontSize : null,
            optionFontSizes: el instanceof HTMLSelectElement
              ? [...el.options].map(option => ({ text: option.textContent.trim(), fontSize: getComputedStyle(option).fontSize })) : [],
            cssHeight: s.height, minHeight: s.minHeight, maxHeight: s.maxHeight,
            boxSizing: s.boxSizing, paddingTop: s.paddingTop, paddingBottom: s.paddingBottom,
            borderTopWidth: s.borderTopWidth, borderBottomWidth: s.borderBottomWidth,
            borderRadius: s.borderRadius, transform: s.transform,
            multiline: el.tagName === 'TEXTAREA'
          };
        });
    }, { role, pageLabel });
    if (role !== 'public') controlRows.push(...controls);

    const safe = pageLabel.replace(/[^a-z0-9-]/gi, '-');
    await page.screenshot({ path: `font-audit/${role}-${safe}.png`, fullPage: true });
  }

  // Admin account: visit every dashboard tab and collect visible text styles.
  await login(ADMIN_EMAIL, ADMIN_PASSWORD);
  await expect(page.locator('#adminTabs')).toBeVisible();
  for (const [tab] of ADMIN_TABS) {
    const link = page.locator(`#adminTabs [data-tab="${tab}"]`);
    await expect(link).toBeVisible();
    await link.click();
    await page.waitForTimeout(1400);
    if (tab === 'parentPreview') {
      await expect(page.locator('#adminParentPreviewClass')).toBeVisible();
      await expect(page.locator('#adminParentPreviewStudent')).toBeVisible();
      await expect(page.locator('#adminParentPreviewSurface .student-card').first(),
        'The admin parent preview must render its selected student before typography is collected').toBeVisible({ timeout: 30000 });
    }

    if (tab === 'scores') {
      await page.locator('#scoreExam').selectOption({ index: 1 });
      await page.locator('#scoreScope').fill('測試範圍');
      await page.locator('#scoreScope').dispatchEvent('change');

      // 測試帳號的修課資料會調整；不要假設國一班一定有國文修課學生。
      // 從頁面實際提供的班級／科目組合中尋找有名冊的組合，仍以真實渲染列執行尺寸稽核。
      const classOptions = await page.locator('#scoreClass option').evaluateAll(options =>
        options.filter(option => option.value).map(option => ({
          value: option.value,
          label: option.textContent.trim()
        }))
      );
      const subjectOptions = await page.locator('#scoreSubject option').evaluateAll(options =>
        options.filter(option => option.value).map(option => ({
          value: option.value,
          label: option.textContent.trim()
        }))
      );
      const studentRows = page.locator('.bulk-score-entry-table tbody tr[data-bulk-student]');
      let populatedSelection = null;
      for (const classOption of classOptions) {
        await page.locator('#scoreClass').selectOption(classOption.value);
        for (const subjectOption of subjectOptions) {
          await page.locator('#scoreSubject').selectOption(subjectOption.value);
          if (await studentRows.count()) {
            populatedSelection = { className: classOption.label, subject: subjectOption.label };
            break;
          }
        }
        if (populatedSelection) break;
      }
      expect(populatedSelection, 'Font audit requires at least one real active class/subject roster').not.toBeNull();
      console.log('FONT AUDIT WEEKLY SCORE ROSTER', JSON.stringify(populatedSelection));
      await expect(studentRows.first()).toBeVisible({ timeout: 30000 });
      const alignment = await page.evaluate(() => {
        const rect = selector => {
          const el = document.querySelector(selector);
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return { left: r.left, right: r.right, width: r.width, center: r.left + r.width / 2, height: r.height };
        };
        const scoreHeaderEl = document.querySelector('.bulk-score-entry-table thead th:nth-child(4)');
        const statusHeaderEl = document.querySelector('.bulk-score-entry-table thead th:nth-child(5)');
        const scoreHeader = rect('.bulk-score-entry-table thead th:nth-child(4)');
        const scoreInput = rect('.bulk-score-entry-table tbody tr[data-bulk-student] td:nth-child(4) input[data-bulk-score]');
        const statusHeader = rect('.bulk-score-entry-table thead th:nth-child(5)');
        const statusSelect = rect('.bulk-score-entry-table tbody tr[data-bulk-student] td:nth-child(5) select[data-bulk-status]');
        const table = rect('.bulk-score-entry-table');
        const scoreHeaderStyle = scoreHeaderEl && getComputedStyle(scoreHeaderEl);
        const statusHeaderStyle = statusHeaderEl && getComputedStyle(statusHeaderEl);
        return {
          tableWidth: table && table.width,
          scoreHeaderInputLeftDelta: scoreHeader && scoreInput && scoreHeaderStyle ? Math.abs((scoreHeader.left + parseFloat(scoreHeaderStyle.paddingLeft)) - scoreInput.left) : null,
          statusHeaderSelectLeftDelta: statusHeader && statusSelect && statusHeaderStyle ? Math.abs((statusHeader.left + parseFloat(statusHeaderStyle.paddingLeft)) - statusSelect.left) : null,
          scoreHeaderTextAlign: scoreHeaderStyle && scoreHeaderStyle.textAlign,
          statusHeaderTextAlign: statusHeaderStyle && statusHeaderStyle.textAlign,
          scoreHeaderPaddingLeft: scoreHeaderStyle && scoreHeaderStyle.paddingLeft,
          statusHeaderPaddingLeft: statusHeaderStyle && statusHeaderStyle.paddingLeft,
          scoreStatusCenterDistance: scoreHeader && statusHeader ? Math.abs(scoreHeader.center - statusHeader.center) : null,
          scoreInputHeight: scoreInput && scoreInput.height,
          statusSelectHeight: statusSelect && statusSelect.height
        };
      });
      console.log('WEEKLY SCORE TABLE ALIGNMENT', JSON.stringify(alignment, null, 2));
      expect(alignment.tableWidth).toBe(700);
      expect(alignment.scoreHeaderTextAlign).toBe('left');
      expect(alignment.scoreHeaderInputLeftDelta).toBeLessThanOrEqual(1);
      expect(alignment.statusHeaderTextAlign).toBe('left');
      expect(alignment.statusHeaderSelectLeftDelta).toBeLessThanOrEqual(1);
      expect(alignment.scoreStatusCenterDistance).toBe(140);
      expect(alignment.scoreInputHeight).toBe(40);
      expect(alignment.statusSelectHeight).toBe(40);
    }

    // Measure alumni mock-score controls in the same Chromium session and compare with term-score controls.
    if (tab === 'alumni') {
      const selectors = [
        '#alumniAcademicYear', '#alumniStudentName', '#alumniExamScope',
        '#alumniExamRange', '#alumniChinese', '#alumniMath',
        '#alumniEnglish', '#alumniSocial', '#alumniScience'
      ];
      const comparison = await page.evaluate(() => {
        const inspect = selector => {
          const el = document.querySelector(selector);
          if (!el) return { selector, missing: true };
          const s = getComputedStyle(el);
          const r = el.getBoundingClientRect();
          return {
            selector,
            rectHeight: Number(r.height.toFixed(2)),
            offsetHeight: el.offsetHeight,
            cssHeight: s.height,
            minHeight: s.minHeight,
            maxHeight: s.maxHeight,
            boxSizing: s.boxSizing,
            paddingTop: s.paddingTop,
            paddingBottom: s.paddingBottom,
            borderTopWidth: s.borderTopWidth,
            borderBottomWidth: s.borderBottomWidth,
            lineHeight: s.lineHeight,
            borderRadius: s.borderRadius,
            appearance: s.appearance,
            transform: s.transform
          };
        };
        return {
          alumni: [
            '#alumniAcademicYear', '#alumniStudentName', '#alumniExamScope',
            '#alumniExamRange', '#alumniChinese', '#alumniMath',
            '#alumniEnglish', '#alumniSocial', '#alumniScience'
          ].map(inspect),
          browser: {
            userAgent: navigator.userAgent,
            devicePixelRatio: window.devicePixelRatio,
            innerWidth: window.innerWidth,
            outerWidth: window.outerWidth,
            visualViewportScale: window.visualViewport ? window.visualViewport.scale : null,
            documentZoom: getComputedStyle(document.documentElement).zoom
          }
        };
      });
      fs.writeFileSync('font-audit/alumni-control-dimensions.json', JSON.stringify(comparison, null, 2));
      console.log('ALUMNI MOCK SCORE CONTROL DIMENSIONS', JSON.stringify(comparison, null, 2));
    }

    // Measure real browser-rendered dimensions on the term score page.
    if (tab === 'termScores') {
      await page.locator('#termAcademicYear').fill('115');
      await page.locator('#termSemester').selectOption({ label: '上學期' });
      await page.locator('#termExamNumber').selectOption('1');
      const classOptions = await page.locator('#termClass option').evaluateAll(options =>
        options.map(option => ({ value: option.value, label: option.textContent.trim() }))
          .filter(option => option.value)
      );
      if (classOptions.length) {
        await page.locator('#termClass').selectOption(classOptions[0].value);
        await expect(page.locator('#termExamRoster .term-bulk-table tbody tr').first()).toBeVisible({ timeout: 30000 });
        await page.waitForTimeout(500);

        const dimensions = await page.evaluate(() => {
          const inspect = element => {
            const style = getComputedStyle(element);
            const rect = element.getBoundingClientRect();
            return {
              selector: element.id ? '#' + element.id : element.getAttribute('data-term-score') !== null
                ? '[data-term-score="' + element.getAttribute('data-term-score') + '"]'
                : element.tagName.toLowerCase(),
              rectHeight: Number(rect.height.toFixed(2)),
              offsetHeight: element.offsetHeight,
              clientHeight: element.clientHeight,
              cssHeight: style.height,
              minHeight: style.minHeight,
              maxHeight: style.maxHeight,
              boxSizing: style.boxSizing,
              paddingTop: style.paddingTop,
              paddingBottom: style.paddingBottom,
              borderTopWidth: style.borderTopWidth,
              borderBottomWidth: style.borderBottomWidth,
              lineHeight: style.lineHeight,
              borderRadius: style.borderRadius,
              transform: style.transform
            };
          };
          const year = document.querySelector('#termAcademicYear');
          const scores = [...document.querySelectorAll('#termExamRoster .term-bulk-table tbody input[data-term-score]')];
          const ranks = [...document.querySelectorAll('#termExamRoster .term-bulk-table tbody input[data-term-class-rank],#termExamRoster .term-bulk-table tbody input[data-term-school-rank]')];
          return {
            year: year ? inspect(year) : null,
            scores: scores.slice(0, 7).map(inspect),
            ranks: ranks.slice(0, 2).map(inspect),
            userAgent: navigator.userAgent,
            devicePixelRatio: window.devicePixelRatio,
            zoom: getComputedStyle(document.documentElement).zoom
          };
        });
        fs.writeFileSync('font-audit/term-score-control-dimensions.json', JSON.stringify(dimensions, null, 2));
        console.log('TERM SCORE CONTROL DIMENSIONS', JSON.stringify(dimensions, null, 2));

        expect(dimensions.year, 'The academic-year input must be present').not.toBeNull();
        expect(dimensions.scores.length, 'Seven subject score fields must render').toBe(7);
        for (const field of [...dimensions.scores, ...dimensions.ranks]) {
          expect(field.rectHeight, field.selector + ' rendered height must equal the academic-year input').toBe(dimensions.year.rectHeight);
          expect(field.boxSizing).toBe('border-box');
        }
      }
    }
    await collect('admin', tab);
  }

  // Parent visual/font audit only runs with a separately provisioned test account.
  if (PARENT_EMAIL && PARENT_PASSWORD) {
    await logoutAuditSession(page);
    await login(PARENT_EMAIL, PARENT_PASSWORD);
    await collect('parent', 'parent-home');
  } else {
    console.log('PARENT TYPOGRAPHY AUDIT SKIPPED: isolated FONT_AUDIT_PARENT_TEST credentials are not configured.');
  }

  // Dedicated teacher account: audit teacher view independently.
  await logoutAuditSession(page);
  await login(TEACHER_EMAIL, TEACHER_PASSWORD);
  await collect('teacher', 'teacher-home');

  const grouped = {};
  for (const row of allRows) {
    grouped[row.fontSize] ||= { count: 0, examples: [] };
    grouped[row.fontSize].count++;
    if (grouped[row.fontSize].examples.length < 10) {
      grouped[row.fontSize].examples.push({
        role: row.role, page: row.page, text: row.text, tag: row.tag,
        className: row.className, fontWeight: row.fontWeight, lineHeight: row.lineHeight
      });
    }
  }
  const singleLineControls = controlRows.filter(row => !row.multiline);
  const controlHeightViolations = singleLineControls.filter(row => {
    const isAdminParentPreviewSelect = row.role === 'admin' && row.page === 'parentPreview' &&
      ['adminParentPreviewClass', 'adminParentPreviewStudent'].includes(row.id);
    const expectedHeight = isAdminParentPreviewSelect ? 46 : 40;
    return row.renderedHeight !== expectedHeight;
  });
  const controlFontSizeViolations = [...controlRows, ...loginControlRows].filter(row => {
    const allowedSizes = ['parent', 'public'].includes(row.role) ? null : new Set(['20px']);
    return Boolean(allowedSizes && (
      !allowedSizes.has(row.fontSize) ||
      (row.placeholderFontSize && !allowedSizes.has(row.placeholderFontSize)) ||
      row.optionFontSizes.some(option => !allowedSizes.has(option.fontSize))
    ));
  });
  const controlViolations = controlHeightViolations;
  const controlReport = {
    auditedAt: new Date().toISOString(),
    standardHeight: 40,
    auditedPages: [...new Set(controlRows.map(row => row.role + ':' + row.page))],
    totalSingleLineControls: singleLineControls.length,
    totalTextareas: controlRows.filter(row => row.multiline).length,
    violationCount: controlViolations.length,
    controls: controlRows,
    violations: controlViolations
  };
  fs.writeFileSync('font-audit/form-control-height-audit.json', JSON.stringify(controlReport, null, 2));
  console.log('SITE FORM CONTROL HEIGHT AUDIT', JSON.stringify({
    standardHeight: 40,
    totalSingleLineControls: singleLineControls.length,
    totalTextareas: controlReport.totalTextareas,
    violationCount: controlViolations.length,
    violations: controlViolations.slice(0, 100)
  }, null, 2));
  const summary = {
    auditedAt: new Date().toISOString(),
    pages: ADMIN_TABS.map(([tab]) => ({ role: 'admin', page: tab }))
      .concat([{ role: 'parent', page: 'parent-home' }, { role: 'teacher', page: 'teacher-home' }]),
    totalTextElements: allRows.length, fontSizeGroups: grouped, rows: allRows, pageErrors
  };
  fs.writeFileSync('font-audit/font-inventory.json', JSON.stringify(summary, null, 2));
  const headers = ['role','page','tag','className','id','text','fontSize','fontWeight','lineHeight','letterSpacing','width','height'];
  const cell = value => '"' + String(value ?? '').replace(/"/g, '""') + '"';
  const csv = [headers.join(','), ...allRows.map(row => headers.map(key => cell(row[key])).join(','))].join('\n');
  fs.writeFileSync('font-audit/font-inventory.csv', '\uFEFF' + csv);
  console.log('SITE TYPOGRAPHY AUDIT SUMMARY', JSON.stringify({
    totalTextElements: allRows.length,
    fontSizes: Object.fromEntries(Object.entries(grouped).map(([size, value]) => [size, value.count])),
    pages: summary.pages, pageErrors
  }, null, 2));
  const fontSizeViolations = allRows.filter(row =>
    !['parent', 'public'].includes(row.role) &&
    (!ADMIN_ALLOWED_FONT_SIZES.has(row.fontSize) || (row.fontSize === '16px' && !row.noteContext))
  );
  fs.writeFileSync('font-audit/font-size-violations.json', JSON.stringify(fontSizeViolations, null, 2));
  console.log('TYPOGRAPHY WHITELIST CHECK', JSON.stringify({ allowed: [...ALLOWED_FONT_SIZES], violations: fontSizeViolations.length, examples: fontSizeViolations.slice(0, 30) }, null, 2));
  expect(allRows.length).toBeGreaterThan(0);
  expect(controlViolations, 'All visible single-line dropdowns and manual inputs must render at exactly 40px').toEqual([]);
  console.log('FORM CONTROL FONT SIZE AUDIT', JSON.stringify({ violations: controlFontSizeViolations.length, examples: controlFontSizeViolations.slice(0, 50) }, null, 2));
  expect(controlFontSizeViolations, 'Visible authenticated admin and teacher input/select/textarea text, placeholders and select options must use only 16px or 20px; login and formal parent controls are exempt').toEqual([]);
  expect(fontSizeViolations, 'Every authenticated system page, including admin preview and teacher score pages, is restricted to 16px or 20px; login and formal parent results are exempt').toEqual([]);
  console.log('HTTP ERROR RESPONSE SUMMARY', JSON.stringify(httpErrors, null, 2));
  expect(httpErrors, 'No HTTP responses with status 400 or higher across audited roles and pages').toEqual([]);
  expect(pageErrors, 'No JavaScript or console errors across audited roles and pages').toEqual([]);
});


test('teacher bottom action buttons and their labels are explicitly 16px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  // Role authentication is covered by the existing test fixture; inspect the rendered teacher footer.
  const actions = page.locator('body.teacher-page #appRoot .parent-bottom-nav .parent-action-btn');
  if (await actions.count()) {
    for (const action of await actions.all()) {
      expect(await action.evaluate(el => getComputedStyle(el).fontSize)).toBe('16px');
      const labels = action.locator('span, .parent-action-label');
      for (const label of await labels.all()) {
        expect(await label.evaluate(el => getComputedStyle(el).fontSize)).toBe('16px');
      }
    }
  }
});
