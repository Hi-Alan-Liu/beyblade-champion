#!/usr/bin/env node
/**
 * build-thumbs.js
 * 由 assets/img/**.png 產生 assets/thumb/**.webp 縮圖，給「選圖庫」的格子用。
 *
 * 為什麼需要這支：
 *   圖庫格子實際只顯示約 100px 寬，但原本直接載入原檔（平均 350px、68 KB）。
 *   上蓋 BX 分頁一開就是 71 張 ≈ 4.6 MB、UX 分頁 86 張 ≈ 5.7 MB，全部 204 張 ≈ 10.7 MB。
 *   做成 160px WebP 後總量降到約 1.95 MB（-82%），開圖庫不再卡。
 *   卡片本身（預覽與匯出）仍用 assets/img 的原檔，畫質不受影響。
 *
 * 設計原則：
 *   - 增量：原檔比縮圖新才重做，平常重跑幾乎瞬間完成。
 *   - 可缺席：縮圖不存在時 db.js 會自動退回原圖，所以 x 專案同步進新零件後
 *     就算忘了跑這支，功能也不會壞，只是那幾張比較肥。
 *
 * 用法：node build-thumbs.js        （或 npm run thumbs）
 *       node build-thumbs.js --force 全部重做
 */
const fs = require("fs");
const path = require("path");

let sharp;
try {
  sharp = require("sharp");
} catch (e) {
  console.error("找不到 sharp。這是建置用套件，執行期不需要：");
  console.error("  npm install");
  process.exit(1);
}

const ROOT = __dirname;
const SRC = path.join(ROOT, "assets", "img");
const OUT = path.join(ROOT, "assets", "thumb");
const MAX_EDGE = 160;        // 格子約 100px 寬，160px 足夠應付 1.5x~2x 螢幕
const FORCE = process.argv.includes("--force");

// 走訪 assets/img，回傳所有 PNG 的相對 posix 路徑（例 "blade/DrSt.png"、"blade/CX/chip/Dr.png"）
function walk(dir, base, acc) {
  base = base || dir; acc = acc || [];
  if (!fs.existsSync(dir)) return acc;
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) walk(full, base, acc);
    else if (/\.png$/i.test(name)) acc.push(path.relative(base, full).split(path.sep).join("/"));
  }
  return acc;
}

async function main() {
  const files = walk(SRC);
  if (!files.length) {
    console.error(`找不到任何 PNG：${SRC}`);
    process.exit(1);
  }
  let made = 0, skipped = 0, srcBytes = 0, outBytes = 0;
  for (const rel of files) {
    const srcPath = path.join(SRC, rel);
    const outPath = path.join(OUT, rel.replace(/\.png$/i, ".webp"));
    const srcStat = fs.statSync(srcPath);
    srcBytes += srcStat.size;
    const outStat = fs.existsSync(outPath) ? fs.statSync(outPath) : null;
    if (!FORCE && outStat && outStat.mtimeMs >= srcStat.mtimeMs) {
      outBytes += outStat.size; skipped++; continue;
    }
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    await sharp(srcPath)
      .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 82, alphaQuality: 90 })   // 零件圖是去背的，必須保留 alpha
      .toFile(outPath);
    outBytes += fs.statSync(outPath).size;
    made++;
  }
  const mb = (b) => (b / 1024 / 1024).toFixed(2);
  console.log(`縮圖完成：新做 ${made} 張、沿用 ${skipped} 張（共 ${files.length} 張）`);
  console.log(`  原圖 ${mb(srcBytes)} MB → 縮圖 ${mb(outBytes)} MB（省 ${Math.round(100 - outBytes / srcBytes * 100)}%）`);
  console.log("提醒：縮圖清單要進 db.bundle.js 才會被用到 → 接著跑 node build-db-bundle.js");
}

main().catch((e) => { console.error(e); process.exit(1); });
