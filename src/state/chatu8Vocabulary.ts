import AES from 'crypto-js/aes.js';
import Utf8 from 'crypto-js/enc-utf8.js';
import type { VocabularyTag } from './tagVocabulary';

// This is the public format identifier used by the original vocabulary reader.
// It is unrelated to any user, account, or API credential.
const FORMAT_PASSWORD = "a-very-secret-key-that-is-not-so-secret";

export function parseChatu8Pack(text: string): VocabularyTag[] {
  const data = JSON.parse(text.trim().startsWith('{') || text.trim().startsWith('[')
    ? text : AES.decrypt(text.trim(), FORMAT_PASSWORD).toString(Utf8));
  const rows = data?.tag_tags ?? data?.danbooru_tag ?? data;
  if (!Array.isArray(rows)) throw new Error('智绘姬词库格式不正确');
  const result: VocabularyTag[] = [];
  for (const row of rows) {
    const name = typeof row === 'string' ? row : row?.text ?? row?.tag ?? row?.name;
    const translation = row?.desc ?? row?.translate ?? row?.translation ?? '';
    if (typeof name !== 'string' || !name.trim() || typeof translation !== 'string') continue;
    result.push({
      name: name.trim(),
      translation: translation.trim(),
      hot: data?.tag_tags ? -1 : typeof row?.hot === 'number' ? row.hot : 0,
    });
  }
  if (!result.length) throw new Error('智绘姬词库没有可读取的词条');
  return result;
}

export async function fetchChatu8Pack(revision: string, file: string): Promise<VocabularyTag[]> {
  const sources = [
    `https://raw.githubusercontent.com/damoshen123/st-chatu8/${revision}/tagData/${file}`,
    `https://cdn.jsdelivr.net/gh/damoshen123/st-chatu8@${revision}/tagData/${file}`,
  ];
  for (const url of sources) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(12_000), credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (!response.ok) continue;
      return parseChatu8Pack(await response.text());
    } catch { /* Try the other public host for the same pinned source file. */ }
  }
  throw new Error(`无法加载智绘姬词库 ${file}`);
}
