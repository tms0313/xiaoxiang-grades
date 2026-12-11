const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-score-entry.js'), 'utf8');
const start = source.indexOf('const EXAM_DATE_CALENDAR_BOUND_CONTAINERS = new WeakSet();');
const end = source.indexOf('function renderScoreEntry()', start);
assert.ok(start >= 0 && end > start, 'calendar event binding helpers must exist');

const sandbox = {
  WeakSet,
  handleExamDateCalendarClick() {}
};
vm.runInNewContext(
  source.slice(start, end) +
  '\nglobalThis.bindCalendarEvents = bindExamDateCalendarEvents;',
  sandbox
);

test('calendar click handler is registered only once per admin content container', () => {
  let registrations = 0;
  const content = {
    addEventListener(type, handler) {
      assert.equal(type, 'click');
      assert.equal(typeof handler, 'function');
      registrations += 1;
    }
  };

  sandbox.bindCalendarEvents(content);
  sandbox.bindCalendarEvents(content);
  sandbox.bindCalendarEvents(content);

  assert.equal(registrations, 1);
});

test('a newly created admin content container receives its own calendar handler', () => {
  let registrations = 0;
  const content = {
    addEventListener() { registrations += 1; }
  };

  sandbox.bindCalendarEvents(content);

  assert.equal(registrations, 1);
});

test('renderScoreEntry uses the guarded delegated handler instead of an anonymous listener', () => {
  const renderStart = source.indexOf('function renderScoreEntry()');
  const renderEnd = source.indexOf('\nfunction getScoreEntryStudents()', renderStart);
  const renderer = source.slice(renderStart, renderEnd);

  assert.match(renderer, /bindExamDateCalendarEvents\(content\)/);
  assert.doesNotMatch(renderer, /content\.addEventListener\(["']click["'],\s*function/);
});

test('calendar-internal clicks stop bubbling before the outside-click handler', () => {
  const handlerStart = source.indexOf('function handleExamDateCalendarClick(event)');
  const handlerEnd = source.indexOf('\nfunction bindExamDateCalendarEvents', handlerStart);
  const handler = source.slice(handlerStart, handlerEnd);
  assert.match(handler, /const calendar = event\.target\.closest\("#examDateCalendar"\);[\s\S]*?if \(!calendar\) return;[\s\S]*?event\.stopPropagation\(\);/);
  assert.match(source, /document\.addEventListener\("click"[\s\S]*?examCalendarOpen/);
});
