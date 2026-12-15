const fs = require('node:fs');
const path = require('node:path');

async function comparePngBuffers(page, baselineBuffer, actualBuffer, options = {}) {
  const {
    overlayPath,
    diffPath,
    channelThreshold = 24
  } = options;
  if (!Buffer.isBuffer(baselineBuffer) || !Buffer.isBuffer(actualBuffer)) {
    throw new TypeError('baselineBuffer and actualBuffer must be Buffers');
  }

  const result = await page.evaluate(async ({ baselineBase64, actualBase64, channelThreshold }) => {
    const decode = async base64 => {
      const binary = atob(base64);
      const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
      return createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    };
    const [baseline, actual] = await Promise.all([
      decode(baselineBase64),
      decode(actualBase64)
    ]);
    if (baseline.width !== actual.width || baseline.height !== actual.height) {
      throw new Error('Screenshot dimensions differ: baseline ' +
        baseline.width + 'x' + baseline.height + ', actual ' +
        actual.width + 'x' + actual.height);
    }

    const canvas = document.createElement('canvas');
    canvas.width = baseline.width;
    canvas.height = baseline.height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(baseline, 0, 0);
    const before = context.getImageData(0, 0, canvas.width, canvas.height);
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(actual, 0, 0);
    const after = context.getImageData(0, 0, canvas.width, canvas.height);
    const overlay = context.createImageData(canvas.width, canvas.height);
    const diff = context.createImageData(canvas.width, canvas.height);
    let changedPixels = 0;

    for (let i = 0; i < before.data.length; i += 4) {
      const delta = Math.max(
        Math.abs(before.data[i] - after.data[i]),
        Math.abs(before.data[i + 1] - after.data[i + 1]),
        Math.abs(before.data[i + 2] - after.data[i + 2])
      );
      const changed = delta > channelThreshold;
      if (changed) changedPixels += 1;

      for (let channel = 0; channel < 3; channel += 1) {
        overlay.data[i + channel] = Math.round(
          (before.data[i + channel] + after.data[i + channel]) / 2
        );
      }
      overlay.data[i + 3] = 255;

      if (changed) {
        diff.data[i] = 255;
        diff.data[i + 1] = 0;
        diff.data[i + 2] = 0;
        diff.data[i + 3] = 220;
      } else {
        diff.data[i] = after.data[i];
        diff.data[i + 1] = after.data[i + 1];
        diff.data[i + 2] = after.data[i + 2];
        diff.data[i + 3] = 255;
      }
    }

    context.putImageData(overlay, 0, 0);
    const overlayDataUrl = canvas.toDataURL('image/png');
    context.putImageData(diff, 0, 0);
    const diffDataUrl = canvas.toDataURL('image/png');
    const totalPixels = canvas.width * canvas.height;
    return {
      width: canvas.width,
      height: canvas.height,
      totalPixels,
      changedPixels,
      changedPixelRatio: Number((changedPixels / totalPixels * 100).toFixed(4)),
      channelThreshold,
      overlayDataUrl,
      diffDataUrl
    };
  }, {
    baselineBase64: baselineBuffer.toString('base64'),
    actualBase64: actualBuffer.toString('base64'),
    channelThreshold
  });

  for (const [filePath, dataUrl] of [[overlayPath, result.overlayDataUrl], [diffPath, result.diffDataUrl]]) {
    if (!filePath) continue;
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, Buffer.from(dataUrl.split(',')[1], 'base64'));
  }
  delete result.overlayDataUrl;
  delete result.diffDataUrl;
  return result;
}

module.exports = { comparePngBuffers };
