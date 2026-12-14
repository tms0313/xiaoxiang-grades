const { test, expect } = require('@playwright/test');

const VIEWPORTS = [
  { width: 390, height: 844 },
  { width: 396, height: 864 }
];

test('mobile weekly overview filter controls stay inside grid tracks without overlap in WebKit', async ({ page }) => {
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    await page.goto('/');
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() => {
      document.body.innerHTML = `
        <main id="appRoot" style="width:100%;padding:12px;box-sizing:border-box">
          <section id="adminContent">
            <div class="toolbar overview-filter-toolbar">
              <input id="overviewSearch" placeholder="搜尋學生姓名或編號">
              <select id="overviewExam"><option>全部考試週期</option></select>
              <select id="overviewClass"><option>全部班級</option></select>
              <select id="overviewSubject"><option>全部科目</option></select>
              <div class="overview-status-filters" style="display:flex;align-items:center;gap:10px;flex-wrap:nowrap">
                <select id="overviewStatus" aria-label="成績狀態篩選" style="height:40px;min-height:40px;box-sizing:border-box;align-self:center">
                  <option>全部狀態</option>
                </select>
                <select id="toggleExcludedReminders" aria-label="已排除提醒" style="height:40px;min-height:40px;box-sizing:border-box;align-self:center;min-width:150px">
                  <option>已排除提醒（0）</option>
                </select>
              </div>
              <span class="muted" style="font-size:14px;white-space:nowrap">每 60 秒自動更新</span>
            </div>
          </section>
        </main>`;
    });
    await page.evaluate(() => new Promise(resolve =>
      requestAnimationFrame(() => requestAnimationFrame(resolve))
    ));

    const metrics = await page.evaluate(() => {
      const rect = element => {
        const r = element.getBoundingClientRect();
        return { left:r.left, right:r.right, top:r.top, bottom:r.bottom, width:r.width, height:r.height };
      };
      const toolbar = document.querySelector('.overview-filter-toolbar');
      const status = document.querySelector('.overview-status-filters');
      const ids = ['overviewSearch','overviewExam','overviewClass','overviewSubject','overviewStatus','toggleExcludedReminders'];
      const controls = Object.fromEntries(ids.map(id => [id, rect(document.getElementById(id))]));
      return {
        toolbar: rect(toolbar),
        toolbarDisplay: getComputedStyle(toolbar).display,
        toolbarColumns: getComputedStyle(toolbar).gridTemplateColumns,
        status: rect(status),
        statusDisplay: getComputedStyle(status).display,
        statusColumns: getComputedStyle(status).gridTemplateColumns,
        hint: rect(toolbar.querySelector('.muted')),
        controls,
        selectTypography: Object.fromEntries(
          ['overviewClass','overviewSubject','overviewStatus','toggleExcludedReminders'].map(id => {
            const style = getComputedStyle(document.getElementById(id));
            return [id, { height:style.height, minHeight:style.minHeight, maxHeight:style.maxHeight, lineHeight:style.lineHeight, fontSize:style.fontSize }];
          })
        ),
        viewportWidth: document.documentElement.clientWidth,
        documentWidth: document.documentElement.scrollWidth
      };
    });

    const inside = (child, parent) =>
      child.left >= parent.left - 0.5 &&
      child.right <= parent.right + 0.5 &&
      child.top >= parent.top - 0.5 &&
      child.bottom <= parent.bottom + 0.5;
    const overlaps = (a, b) =>
      Math.min(a.right,b.right) - Math.max(a.left,b.left) > 0.5 &&
      Math.min(a.bottom,b.bottom) - Math.max(a.top,b.top) > 0.5;

    expect(metrics.toolbarDisplay, 'toolbar must use CSS Grid').toBe('grid');
    expect(metrics.statusDisplay, 'status filters must use CSS Grid').toBe('grid');
    expect(metrics.documentWidth, 'mobile page must not gain horizontal overflow').toBeLessThanOrEqual(metrics.viewportWidth);
    for (const [id, bounds] of Object.entries(metrics.controls)) {
      const parent = id === 'overviewStatus' || id === 'toggleExcludedReminders'
        ? metrics.status : metrics.toolbar;
      expect(inside(bounds, parent), id + ' must remain inside its grid container: ' + JSON.stringify(metrics)).toBeTruthy();
    }
    const entries = Object.entries(metrics.controls);
    for (let i=0; i<entries.length; i++) {
      for (let j=i+1; j<entries.length; j++) {
        expect(overlaps(entries[i][1],entries[j][1]),
          entries[i][0] + ' must not overlap ' + entries[j][0] + ': ' + JSON.stringify(metrics)).toBeFalsy();
      }
    }
    expect(Math.abs(metrics.controls.overviewSearch.left - metrics.toolbar.left)).toBeLessThanOrEqual(1);
    expect(Math.abs(metrics.controls.overviewExam.left - metrics.toolbar.left)).toBeLessThanOrEqual(1);
    expect(metrics.controls.overviewExam.width).toBeCloseTo(metrics.toolbar.width, 0);
    expect(metrics.controls.overviewExam.bottom).toBeLessThanOrEqual(metrics.controls.overviewClass.top + 0.5);
    expect(metrics.controls.overviewSubject.top).toBeCloseTo(metrics.controls.overviewClass.top, 0);
    expect(metrics.controls.overviewSubject.left).toBeGreaterThan(metrics.controls.overviewClass.right);
    expect(metrics.controls.overviewStatus.top).toBeGreaterThan(metrics.controls.overviewSubject.bottom);
    for (const id of ['overviewClass','overviewSubject','overviewStatus','toggleExcludedReminders']) {
      expect(metrics.selectTypography[id].height, id + ' must provide enough vertical room for iOS Safari text').toBe('48px');
      expect(parseFloat(metrics.selectTypography[id].lineHeight), id + ' must use an explicit readable line height').toBeGreaterThanOrEqual(24);
      expect(metrics.selectTypography[id].fontSize, id + ' must preserve admin typography').toBe('18px');
    }
    expect(metrics.hint.top).toBeGreaterThan(metrics.status.bottom);
  }
});
