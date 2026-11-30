const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-overview.js'), 'utf8');

function loadHelper() {
  const start = source.indexOf('function shouldApplyOverviewExclusionRefresh(');
  const end = source.indexOf('\n}', start) + 2;
  assert.ok(start >= 0 && end > start, 'refresh guard helper must exist');
  const sandbox = {};
  vm.runInNewContext(
    source.slice(start, end) + '\nglobalThis.api = { shouldApplyOverviewExclusionRefresh };',
    sandbox
  );
  return sandbox.api.shouldApplyOverviewExclusionRefresh;
}

const shouldApplyOverviewExclusionRefresh = loadHelper();

test('refresh may apply fetched exclusions when the cache has not changed', () => {
  const cacheAtRequestStart = [{ id: 'a' }];

  assert.equal(
    shouldApplyOverviewExclusionRefresh(cacheAtRequestStart, cacheAtRequestStart),
    true
  );
});

test('refresh must not overwrite a cache replaced during the pending request', () => {
  const cacheAtRequestStart = [{ id: 'a' }];
  const manuallyUpdatedCache = [{ id: 'a' }, { id: 'b' }];

  assert.equal(
    shouldApplyOverviewExclusionRefresh(manuallyUpdatedCache, cacheAtRequestStart),
    false
  );
});

test('refresh must not overwrite cache reset or reloaded while the request is pending', () => {
  const cacheAtRequestStart = [{ id: 'a' }];

  assert.equal(
    shouldApplyOverviewExclusionRefresh([], cacheAtRequestStart),
    false
  );
  assert.equal(
    shouldApplyOverviewExclusionRefresh([{ id: 'fresh-session' }], cacheAtRequestStart),
    false
  );
});

test('refresh captures the cache before awaiting requests and guards assignment afterward', () => {
  const start = source.indexOf('async function refreshOverviewData(');
  const end = source.indexOf('\n}', start) + 2;
  const handler = source.slice(start, end);

  const capture = handler.indexOf('const exclusionsAtRequestStart = missingExclusionsCache');
  const awaitRequests = handler.indexOf('const results = await Promise.all');
  const guard = handler.indexOf('shouldApplyOverviewExclusionRefresh(');
  const assignment = handler.indexOf('missingExclusionsCache = nextExclusions');

  assert.ok(capture >= 0 && capture < awaitRequests);
  assert.ok(guard > awaitRequests);
  assert.ok(assignment > guard);
  assert.match(handler, /if \(canApplyFetchedExclusions && exclusionsChanged\)\s*\{\s*missingExclusionsCache = nextExclusions;/);
});
