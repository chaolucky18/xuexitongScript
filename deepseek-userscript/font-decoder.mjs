import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import typr from './vendor/typr.cjs';

const glyphs = JSON.parse(readFileSync(new URL('./vendor/ocs-glyphs.json', import.meta.url), 'utf8'));
const han = /\p{Script=Han}/u;

export function decodeFont(base64, characters) {
    if (typeof base64 !== 'string' || base64.length > 500_000 || !/^[a-z0-9+/]+={0,2}$/i.test(base64) ||
        typeof characters !== 'string' || characters.length > 8_000) {
        throw new Error('字体资源格式无效');
    }
    const bytes = Buffer.from(base64, 'base64');
    if (bytes.length < 12 || bytes.readUInt32BE() !== 0x00010000) throw new Error('暂不支持此题目的字体格式');
    const [font] = typr.parse(bytes);
    if (!font?.cmap) throw new Error('题目字体没有字符映射');
    const mapping = {};
    for (const character of new Set(characters)) {
        if (!han.test(character)) continue;
        const id = typr.U.codeToGlyph(font, character.codePointAt(0));
        if (!id) continue;
        const path = typr.U.glyphToPath(font, id);
        const hash = createHash('md5').update(JSON.stringify(path)).digest('hex').slice(-8);
        if (!Object.hasOwn(glyphs, hash)) throw new Error('题目字体含未识别的字形，已暂停自动作答');
        mapping[character] = String.fromCodePoint(glyphs[hash]);
    }
    if (!Object.keys(mapping).length) throw new Error('未能还原题目字体');
    return mapping;
}
