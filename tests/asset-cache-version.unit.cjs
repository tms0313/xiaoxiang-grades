const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

const repoRoot = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(repoRoot, 'index.html'), 'utf8');

// GitHub Actions tests pull requests against a synthetic merge commit.
// Use the PR head (second parent) as source history so the synthetic merge
// itself is not mistaken for a source-file change after the cache bump.
const headParents = execFileSync(
  'git',
  ['rev-list', '--parents', '-n', '1', 'HEAD'],
  { cwd: repoRoot, encoding: 'utf8' }
).trim().split(/\s+/);
const sourceHistoryRef = headParents.length > 2 ? headParents[2] : 'HEAD';

function latestCommitForFile(filePath) {
  return execFileSync(
    'git',
    ['log', '-1', '--format=%H', sourceHistoryRef, '--', filePath],
    { cwd: repoRoot, encoding: 'utf8' }
  ).trim();
}

test('all local stylesheets and scripts use the single declared asset version', () => {
  const versionMatch = html.match(/<meta\s+name=["']asset-version["']\s+content=["']([^"']+)["']/i);
  assert.ok(versionMatch, 'index.html must declare one asset-version meta value');
  const expectedVersion = versionMatch[1];

  const assetUrls = [
    ...[...html.matchAll(/<link\b[^>]*\bhref=["']([^"']+\.css(?:\?[^"']*)?)["'][^>]*>/gi)].map(match => match[1]),
    ...[...html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*><\/script>/gi)]
      .map(match => match[1])
  ].filter(url => !/^https?:\/\//i.test(url));

  assert.ok(assetUrls.length > 0, 'at least one local static asset must be declared');
  const localAssetPaths = [];
  for (const assetUrl of assetUrls) {
    const parsed = new URL(assetUrl, 'https://xiaoxiang.local/');
    assert.equal(parsed.searchParams.get('v'), expectedVersion,
      parsed.pathname + ' must use the declared asset version ' + expectedVersion);
    const relativePath = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
    const localPath = path.join(repoRoot, relativePath);
    assert.ok(fs.existsSync(localPath), parsed.pathname + ' must exist');
    localAssetPaths.push(relativePath);
  }

  // A source file changed after the last asset-version bump would keep the same
  // URL and could therefore be served from a visitor's stale browser cache.
  const versionBumpCommit = execFileSync(
    'git',
    ['log', '-1', '--format=%H', '-G', 'asset-version', sourceHistoryRef, '--', 'index.html'],
    { cwd: repoRoot, encoding: 'utf8' }
  ).trim();
  assert.ok(versionBumpCommit, 'git history must contain an asset-version update');

  for (const assetPath of localAssetPaths) {
    const assetCommit = latestCommitForFile(assetPath);
    assert.ok(assetCommit, assetPath + ' must have a tracked Git history');
    const ancestry = spawnSync(
      'git',
      ['merge-base', '--is-ancestor', assetCommit, versionBumpCommit],
      { cwd: repoRoot, encoding: 'utf8' }
    );
    assert.equal(ancestry.status, 0,
      assetPath + ' changed after the latest asset-version bump; update index.html cache version');
  }
});
