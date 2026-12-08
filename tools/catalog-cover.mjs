// Shared catalog-cover builder: one source JPEG per ISBN in tools/originals/catalog/<isbn>.jpg
// becomes public/images/catalog/<isbn>-{350,525,700}.webp. Aspect ratio preserved, no crop.
// Used by tools/prep-images.mjs (full rebuild) and by catalog-agent (one new cover at a time),
// so both always produce identical output.
import sharp from "sharp";
import { mkdir } from "node:fs/promises";
import path from "node:path";

export const CATALOG_COVER_WIDTHS = [350, 525, 700];
export const CATALOG_DISPLAY_WIDTH = 700;

/** Returns the metadata of the 700px variant (what lib/catalog cover.width/height point at). */
export async function buildCatalogCover(srcPath, isbn, outRoot) {
  const outDir = path.join(outRoot, "catalog");
  await mkdir(outDir, { recursive: true });
  let display = null;
  for (const w of CATALOG_COVER_WIDTHS) {
    const out = path.join(outDir, `${isbn}-${w}.webp`);
    const info = await sharp(srcPath).resize({ width: w }).webp({ quality: 88 }).toFile(out);
    if (w === CATALOG_DISPLAY_WIDTH) display = { width: info.width, height: info.height };
  }
  return { src: `/images/catalog/${isbn}-${CATALOG_DISPLAY_WIDTH}.webp`, ...display };
}
