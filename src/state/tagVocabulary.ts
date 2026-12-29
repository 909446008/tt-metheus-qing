import { computed, shallowRef } from 'vue';
import bodyTerms from './bodyVocabulary.json';

export interface VocabularyTag { name: string; translation: string; hot?: number }

const normalize = (value: string) => value.trim().toLowerCase();
const canonical = (value: string) => normalize(value).replace(/_/g,' ').replace(/\s+/g,' ');
const bodyLabels: VocabularyTag[] = [...bodyTerms,
  { name: 'curvy', translation: '曲线明显／曲线美' },
  { name: 'petite', translation: '娇小' },
  { name: 'toned', translation: '肌肉线条紧实' },
  { name: 'narrow waist', translation: '细腰／窄腰／腰细' },
  { name: 'wide hips', translation: '宽臀／胯宽／髋部宽' },
  { name: 'broad shoulders', translation: '宽肩／肩宽／宽肩膀' },
  { name: 'long legs', translation: '长腿／腿长' },
  { name: 'slim legs', translation: '细腿／腿部纤细' },
  { name: 'tsurime', translation: '上挑眼／吊眼／眼尾上挑' },
  { name: 'tareme', translation: '下垂眼／眼尾下垂' },
  { name: 'amber eyes', translation: '琥珀色眼睛／琥珀色瞳孔' },
  { name: 'oval face', translation: '鹅蛋脸／椭圆脸' },
  { name: 'straight nose', translation: '直鼻梁／挺直鼻梁' },
  { name: 'long-sleeved shirt', translation: '长袖衬衫' },
  { name: 'tall boots', translation: '长靴' },
  { name: 'knee-high boots', translation: '及膝长靴／到膝盖的靴子' },
  { name: 'sweatpants', translation: '运动裤／卫裤' },
  { name: 'track pants', translation: '运动裤／田径裤' },
];
const manual = shallowRef<VocabularyTag[]>([]);
const reference = shallowRef<VocabularyTag[]>([]);
const bundled = shallowRef<VocabularyTag[]>([]);
const official = shallowRef<VocabularyTag[]>([]);
const CHATU8_REVISION = 'e339db9545283e60c250f5875d0fb2defa9cfd39';
const officialKey = `chatu8-official:${CHATU8_REVISION}:`;
const officialFiles = ['tags.json', 'danbooru_001.json', 'tag_NSFW001.json',
  ...Array.from({ length: 24 }, (_, index) => `danbooru_${String(index + 2).padStart(3, '0')}.json`)];
const officialPacks = new Map<string, VocabularyTag[]>();
const officialPhase = shallowRef<'idle' | 'loading' | 'ready' | 'failed'>('idle');
let officialLoad: Promise<void> | undefined;
export const chatu8VocabularyStatus = computed(() => ({
  phase: officialPhase.value,
  packs: officialFiles.filter(file => officialPacks.has(file)).length,
  total: officialFiles.length,
  rows: official.value.length,
}));
let bundledLoad: Promise<void> | undefined;
let local: Promise<IDBDatabase> | undefined;
let loaded: Promise<void> | undefined;

function localStore(): Promise<IDBDatabase> {
  local ??= new Promise<IDBDatabase>((resolve,reject) => {
    const request = indexedDB.open('baibai_image_vocabulary',1);
    request.onupgradeneeded = () => request.result.createObjectStore('lists');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('词库正在被其他页面更新'));
  }).catch(error => { local = undefined; throw error; });
  return local;
}

export function parseVocabulary(data: unknown): VocabularyTag[] {
  if (!Array.isArray(data)) throw new Error('词库须为智绘姬的自定义词条 JSON 数组');
  const rows = data.flatMap(item => {
    if (!item || typeof item.name !== 'string' || !item.name.trim() || item.name.length > 240 ||
        typeof item.translation !== 'string' || item.translation.length > 360) return [];
    return [{name:item.name.trim(),translation:item.translation.trim(),...(typeof item.hot === 'number' ? {hot:item.hot} : {})}];
  });
  if (!rows.length) throw new Error('没有可读的词条');
  return rows;
}

