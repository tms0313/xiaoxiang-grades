const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-utils.js'), 'utf8');
const start = source.indexOf('async function fetchAllRows(');
const end = source.indexOf('\n}', start);
assert.ok(start >= 0 && end > start, 'fetchAllRows must exist');
const helper = source.slice(start, end + 2);

function loadFetchAllRows() {
  const sandbox = {};
  vm.runInNewContext(helper + '\nglobalThis.fetchAllRows = fetchAllRows;', sandbox);
  return sandbox.fetchAllRows;
}

test('fetchAllRows keeps paging through all rows when requests succeed', async () => {
  const fetchAllRows = loadFetchAllRows();
  const requestedRanges = [];
  const result = await fetchAllRows(() => ({
    range(from, to) {
      requestedRanges.push([from, to]);
      if (from === 0) return Promise.resolve({ data: [{ id: 1 }, { id: 2 }], error: null });
      return Promise.resolve({ data: [{ id: 3 }], error: null });
    }
  }), 2);

  assert.deepEqual(JSON.parse(JSON.stringify(result)), {
    data: [{ id: 1 }, { id: 2 }, { id: 3 }],
    error: null
  });
  assert.deepEqual(requestedRanges, [[0, 1], [2, 3]]);
});

test('fetchAllRows returns Supabase query errors without partial rows', async () => {
  const fetchAllRows = loadFetchAllRows();
  const queryError = { message: 'query failed' };
  const result = await fetchAllRows(() => ({
    range() { return Promise.resolve({ data: [{ id: 1 }], error: queryError }); }
  }), 10);

  assert.equal(result.data, null);
  assert.equal(result.error, queryError);
});

test('fetchAllRows converts thrown request errors into the standard error result', async () => {
  const fetchAllRows = loadFetchAllRows();
  const requestError = new Error('network disconnected');
  let callCount = 0;
  const result = await fetchAllRows(() => ({
    range() {
      callCount += 1;
      if (callCount === 1) {
        return Promise.resolve({ data: [{ id: 1 }, { id: 2 }], error: null });
      }
      throw requestError;
    }
  }), 2);

  assert.equal(result.data, null, 'partial page data must not be exposed');
  assert.equal(result.error, requestError);
  assert.equal(callCount, 2);
});

test('fetchAllRows converts rejected asynchronous requests into the standard error result', async () => {
  const fetchAllRows = loadFetchAllRows();
  const requestError = new Error('request rejected');
  const result = await fetchAllRows(() => ({
    range() { return Promise.reject(requestError); }
  }), 10);

  assert.equal(result.data, null);
  assert.equal(result.error, requestError);
});
