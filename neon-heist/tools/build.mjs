// 把 src/ 中的模板与分段脚本合并成仓库根目录下的单文件游戏。
// 用法：node tools/build.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const templatePath = path.join(root, 'src', 'template.html');
const srcDir = path.join(root, 'src');
const outPath = path.join(root, 'neon-heist.html');

const files = fs.readdirSync(srcDir).filter(f => /^\d\d-.*\.js$/.test(f)).sort();
if (files.length === 0) throw new Error('src/ 下没有找到脚本分段');

const parts = files.map(f => fs.readFileSync(path.join(srcDir, f), 'utf8'));
const script = `(function () {\n'use strict';\n\n${parts.join('\n\n')}\n\n})();\n`;
const template = fs.readFileSync(templatePath, 'utf8');
if (!template.includes('/*__GAME_SCRIPT__*/')) throw new Error('template.html 中缺少 /*__GAME_SCRIPT__*/ 占位符');

const html = template.replace('/*__GAME_SCRIPT__*/', () => script);
fs.writeFileSync(outPath, html, 'utf8');
console.log(`built ${outPath}  (${files.length} src parts, ${Buffer.byteLength(html, 'utf8')} bytes)`);