function loadLocalVocabulary(): Promise<void> {
  loaded ??= (async () => {
    const db = await localStore();
    await new Promise<void>((resolve,reject) => {
      const read = db.transaction('lists').objectStore('lists').getAll();
      read.onsuccess = () => {
        for (const list of read.result) {
          if (list.source === 'manual') manual.value = list.rows;
          if (list.source === 'chatu8') reference.value = list.rows;
          if (typeof list.source === 'string' && list.source.startsWith(officialKey) && Array.isArray(list.rows) && list.rows.length) {
            officialPacks.set(list.source.slice(officialKey.length), list.rows);
          }
        }
        publishOfficialVocabulary();
        resolve();
      };
      read.onerror = () => reject(read.error);
    });
  })().catch(error => { loaded = undefined; throw error; });
  return loaded;
}

export async function loadTagVocabulary(): Promise<void> {
  bundledLoad ??= import('./danbooruVocabulary.json').then(({ default: data }) => {
    bundled.value = (data.rows as [string, string, number][]).map(([name, translation, hot]) => ({ name, translation, hot }));
  }).catch(error => { bundledLoad = undefined; throw error; });
  await Promise.allSettled([bundledLoad, loadLocalVocabulary()]);
}

async function writeList(source: string, rows: VocabularyTag[]): Promise<void> {
  const db = await localStore();
  await new Promise<void>((resolve,reject) => {
    const tx = db.transaction('lists','readwrite');
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
    tx.objectStore('lists').put({source,rows},source);
  });
}

function publishOfficialVocabulary() {
  official.value = officialFiles.flatMap(file => officialPacks.get(file) ?? []);
}

/** First lookup starts a background download. Regular prompt generation reads only local rows. */
export function loadOfficialChatu8Vocabulary(retry = false): Promise<void> {
  if (officialLoad) return officialLoad;
  if (officialPhase.value === 'ready' || officialPhase.value === 'failed' && !retry) return Promise.resolve();
  officialPhase.value = 'loading';
  officialLoad = (async () => {
    await loadLocalVocabulary().catch(() => {});
    const missing = officialFiles.filter(file => !officialPacks.has(file));
    if (!missing.length) return;
    const { fetchChatu8Pack } = await import('./chatu8Vocabulary');
    for (let offset = 0; offset < missing.length; offset += 3) {
      const results = await Promise.allSettled(missing.slice(offset, offset + 3).map(async file => {
        const rows = await fetchChatu8Pack(CHATU8_REVISION, file);
        officialPacks.set(file, rows);
        await writeList(officialKey + file, rows).catch(() => {});
      }));
      publishOfficialVocabulary();
      // If both public hosts are out of reach, leave the rest for an explicit retry.
      if (results.every(result => result.status === 'rejected')) break;
    }
  })().catch(() => {}).finally(() => {
    officialPhase.value = officialFiles.every(file => officialPacks.has(file)) ? 'ready' : 'failed';
    officialLoad = undefined;
  });
  return officialLoad;
}

export async function importTagVocabulary(data: unknown): Promise<number> {
  const entries = parseVocabulary(data);
  await loadLocalVocabulary();
  const db = await localStore();
  return new Promise((resolve,reject) => {
    const tx = db.transaction('lists','readwrite');
    const store = tx.objectStore('lists');
    const current = store.get('manual');
    let rows: VocabularyTag[] = [], added = 0;
    current.onsuccess = () => {
      const merged = new Map<string,VocabularyTag>((current.result?.rows ?? []).map((tag: VocabularyTag) => [canonical(tag.name),tag]));
      const before = merged.size;
      for (const entry of entries) if (!merged.has(canonical(entry.name))) merged.set(canonical(entry.name),entry);
      rows = [...merged.values()];
      added = rows.length-before;
      store.put({source:'manual',rows},'manual');
    };
    tx.oncomplete = () => { manual.value = rows; resolve(added); };
    tx.onabort = () => reject(tx.error);
  });
}

