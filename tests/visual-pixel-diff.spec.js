const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { comparePngBuffers } = require('./helpers/visual-pixel-diff.cjs');

test('pixel diff reports changed-pixel percentage and writes overlay images', async ({ page }) => {
  const pngs = await page.evaluate(() => {
    const make = changed => {
      const canvas = document.createElement('canvas');
      canvas.width = 4;
      canvas.height = 4;
      const context = canvas.getContext('2d');
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, 4, 4);
      if (changed) {
        context.fillStyle = '#000000';
        context.fillRect(0, 0, 2, 2);
      }
      return canvas.toDataURL('image/png').split(',')[1];
    };
    return { baseline: make(false), actual: make(true) };
  });
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'visual-pixel-diff-'));
  const overlayPath = path.join(directory, 'overlay.png');
  const diffPath = path.join(directory, 'diff.png');
  const result = await comparePngBuffers(
    page,
    Buffer.from(pngs.baseline, 'base64'),
    Buffer.from(pngs.actual, 'base64'),
    { overlayPath, diffPath }
  );

  expect(result.totalPixels).toBe(16);
  expect(result.changedPixels).toBe(4);
  expect(result.changedPixelRatio).toBe(25);
  expect(fs.statSync(overlayPath).size).toBeGreaterThan(0);
  expect(fs.statSync(diffPath).size).toBeGreaterThan(0);
});
