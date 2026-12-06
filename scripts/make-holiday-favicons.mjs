// Builds the holiday tab favicons (not the iPhone home-screen icon) in public/holiday/ by putting the Santa hat
// (public/brand/santa-hat.svg) on the regular apple-touch icon.
// Run: node scripts/make-holiday-favicons.mjs
import { mkdir, readFile } from 'node:fs/promises';
import sharp from 'sharp';

const root = new URL('../public/', import.meta.url);
const out = new URL('holiday/', root);
await mkdir(out, { recursive: true });

const SIZE = 180;
// Shrink the logo a little and drop it down so the hat fits on top.
const LOGO = { size: 148, left: 16, top: 32 };
const HAT = { width: 100, left: 52, top: -8, angle: 12 };

const logo = await sharp(new URL('apple-touch-icon.png', root).pathname)
  .resize(LOGO.size, LOGO.size)
  .toBuffer();

const hatSvg = await readFile(new URL('brand/santa-hat.svg', root));
const hat = await sharp(hatSvg, { density: 600 })
  .resize({ width: HAT.width })
  .rotate(HAT.angle, { background: { r: 0, g: 0, b: 0, alpha: 0 } })
  .png()
  .toBuffer();

const master = await sharp({
  create: {
    width: SIZE,
    height: SIZE,
    channels: 4,
    background: { r: 0, g: 0, b: 0, alpha: 0 },
  },
})
  .composite([
    { input: logo, left: LOGO.left, top: LOGO.top },
    { input: hat, left: HAT.left, top: HAT.top },
  ])
  .png()
  .toBuffer();

for (const [name, size] of [
  ['favicon-32x32.png', 32],
  ['favicon-16x16.png', 16],
]) {
  await sharp(master).resize(size, size).png().toFile(new URL(name, out).pathname);
  console.log(`wrote public/holiday/${name}`);
}