export interface VocabularyEntry extends VocabularyTag {
  aliases: string[];
}

function vocabularyIndex(rows: readonly VocabularyTag[]) {
  const byName = new Map<string,{ row: VocabularyTag; spelling: string; translations: Map<string, string> }>();
  for (const row of rows) {
    const spelling = canonical(row.name);
    const entry = byName.get(spelling) ?? {row,spelling,translations:new Map<string, string>()};
    for (const variant of row.translation.split('／').map(value => value.trim()).filter(Boolean)) {
      entry.translations.set(normalize(variant), variant);
    }
    byName.set(spelling,entry);
  }
  const rank = (tag: VocabularyTag) => tag.hot === -1 ? Number.MAX_SAFE_INTEGER : tag.hot ?? 0;
  return [...byName.values()].sort((a,b) => rank(b.row) - rank(a.row) || a.row.name.localeCompare(b.row.name))
    .map(({row,spelling,translations}) => ({row: { ...row, aliases: [...translations.values()] }, spelling, translations: [...translations.keys()]}));
}

export type VocabularyPreference = (englishTag: string) => boolean;

// In an anatomy field, measurements and shapes come ahead of actions and camera tags.
const formWords = '(?:(?:small|medium|large|big|huge|gigantic|enormous|wide|broad|narrow|round|flat|full|plump|toned|shapely|sagging|natural|bubble) )*';
const chestForm = new RegExp(`^${formWords}(?:breasts?|bust)$`);
const hipForm = new RegExp(`^${formWords}(?:hips?|ass|butt(?:ocks)?|glutes?)$`);
export const appearanceVocabularyPreferences: Partial<Record<string, VocabularyPreference>> = {
  chest: tag => chestForm.test(tag),
  hips: tag => hipForm.test(tag),
};

