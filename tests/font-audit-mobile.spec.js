const { test, expect } = require('@playwright/test');
const { logoutAuditSession } = require('./helpers/audit-session-cleanup.cjs');

test.afterEach(async ({ page }) => {
  await logoutAuditSession(page);
});
const fs = require('fs');

const ALLOWED_FONT_SIZES = new Set(['16px', '20px']);
const ADMIN_ALLOWED_FONT_SIZES = new Set(['16px', '20px']);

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

test('MOBILE typography inventory across admin, parent and teacher pages', async ({ page }) => {
  test.setTimeout(240000);
  await page.setViewportSize({ width: 375, height: 812 });
  expect([ADMIN_EMAIL, ADMIN_PASSWORD, PARENT_EMAIL, PARENT_PASSWORD, TEACHER_EMAIL, TEACHER_PASSWORD].every(Boolean),
    'Admin, isolated parent, and teacher FONT_AUDIT GitHub Secrets must all be configured for a complete site audit').toBeTruthy();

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

  async function assertAdminListDataFont18(tab) {
    const targets = {
      overview: { table: '.overview-table', columns: 'all', label: '週成績總覽' },
      reviews: { table: '.student-record-table', columns: 'all', label: '週考檢閱紀錄' },
      scores: { table: '.bulk-score-entry-table', columns: 'first-two', label: '週成績登錄學生清單' },
      alumni: { table: '.alumni-score-table', columns: 'all', label: '模擬考成績總覽' }
    };
    const target = targets[tab];
    if (!target) return;

    const audit = await page.evaluate(({ tableSelector, columns }) => {
      const table = document.querySelector('#adminContent ' + tableSelector);
      if (!table) return { tableFound: false, rowCount: 0, checkedElements: [], violations: [] };
      const rows = [...table.querySelectorAll('tbody tr')].filter(row =>
        row.getClientRects().length > 0 && getComputedStyle(row).display !== 'none'
      );
      const checkedElements = [];
      for (const row of rows) {
        const cells = [...row.querySelectorAll('td')].filter((cell, index) =>
          columns !== 'first-two' || index < 2
        );
        for (const cell of cells) {
          const elements = [cell, ...cell.querySelectorAll('*')];
          for (const element of elements) {
            const style = getComputedStyle(element);
            const rect = element.getBoundingClientRect();
            const text = (element.innerText || element.textContent || '').replace(/\\s+/g, ' ').trim();
            if (!text || !element.getClientRects().length || style.display === 'none' ||
                style.visibility === 'hidden' || Number(style.opacity) === 0) continue;
            checkedElements.push({
              tag: element.tagName.toLowerCase(),
              className: typeof element.className === 'string' ? element.className : '',
              text: text.slice(0, 100),
              fontSize: style.fontSize,
              width: Math.round(rect.width),
              height: Math.round(rect.height)
            });
          }
        }
      }
      return {
        tableFound: true,
        rowCount: rows.length,
        checkedElements,
        violations: checkedElements.filter(element => !['16px', '20px'].includes(element.fontSize))
      };
    }, { tableSelector: target.table, columns: target.columns });

    console.log('MOBILE ADMIN LIST 16PX/20PX AUDIT', JSON.stringify({
      page: target.label,
      tableFound: audit.tableFound,
      rowCount: audit.rowCount,
      checkedCount: audit.checkedElements.length,
      violationCount: audit.violations.length,
      violations: audit.violations.slice(0, 20)
    }, null, 2));

    expect(audit.tableFound, target.label + ' table must render').toBeTruthy();
    expect(audit.rowCount, target.label + ' must render data rows for a real 20px check').toBeGreaterThan(0);
    expect(audit.checkedElements.length, target.label + ' must contain visible data text').toBeGreaterThan(0);
    expect(audit.violations, target.label + ' every visible data value must render at 16px or 20px on mobile').toEqual([]);
  }

  async function collect(role, pageLabel) {
    // 管理端手機版表頭以瀏覽器實際計算樣式及像素幾何驗收，不依賴人工目測。
    if (role === 'admin') {
      const headerAudit = await page.evaluate(() => {
        const visible = element => {
          const style = getComputedStyle(element);
          const rect = element.getBoundingClientRect();
          return element.getClientRects().length > 0 &&
            style.display !== 'none' && style.visibility !== 'hidden' &&
            Number(style.opacity) !== 0 && rect.width > 0 && rect.height > 0;
        };
        return [...document.querySelectorAll('#adminContent table thead th')]
          .filter(visible)
          .map(element => {
            const style = getComputedStyle(element);
            const rect = element.getBoundingClientRect();
            return {
              text: (element.innerText || element.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 80),
              fontSize: style.fontSize,
              fontWeight: style.fontWeight,
              lineHeight: style.lineHeight,
              height: Number(rect.height.toFixed(2)),
              fontFamily: style.fontFamily
            };
          });
      });
      console.log('ADMIN MOBILE TABLE HEADER METRICS', JSON.stringify({
        page: pageLabel,
        viewport: { width: 375, height: 812 },
        headerCount: headerAudit.length,
        headers: headerAudit
      }));
      // Some admin tabs (for example attendance) render controls/cards rather than HTML tables.
      // An empty header set is therefore not a typography failure; record it as not applicable.
      if (headerAudit.length === 0) {
        console.log('ADMIN MOBILE TABLE HEADER AUDIT NOT APPLICABLE', JSON.stringify({
          page: pageLabel,
          reason: 'No visible HTML table header cells on this tab'
        }));
      } else {
        expect(
          headerAudit.filter(item => item.fontSize !== '20px' || item.fontWeight !== '700' ||
            Math.abs(item.height - 48) > 0.5),
          pageLabel + ' all visible admin table headers must be 20px / 700 weight / 48px high'
        ).toEqual([]);
        expect(
          headerAudit.map(item => item.fontSize + '/' + item.fontWeight),
          pageLabel + ' table header typography must be consistent'
        ).toEqual(headerAudit.map(() => '20px/700'));
        const headerHeights = headerAudit.map(item => item.height);
        expect(
          Math.max(...headerHeights) - Math.min(...headerHeights),
          pageLabel + ' table header heights must remain consistent within half a pixel'
        ).toBeLessThanOrEqual(0.5);
      }
    }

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
            role, page: pageLabel, tag: el.tagName.toLowerCase(), elementRole: el.getAttribute('role') || '',
            className: typeof el.className === 'string' ? el.className : '',
            id: el.id || '', text: directText.slice(0, 180),
            noteContext: el.closest('.score-edit-header p, .score-edit-note, .exam-calendar-hint, .login-log-legend, .muted, .attendance-calendar-legend, .parent-subject-scope-text')
              ? (el.closest('.score-edit-header p, .score-edit-note, .exam-calendar-hint, .login-log-legend, .muted, .attendance-calendar-legend, .parent-subject-scope-text').className || 'fixed-note')
              : '',
            fontSize: style.fontSize, fontWeight: style.fontWeight,
            lineHeight: style.lineHeight, letterSpacing: style.letterSpacing,
            width: Math.round(rect.width), height: Math.round(rect.height)
          };
        }).filter(Boolean);
    }, { role, pageLabel });
    allRows.push(...rows);

    const controls = await page.evaluate(({ role, pageLabel }) => {
      const excludedTypes = new Set(['hidden','checkbox','radio','file','image','range','color']);
      const visible = el => {
        const s = getComputedStyle(el);
        return el.getClientRects().length > 0 && s.display !== 'none' &&
          s.visibility !== 'hidden' && Number(s.opacity) !== 0;
      };
      return [...document.querySelectorAll('input,select,textarea,button,.btn,.parent-action-btn,[role="button"]')]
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
    await page.screenshot({ path: `font-audit-mobile/${role}-${safe}.png`, fullPage: true });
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
      expect(alignment.scoreInputHeight).toBe(45);
      expect(alignment.statusSelectHeight).toBe(45);

      // 新增考試日期區間與月曆必須比照出缺席管理的共用日曆字級。
      await page.locator('#examDateRangeDisplay').click();
      await expect(page.locator('#examDateCalendar')).toBeVisible();
      const examCalendarTypography = await page.evaluate(() => {
        const style = selector => {
          const element = document.querySelector(selector);
          if (!element) return null;
          const computed = getComputedStyle(element);
          const rect = element.getBoundingClientRect();
          return { fontSize: computed.fontSize, height: Number(rect.height.toFixed(2)) };
        };
        return {
          label: style('.exam-date-range-field > label'),
          rangeDisplay: style('#examDateRangeDisplay'),
          monthTitle: style('#examDateCalendar .attendance-calendar-heading strong'),
          weekday: style('#examDateCalendar .attendance-calendar-weekdays span'),
          day: style('#examDateCalendar .attendance-calendar-day')
        };
      });
      console.log('EXAM DATE CALENDAR TYPOGRAPHY', JSON.stringify(examCalendarTypography));
      expect(examCalendarTypography.label.fontSize).toBe('20px');
      expect(examCalendarTypography.rangeDisplay.fontSize).toBe('20px');
      expect(examCalendarTypography.monthTitle.fontSize).toBe('20px');
      expect(examCalendarTypography.weekday.fontSize).toBe('20px');
      expect(examCalendarTypography.day.fontSize).toBe('20px');
      expect(examCalendarTypography.day.height).toBe(45);
    }

    if (tab === 'alumni') {
      // 模考頁面會在切換頁籤後非同步讀取資料；固定等待 1.4 秒不足以保證表格已完成渲染。
      const alumniTable = page.locator('#alumniScoreTableArea .alumni-score-table');
      await expect(alumniTable, '模考成績資料表應在非同步載入後顯示').toBeVisible({ timeout: 30000 });
      await expect(alumniTable.locator('tbody tr').first(), '模考成績總覽應載入實際資料列').toBeVisible({ timeout: 30000 });
    }

    await assertAdminListDataFont18(tab);
    await collect('admin', tab);
  }

  // The isolated parent test account is mandatory: the official parent page must be audited.
  await logoutAuditSession(page);
  await login(PARENT_EMAIL, PARENT_PASSWORD);
  await collect('parent', 'parent-home');

  // Dedicated teacher account: audit teacher view independently.
  await logoutAuditSession(page);
  await login(TEACHER_EMAIL, TEACHER_PASSWORD);
  await expect(page.locator('.teacher-dashboard')).toBeVisible();
  let teacherLeaveAbsentTypography = await page.locator(
    '.teacher-dashboard .teacher-score-value .grade-tag'
  ).evaluateAll(elements => elements
    .filter(element => ['請假', '缺考'].includes((element.textContent || '').trim()))
    .map(element => ({
      text: (element.textContent || '').trim(),
      fontSize: getComputedStyle(element).fontSize
    })));

  // 測試教師帳號的真實資料可能沒有請假／缺考紀錄；無資料時以暫時 DOM
  // fixture 驗證相同頁面容器與 grade-tag 樣式，避免把資料狀態誤判成字級錯誤。
  if (teacherLeaveAbsentTypography.length === 0) {
    teacherLeaveAbsentTypography = await page.locator('.teacher-dashboard').evaluate(container => {
      const value = document.createElement('div');
      value.className = 'teacher-score-value';
      const tag = document.createElement('span');
      tag.className = 'grade-tag';
      tag.textContent = '請假';
      value.appendChild(tag);
      container.appendChild(value);
      const result = [{
        text: tag.textContent,
        fontSize: getComputedStyle(tag).fontSize,
        fixture: true
      }];
      value.remove();
      return result;
    });
    console.log('TEACHER LEAVE / ABSENT TYPOGRAPHY SOURCE', 'temporary DOM style fixture (no matching live records)');
  } else {
    console.log('TEACHER LEAVE / ABSENT TYPOGRAPHY SOURCE', 'live teacher records');
  }
  console.log('TEACHER LEAVE / ABSENT TYPOGRAPHY', JSON.stringify(teacherLeaveAbsentTypography));
  expect(teacherLeaveAbsentTypography.length).toBeGreaterThan(0);
  expect(teacherLeaveAbsentTypography.every(item => item.fontSize === '20px'),
    'Teacher leave and absent labels must render at 20px').toBeTruthy();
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
  const auditedControls = controlRows;
  const mobileSelectControls = auditedControls.filter(row => row.tag === 'select');
  const controlHeightViolations = auditedControls.filter(row => {
    // Authenticated selects, buttons, text inputs and textareas all render at 45px.
    const isButton = row.tag === 'button' || ['submit','button','reset'].includes(row.type) || /(^|\s)(btn|parent-action-btn)(\s|$)/.test(row.className) || row.elementRole === 'button';
    const expectedHeight = 45;
    return row.renderedHeight !== expectedHeight;
  });
  const controlFontSizeViolations = [...controlRows, ...loginControlRows].filter(row => {
    if (row.role === 'public') return false; // Login is the sole page-level exception.
    const allowedSizes = row.role === 'parent' ? ALLOWED_FONT_SIZES : new Set(['20px']);
    return !allowedSizes.has(row.fontSize) ||
      (row.placeholderFontSize && !allowedSizes.has(row.placeholderFontSize)) ||
      row.optionFontSizes.some(option => !allowedSizes.has(option.fontSize));
  });
  const controlViolations = controlHeightViolations;
  const controlReport = {
    auditedAt: new Date().toISOString(),
    standardHeight: 45,
    mobileSelectHeight: 45,
    standardButtonHeight: 45,
    mobileSelectCount: mobileSelectControls.length,
    auditedPages: [...new Set(controlRows.map(row => row.role + ':' + row.page))],
    totalSingleLineControls: auditedControls.filter(row => !row.multiline).length,
    totalTextareas: auditedControls.filter(row => row.multiline).length,
    violationCount: controlViolations.length,
    controls: controlRows,
    violations: controlViolations
  };
  fs.writeFileSync('font-audit-mobile/form-control-height-audit.json', JSON.stringify(controlReport, null, 2));
  console.log('SITE FORM CONTROL HEIGHT AUDIT', JSON.stringify({
    standardHeight: 45,
    mobileSelectHeight: 45,
    standardButtonHeight: 45,
    totalSingleLineControls: auditedControls.filter(row => !row.multiline).length,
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
  fs.writeFileSync('font-audit-mobile/font-inventory.json', JSON.stringify(summary, null, 2));
  const headers = ['role','page','tag','className','id','text','fontSize','fontWeight','lineHeight','letterSpacing','width','height'];
  const cell = value => '"' + String(value ?? '').replace(/"/g, '""') + '"';
  const csv = [headers.join(','), ...allRows.map(row => headers.map(key => cell(row[key])).join(','))].join('\n');
  fs.writeFileSync('font-audit-mobile/font-inventory.csv', '\uFEFF' + csv);
  console.log('SITE TYPOGRAPHY AUDIT SUMMARY', JSON.stringify({
    totalTextElements: allRows.length,
    fontSizes: Object.fromEntries(Object.entries(grouped).map(([size, value]) => [size, value.count])),
    pages: summary.pages, pageErrors
  }, null, 2));
  const fontSizeViolations = allRows.filter(row => {
    if (row.role === 'public') return false; // Preserve the complete existing login typography.
    if (!ALLOWED_FONT_SIZES.has(row.fontSize)) return true;
    // Admin and teacher 16px is reserved for fixed system notes; parent page content
    // may use either approved size according to its own UI hierarchy.
    return ['admin', 'teacher'].includes(row.role) && row.fontSize === '16px' && !row.noteContext;
  });
  fs.writeFileSync('font-audit-mobile/font-size-violations.json', JSON.stringify(fontSizeViolations, null, 2));
  console.log('TYPOGRAPHY WHITELIST CHECK', JSON.stringify({ allowed: [...ALLOWED_FONT_SIZES], violations: fontSizeViolations.length, examples: fontSizeViolations.slice(0, 30) }, null, 2));
  expect(allRows.length).toBeGreaterThan(0);
  expect(controlViolations, 'All authenticated mobile selects, buttons, text inputs and textareas must render at 45px').toEqual([]);
  expect(mobileSelectControls.length, 'The mobile typography audit must include dropdown controls').toBeGreaterThan(0);
  console.log('FORM CONTROL FONT SIZE AUDIT', JSON.stringify({ violations: controlFontSizeViolations.length, examples: controlFontSizeViolations.slice(0, 50) }, null, 2));
  expect(controlFontSizeViolations, 'Every authenticated admin, teacher, and formal parent input/select/textarea, placeholder and select option must use only 16px or 20px; login remains exempt').toEqual([]);
  expect(fontSizeViolations, 'Every authenticated page, including the official parent page and admin parent preview, must use only 16px or 20px; only login is exempt').toEqual([]);
  console.log('HTTP ERROR RESPONSE SUMMARY', JSON.stringify(httpErrors, null, 2));
  expect(httpErrors, 'No HTTP responses with status 400 or higher across audited roles and pages').toEqual([]);
  expect(pageErrors, 'No JavaScript or console errors across audited roles and pages').toEqual([]);
});