function queryVocabulary(index: ReturnType<typeof vocabularyIndex>, query: string, prefix: boolean,
  limit: number, prefer?: VocabularyPreference): VocabularyEntry[] {
  const needle = canonical(query);
  if (!needle || limit < 1) return [];
  const match = prefix ? (text: string) => text.startsWith(needle) : (text: string) => text.includes(needle);
  const english = /^[a-z][a-z0-9 '-]*$/.test(needle);
  const exact: VocabularyEntry[] = [];
  const preferred: { row: VocabularyEntry; length: number }[] = [];
  const leading: VocabularyEntry[] = [];
  const partial: VocabularyEntry[] = [];
  for (const {row,spelling,translations} of index) {
    if (spelling === needle || translations.includes(needle)) {
      exact.push(row);
      if (exact.length === limit) return exact;
      continue;
    }
    if (match(spelling) || translations.some(match)) {
      if (prefer?.(spelling)) {
        const length = Math.min(...translations.filter(match).map(value => value.length), spelling.length);
        preferred.push({ row, length });
      } else if (english && spelling.startsWith(needle)) {
        if (leading.length < limit) leading.push(row);
      } else if (partial.length < limit) partial.push(row);
    }
  }
  if (needle.length === 1) preferred.sort((a, b) => a.length - b.length);
  return exact.concat(preferred.map(entry => entry.row), leading, partial).slice(0, limit);
}

export function createVocabularySearch(rows: readonly VocabularyTag[]) {
  const index = vocabularyIndex(rows);
  return (query: string, prefix = false, limit = 12) => queryVocabulary(index, query, prefix, limit);
}

export type VocabularySource = 'all' | 'official' | 'bundled' | 'imported';
export const vocabularySources = computed(() => [
  { id: 'all' as const, label: '全部来源' },
  { id: 'official' as const, label: '智绘姬原库' },
  { id: 'bundled' as const, label: '内置词库' },
  ...(manual.value.length || reference.value.length ? [{ id: 'imported' as const, label: '已导入的词库' }] : []),
]);
const indexes = {
  all: computed(() => vocabularyIndex(manual.value.concat(bodyLabels, reference.value, official.value, bundled.value))),
  official: computed(() => vocabularyIndex(official.value)),
  bundled: computed(() => vocabularyIndex(bodyLabels.concat(bundled.value))),
  imported: computed(() => vocabularyIndex(manual.value.concat(reference.value))),
};

export function browseTagVocabulary(source: VocabularySource, query: string, prefix: boolean): VocabularyEntry[] {
  const index = indexes[source].value;
  return query.trim() ? queryVocabulary(index, query, prefix, Infinity) : index.map(entry => entry.row);
}

export function searchTagVocabulary(query: string, prefix = false): VocabularyTag[] {
  return query.trim() ? queryVocabulary(indexes.all.value, query, prefix, 12) : [];
}

export function vocabularyFragment(value: string, cursor: number) {
  const delimiters = /[,，、;；\n]/;
  let start = cursor, end = cursor;
  while (start > 0 && !delimiters.test(value[start - 1])) start--;
  while (end < value.length && !delimiters.test(value[end])) end++;
  while (start < end && /\s/.test(value[start])) start++;
  while (end > start && /\s/.test(value[end - 1])) end--;
  return {start, end, text: value.slice(start, end)};
}

const visualTerm = /\b(?:hair|hairstyle|bangs|braid|ponytail|eyes?|eyelashes|eyebrows?|face|nose|lips?|skin|freckles|dimples?|mole|makeup|lipstick|eyewear|glasses|waist|hips|body|figure|shirt|blouse|dress|skirt|coat|jacket|pants|trousers|sweatpants|leggings|corset|belt|boots|shoes|stockings|tights|gloves|scarf|hat|beanie|collar|sleeves|neckline|suit|cardigan|sweater|vest|leotard|pantyhose|thighhighs|heels|bra|shorts|ribbons?|bun|turtleneck|knit|ribbed|high-waisted)\b/i;
const curatedVisualTags = new Set(bodyLabels.map(row=>canonical(row.name)));
const candidateIndex = computed(() => {
  const aliases = new Map<string, Set<string>>();
  for (const {name,translation} of bodyLabels.concat(manual.value, reference.value, official.value, bundled.value)) {
    const tag = canonical(name);
    if (!(curatedVisualTags.has(tag) || visualTerm.test(tag) || /^(?:tsurime|tareme)$/.test(tag)) || !/^[a-z][a-z0-9 ()'-]{2,55}$/.test(tag)) continue;
    for (const alias of translation.split('／')) {
      const key = alias.trim();
      if (!/^\p{Script=Han}{2,12}$/u.test(key)) continue;
      const suggestions = aliases.get(key) ?? new Set<string>();
      suggestions.add(tag);
      aliases.set(key, suggestions);
    }
  }
  return aliases;
});

export function fieldVocabularyCandidates(value: string, cursor: number, prefer?: VocabularyPreference) {
  const fragment = vocabularyFragment(value,cursor);
  if (!/[a-z\p{Script=Han}]/iu.test(fragment.text) || fragment.text.length > 90) return;
  const search = (query: string) => queryVocabulary(indexes.all.value, query, false, 6, prefer);
  const direct = search(fragment.text);
  if (direct.length) return {...fragment,tags:direct};
  if (!/\p{Script=Han}/u.test(fragment.text)) return;
  const index = candidateIndex.value;
  let best: {start:number;end:number;text:string;distance:number} | undefined;
  for (let i=0; i<fragment.text.length-1; i++) {
    for (let size=Math.min(12,fragment.text.length-i); size>=2; size--) {
      const text = fragment.text.slice(i,i+size);
      if (!index.has(text)) continue;
      const start = fragment.start+i, end = start+size;
      const distance = Math.max(start-cursor,cursor-end,0);
      if (!best || distance < best.distance || distance === best.distance && size > best.text.length) best={start,end,text,distance};
      break;
    }
  }
  return best && {...best,tags:search(best.text)};
}

/** Exact Chinese aliases only. The model decides if each suggestion fits the scene. */
export async function vocabularyPromptHints(text: string): Promise<string> {
  if (!/\p{Script=Han}/u.test(text)) return '';
  await loadTagVocabulary();
  const index = candidateIndex.value;
  const picked = new Map<string,string>();
  let width = 0;
  for (const match of text.slice(0,12_000).matchAll(/\p{Script=Han}+/gu)) {
    const run = match[0];
    for (let i = 0; i < run.length - 1; i++) {
      for (let size = Math.min(12,run.length-i); size >= 2; size--) {
        const term = run.slice(i,i+size), candidates = index.get(term);
        if (!candidates || candidates.size > 3) continue;
        // Do not offer a less specific colour cut out of a compound (米白色 → 白色).
        if (i && /^(?:白|黑|红|橙|黄|绿|蓝|紫|灰|粉|棕)色/.test(term) && /[深浅暗亮淡米乳雪银金天海湖酒粉藏墨灰靛]/.test(run[i-1])) continue;
        const hint = term + '=' + [...candidates].join('/');
        if (!picked.has(term) && width + hint.length <= 270) { picked.set(term,hint); width += hint.length + 2; }
        i += size - 1;
        break;
      }
      if (picked.size >= 10 || width >= 270) break;
    }
    if (picked.size >= 10 || width >= 270) break;
  }
  return picked.size ? '【术语候选】只选含义准确的短Tag，保留原文限定，不照搬近似词。' + [...picked.values()].join('，') : '';
}

// Recognition remains in the existing model call. Only hand-checked
// standalone terms can be changed automatically. Search hits never drive replacement.
const automaticAliases = new Map<string,Set<string>>();
for (const row of bodyLabels) for (const term of [row.name,...row.translation.split('／')]) {
  const word = canonical(term);
  const candidates = automaticAliases.get(word) ?? new Set<string>();
  candidates.add(row.name); automaticAliases.set(word,candidates);
}

export function normalizeVocabularyTags(text: string): string {
  const boundary = text.search(/\n\s*Text:/i);
  const visual = boundary < 0 ? text : text.slice(0,boundary);
  const dialogue = boundary < 0 ? '' : text.slice(boundary);
  if (/::|[{}\[\]]/.test(visual)) return text;
  return visual.split(/([,;，；\n])/).map((piece,index) => {
    if (index % 2 || !piece.trim()) return piece;
    const choices = automaticAliases.get(canonical(piece));
    if (choices?.size !== 1) return piece;
    return piece.replace(piece.trim(),[...choices][0]);
  }).join('')+dialogue;
}

export function applyVisualTranslations(text: string, translations?: Record<string,string>): string {
  if (!/\p{Script=Han}/u.test(text)) return text;
  const boundary = text.search(/\n\s*Text:/i);
  const visual = boundary < 0 ? text : text.slice(0,boundary);
  const dialogue = boundary < 0 ? '' : text.slice(boundary);
  const pieces = visual.split(/([,，、;；\n{}\[\]]|-?\d+(?:\.\d+)?::|::)/);
  const whole = visual.trim();
  if (translations && Object.hasOwn(translations,whole)) return visual.replace(whole,()=>translations[whole])+dialogue;
  return pieces.map((part,index) => {
    if (index % 2 || !/\p{Script=Han}/u.test(part)) return part;
    const key = part.trim();
    return translations && Object.hasOwn(translations,key) ? part.replace(key,()=>translations[key]) : normalizeVocabularyTags(part);
  }).join('')+dialogue;
}
