import { recordStreamDiagnostic } from '@/autoTag/diagnostics';
import { FORBIDDEN_SUBTAG } from '@/st/imageTagRegex';

const garmentTypes = [
  ['上身内衣', /\b(?:dudou|chest wrap|bra|bralette|brassiere)\b/i],
  ['下身内裤', /\b(?:panties|underpants|underwear bottoms|boxer briefs|briefs|boxers|bikini bottoms)\b/i],
  ['连身', /\b(?:dress|sundress|nightgown|nightdress|kimono|yukata|gown|bodysuit|bodystocking|leotard|jumpsuit|romper|onesie|catsuit|overalls|robe|qipao|cheongsam|swimsuit)\b/i],
  ['外搭', /\b(?:nightrobe|bathrobe|shawl|raincoat|parka|poncho|shrug|coat|jacket|blazer|cardigan|cape|cloak|windbreaker|overcoat|trenchcoat)\b/i],
  ['下装', /\b(?:skirt|skort|slacks|culottes|joggers|sweatpants|(?:micro-?)?miniskirt|pants|trousers|leggings|jeans|shorts)\b/i],
  ['上装', /\b(?:shirt|sweatshirt|pullover|tee|blouse|top|turtleneck|sweater|waistcoat|hoodie|vest|camisole|corset|jersey|tunic)\b/i],
  ['袜品', /\b(?:stockings|tights|pantyhose|socks|hosiery)\b/i],
  ['鞋履', /\b(?:boots?|shoes?|heels?|flats|sneakers?|sandals?|loafers?|slippers?)\b/i],
  ['头饰', /\b(?:hat|cap|beret|crown|headband|hairpin|bonnet|veil)\b/i],
  ['颈饰', /\b(?:necklace|choker|necktie|scarf|pendant)\b/i],
  ['手饰', /\b(?:gloves?|mittens?|rings?|bracelets?|bangles?|wristwatch)\b/i],
  ['腰饰', /\b(?:belt|sash|waist chain)\b/i],
] as const;
export type GarmentCategory = typeof garmentTypes[number][0] | '其他配饰' | '待归类';
export const GARMENT_CATEGORIES: readonly GarmentCategory[] = [...garmentTypes.map(([category]) => category), '其他配饰', '待归类'];
const isGarmentCategory = (value: unknown): value is GarmentCategory => GARMENT_CATEGORIES.some(category => category === value);
export const isInnerwear = (category: GarmentCategory) => category === '上身内衣' || category === '下身内裤';
export function garmentCategory(phrase: string): GarmentCategory {
  const base = phrase.trim().replaceAll('_',' ').split(refinementSeparator, 1)[0].split(/\s+(?:with|featuring)\s+/i, 1)[0];
  // Compound modifiers such as low-top and over-the-knee do not name the item.
  if (/\b(?:shoes?|sneakers?|boots?|loafers?|sandals?|slippers?|heels?|flats)\s*$/i.test(base)) return '鞋履';
  if (/\b(?:dress shirt|dress shoes|dress pants|dress trousers|bikini top)\b/i.test(base)) {
    if (/\bshoes\b/i.test(base)) return '鞋履';
    return /\b(?:pants|trousers)\b/i.test(base) ? '下装' : '上装';
  }
  return garmentTypes.find(([, pattern]) => pattern.test(base))?.[0] ?? '其他配饰';
}

/** Recover clear legacy conjunctions without treating an item's design as another garment. */
export function wardrobeParts(text: string): string[] {
  return text.split(/[,;\n]/).flatMap(value => {
    const phrase = value.trim();
    if (!phrase) return [];
    const pieces = phrase.split(/\s+and\s+/i);
    if (pieces.length < 2 || pieces[0].includes(refinementSeparator) || /\s(?:with|featuring)\s/i.test(pieces[0])) return [phrase];
    const categories = pieces.map(garmentCategory);
    return categories.every(category => category !== '其他配饰') ? pieces : [phrase];
  });
}

export function garmentRecords(outfit: string, wear?: WardrobeWear) {
  const phrases = wardrobeParts(outfit);
  const reserved = new Set(phrases.flatMap(phrase => wear?.[key(phrase)]?.id ?? []));
  const assigned = new Set<string>();
  return phrases.map(phrase => {
    const details = wear?.[key(phrase)];
    const category = garmentCategory(phrase);
    const id = details?.id && !assigned.has(details.id) ? details.id : availableWardrobeId(phrase, reserved);
    assigned.add(id);
    reserved.add(id);
    return { phrase, category: details?.slot && details.slot!=='待归类' ? details.slot : (category === '其他配饰' ? '待归类' as const : category),
      id, locked: details?.locked === true };
  });
}

const refinementSeparator = ' — ';
export function wardrobeDescription(phrase: string): string {
  return phrase.replaceAll(refinementSeparator,' featuring ');
}

// Never change stored IDs or the keys of existing wear records.
export const comparableGarment = (s:string) => s.normalize('NFKC').toLowerCase()
  .replace(/[‘’]/g,"'").replace(/[“”]/g,'"').replace(/[‐‑‒–—−_-]/g,' ').replace(/\s+/g,' ').trim();
const key = (text: string) => text.trim().toLowerCase().replace(/\s+/g, ' ');

export type WardrobePatch = Record<string, string | null>;
export type ComicOutfits = Record<string, string | null>;
export interface GarmentWear {
  off?: boolean;
  state?: string | null;
  /** Stable, locally maintained garment metadata. */
  id?: string;
  slot?: GarmentCategory;
  locked?: boolean;
  /** Current fit and persistent physical condition. Legacy saves can use state. */
  fit?: string | null;
  condition?: string | null;
}
export type WardrobeWear = Record<string, GarmentWear>;
export type ComicWear = Record<string, WardrobeWear>;
export type WardrobeEdit = (
  | { kind: 'refine' | 'add'; text: string; quote: string; slot?: GarmentCategory }
  | { kind: 'replace'; from: string[]; text: string; quote: string; slot?: GarmentCategory }
  | { kind: 'remove'; quote: string }) & { sourcePosition?: string; initialOnly?: true };
export type WardrobeEdits = Record<string, WardrobeEdit>;
export interface TimedWardrobeEdit { sourceLine: number; name: string; id: string; edit: WardrobeEdit }
export type WardrobeAliases = Map<string, Map<string, string>>;
const knownId = /^w[a-z0-9]{1,7}$/;
const newId = /^new[1-9]\d{0,2}$/;
export const isWardrobeRef = (id: string): boolean => knownId.test(id) || newId.test(id);

// A category substituted for an operation is ambiguous. Require independent
// evidence in both the garment phrase and the quoted source before recovering.
const garmentEvidence: Partial<Record<GarmentCategory,RegExp>> = {
  上装:/上衣|上装|衬[衣衫]|T恤|体恤|毛衣|背心|卫衣|针织衫|打底衫|内搭|短袖|长袖/i,
  下装:/裙|裤|下装/, 连身:/连衣裙|长裙|礼服|连体|连身|旗袍|浴袍|泳衣/,
  外搭:/外搭|外套|大衣|夹克|风衣|披风|雨衣|校服|开衫|西装/,
  鞋履:/鞋|靴|凉拖/, 袜品:/袜/, 上身内衣:/胸罩|文胸|内衣/, 下身内裤:/内裤/,
  头饰:/发夹|头饰|发饰|帽|发带/, 颈饰:/围巾|项链|领带|颈饰/, 手饰:/手环|手套|手镯|手表|戒指/, 腰饰:/腰带|腰封|腰链/,
};
function initialGarment(kind:string, text:string, quote:string) {
  const category=garmentCategory(text), evidence=garmentEvidence[category];
  if(!evidence || !(evidence.test(quote) || garmentCategory(quote)===category))return false;
  if(/没穿|未穿|不穿|没有穿|并非|准备穿|打算穿|\b(?:not wearing|without|no)\b/i.test(quote))return false;
  return !kind || kind==='新增' || kind==='添加' || isGarmentCategory(kind) ||
    (kind.length<=12 && (evidence.test(kind)||garmentCategory(kind)===category) && !/删除|移除|换|脱|丢弃/.test(kind));
}

// Anchor non-destructive updates to a real paragraph, retaining the exact source
// for timeline replay. Older responses sometimes append an invented clause.
function garmentEvidenceText(kind:string, quote:unknown, position:string, text:unknown, positions?:Record<string,string>) {
  const literal=typeof quote==='string' ? quote.trim() : '';
  if (!positions || (kind!=='add' && kind!=='refine')) return literal;
  if (position) return positions[position]?.trim().slice(0,450) ?? literal;
  if (kind!=='add' || typeof text!=='string' || !literal || literal.length>450) return literal;
  const core=literal.split(/[，,。；;]/,1)[0].trim();
  if(core===literal || core.length<4 || !initialGarment('',text,core)) return literal;
  const lines=Object.values(positions);
  if(lines.some(line=>line.includes(literal))) return literal;
  const hits=lines.filter(line=>line.includes(core));
  return hits.length===1 && initialGarment('',text,hits[0]) ? core : literal;
}

export function parseWardrobeEdits(value: unknown, positions?:Record<string,string>): WardrobeEdits | undefined {
  if (!value || typeof value !== 'object') return;
  const result: WardrobeEdits = Object.create(null);
  const pairs = Array.isArray(value) ? value.slice(0,16).flatMap(item =>
    item && typeof item === 'object' && typeof item.id === 'string' ? [[item.id,item] as const] : [],
  ) : Object.entries(value).slice(0,16);
  const normalized=pairs.map(([id,raw])=>[id.trim().toLowerCase(),raw] as const);
  const duplicates = new Set(normalized.filter(([id],index) => normalized.findIndex(([other]) => other === id) !== index).map(([id]) => id));
  for (const [id, raw] of normalized) {
    if (duplicates.has(id)) continue;
    if (!isWardrobeRef(id) || !raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const { kind:operation, quote:rawQuote, text, from, sourcePosition, slot } = raw as Record<string, unknown>;
    const kind=typeof operation==='string'?operation.trim().toLowerCase():operation==null?'':'invalid';
    const position = typeof sourcePosition === 'string' ? sourcePosition.trim().toUpperCase() : '';
    if (sourcePosition !== undefined && !/^P[1-9]\d*$/.test(position)) continue;
    const quote=garmentEvidenceText(kind,rawQuote,position,text,positions);
    if (!quote || quote.length > 450) continue;
    const evidence = { quote, ...(position ? {sourcePosition:position} : {}) };
    const garment = { ...evidence, ...(isGarmentCategory(slot) ? {slot} : {}) };
    if (kind === 'remove') { result[id] = { kind, ...evidence }; continue; }
    if (typeof text !== 'string' || !text.trim() || text.length > 350 || FORBIDDEN_SUBTAG.test(text)) continue;
    if (kind !== 'refine' && wardrobeParts(oneGarment(text)).length !== 1) continue;
    if(newId.test(id) && from===undefined && !['add','replace','remove','refine'].includes(kind) && initialGarment(kind,text,quote)){
      result[id]={kind:'add',text:text.trim(),...garment,initialOnly:true};
    } else if (kind === 'refine' || kind === 'add' && newId.test(id)) {
      result[id] = { kind, text: text.trim(), ...garment };
    } else if (kind === 'replace' && newId.test(id)) {
      const rawRefs = typeof from === 'string' ? [from] : from;
      const refs = Array.isArray(rawRefs) ? rawRefs.map(ref=>typeof ref==='string'?ref.trim().toLowerCase():ref) : undefined;
      if (Array.isArray(refs) && refs.length && refs.length <= 16 &&
          refs.every(ref => typeof ref === 'string' && isWardrobeRef(ref)) && new Set(refs).size === refs.length) {
        result[id] = { kind, from: refs, text: text.trim(), ...garment };
      }
    }
  }
  if(pairs.length>Object.keys(result).length)recordStreamDiagnostic('stream:wardrobe',{reason:'invalid-edit',phase:'parse'});
  return Object.keys(result).length ? result : undefined;
}

const words = (text: string) => new Set(key(text).match(/[a-z0-9]+/g) ?? []);
const genericGarments = [
  { short: '(?:t[- ]?shirt|tee|shirt|top)', found: /\b(?:t[- ]?shirt|tee|shirt|top|turtleneck)\b/i },
  { short: '(?:pants|trousers|leggings)', found: /\b(?:pants|trousers|leggings)\b/i },
];
function isShorterReference(previous: string, next: string): boolean {
  const existing = words(previous), proposed = words(next);
  if (proposed.size === 0 || proposed.size >= existing.size) return false;
  if ([...proposed].every(word => existing.has(word))) return true;
  return genericGarments.some(({short,found}) => {
    const descriptor = key(next).match(new RegExp(`^(?:([a-z]+) )?${short}$`));
    return descriptor && (!descriptor[1] || existing.has(descriptor[1])) && found.test(previous);
  });
}

// A literal quote validates provenance. Only obvious omissions are blocked
// here, and an explicit change in the quote can override that protection.
const explicitChange = /换(?:上|下|成|掉|过|了|装|衣)|更换|改穿|另[一1]件|swapp?ed|replac(?:e|ed)|chang(?:e|ed) (?:out of|into)|(?:put on|switched to) (?:another|a new)/i;
function confirmsChange(quote: string): boolean {
  return quote.split(/[，。.!?！？;；]/).some(clause => {
    const action = explicitChange.exec(clause);
    return action && !/(?:没(?:有)?|不(?:曾|会)?|未|尚未|did not|didn't|never)\s*$/i.test(clause.slice(0,action.index));
  });
}
function oneGarment(text: string): string {
  return wardrobeParts(text).map(part => part.replace(/^and\s+/i, '').replaceAll(refinementSeparator,' with ')).filter(Boolean).join(' and ');
}

function newGarmentDetails(previous: string, text: string): string {
  const existing = words(previous), base = previous.split(refinementSeparator,1)[0].split(/\s+(?:with|featuring)\s+/i,1)[0].split(/\s+/);
  return [...new Set(wardrobeParts(text).flatMap(part => {
    const extra = part.replace(/^and\s+/i,'').split(/\s+/);
    if (base.length > 1 && extra.length > 2 && key(extra[0]) === key(base[0]) &&
        key(extra.at(-1)!) === key(base.at(-1)!)) {
      extra.shift();
      extra.pop();
    }
    const fragment = extra.join(' ');
    return [...words(fragment)].some(word => !existing.has(word)) ? [fragment] : [];
  }))].join(' and ');
}

export function resolveWardrobeEdits(
  outfit: string | undefined,
  edits: WardrobeEdits | undefined,
  source: string,
  aliases: Map<string, string>,
  locked: boolean,
  positions?: Readonly<Record<string,string>>,
  previousWear?: WardrobeWear,
  allowInitial = outfit === undefined,
) {
  const items = wardrobeParts(outfit ?? '');
  const migrations: [string, string][] = [];
  const discarded = new Set<string>();
  const retired = new Set<string>();
  const preserved = new Set<string>();
  const metadata: WardrobeWear = Object.create(null);
  const evidence = source.replace(/\s+/g, ' ');
  let changed = false, incomplete = false;
  const find = (ref: string) => {
    const alias = aliases.get(ref);
    if (alias && items.includes(alias)) return alias;
    const records = garmentRecords(items.join('; '), {...previousWear,...metadata});
    const exact = records.find(item=>item.id === ref);
    if (exact) return exact.phrase;
    const hits = records.filter(item=>hashWardrobePhrase(item.phrase) === ref).map(item=>item.phrase);
    return hits.length === 1 ? hits[0] : undefined;
  };
  for (const [id, edit] of Object.entries(edits ?? {})) {
    // Replaying a page or repeating its terminal delta must not add a second copy.
    const quoted = edit.sourcePosition ? positions?.[edit.sourcePosition]?.replace(/\s+/g,' ') : evidence;
    if(edit.initialOnly && !allowInitial && !find(id)){
      recordStreamDiagnostic('stream:wardrobe',{reason:'existing-outfit',phase:'recover'});
      incomplete=true;
      continue;
    }
    if (locked || (!quoted || !comparableGarment(quoted).includes(comparableGarment(edit.quote)))) {
      if (edit.kind === 'replace' && !locked) for (const ref of edit.from) preserved.add(ref);
      if(!locked)recordStreamDiagnostic('stream:wardrobe',{reason:'quote-mismatch',phase:'resolve'});
      incomplete ||= !locked;
      continue;
    }
    const existingRef = find(id);
    if ((edit.kind === 'add' || edit.kind === 'replace') && existingRef) {
      if (key(existingRef) !== key(oneGarment(edit.text))) incomplete = true;
      continue;
    }
    if (edit.kind === 'refine') {
      const old = existingRef;
      if (!old) { incomplete = true; continue; }
      if (previousWear?.[key(old)]?.locked || metadata[key(old)]?.locked) continue;
      const added = newGarmentDetails(old,edit.text);
      if (!added) continue;
      const updated = old + (old.includes(refinementSeparator) ? ' and ' : refinementSeparator) + added.replaceAll(refinementSeparator,' and ');
      items[items.indexOf(old)] = updated;
      for (const [ref, item] of aliases) if (item === old) aliases.set(ref, updated);
      aliases.set(id, updated);
      migrations.push([old, updated]);
      if (metadata[key(old)] || previousWear?.[key(old)]?.id) metadata[key(updated)] = metadata[key(old)] ?? previousWear![key(old)];
      changed = true;
      continue;
    }
    const from = edit.kind === 'replace' ? edit.from : edit.kind === 'remove' ? [id] : [];
    const replaced = from.map(find);
    if (replaced.some(item => item === undefined) || new Set(replaced).size !== replaced.length) {
      if (edit.kind === 'replace') for (const ref of edit.from) preserved.add(ref);
      incomplete = true;
      continue;
    }
    const previous = replaced as string[];
    if (previous.some(item => previousWear?.[key(item)]?.locked || metadata[key(item)]?.locked)) {
      if (edit.kind === 'replace') for (const ref of edit.from) preserved.add(ref);
      continue;
    }
    const next = edit.kind === 'remove' ? '' : oneGarment(edit.text);
    if (edit.kind === 'replace' && previous.length === 1 && isShorterReference(previous[0],next) && !confirmsChange(edit.quote)) {
      aliases.set(id, previous[0]);
      discarded.add(id);
      preserved.add(edit.from[0]);
      incomplete = true;
      continue;
    }
    const same=next && items.find(item=>comparableGarment(item)===comparableGarment(next)&&!previous.includes(item));
    if(same && edit.kind==='add'){aliases.set(id,same);continue}
    if (same) {
      incomplete = true;
      continue;
    }
    const at = previous.length ? Math.min(...previous.map(item => items.indexOf(item))) : items.length;
    for (const item of previous) {
      items.splice(items.indexOf(item),1);
      retired.add(key(item));
    }
    if (next) {
      const assigned = new Set(garmentRecords(items.join('; '), {...previousWear,...metadata}).map(item=>item.id));
      const idForNext = availableWardrobeId(next, assigned);
      items.splice(at,0,next); aliases.set(id,next);
      if(edit.initialOnly)recordStreamDiagnostic('stream:wardrobe',{phase:'recover',reason:'initial-item',ok:true});
      if (edit.kind !== 'remove' && (edit.slot || idForNext !== wardrobeId(next))) {
        const recognized = garmentCategory(next);
        metadata[key(next)] = { id: idForNext, slot: recognized === '其他配饰' ? edit.slot : recognized };
      }
    }
    changed = true;
  }
  const final = changed ? items.join(', ') : outfit;
  return {
    outfit: final, changed, incomplete, migrations,
    visible(refs: string[]): string | undefined {
      const selected = refs.map(find).filter((item): item is string => item !== undefined);
      return refs.length && !selected.length ? undefined : selected.join(', ');
    },
    wear(wear?: WardrobeWear, prior?: WardrobeWear): WardrobeWear {
      const mapped = Object.fromEntries(Object.entries(wear ?? {}).flatMap(([ref, value]) => {
        const target = isWardrobeRef(ref) ? find(ref) : undefined;
        if (preserved.has(ref) && value.off === true) {
          const { off: _off, ...rest } = value;
          return Object.keys(rest).length ? [[key(target ?? ref),rest]] : [];
        }
        return discarded.has(ref) || isWardrobeRef(ref) && !target ? [] : [[key(target ?? ref), value]];
      }));
      const transferred: WardrobeWear = Object.create(null);
      const original = matchWardrobeWear(outfit ?? '', prior);
      for (const item of retired) {
        delete original[item];
      }
      for (const [old, next] of migrations) {
        const state = transferred[key(old)] ?? original[key(old)];
        delete transferred[key(old)];
        if (state) transferred[key(next)] = state;
      }
      for (const item of retired) transferred[item] = NORMAL_WEAR;
      const effective = mergeWardrobeWear(prior, metadata);
      const updated = mergeWardrobeWear(
        matchWardrobeWear(final ?? '', transferred, false, effective),
        matchWardrobeWear(final ?? '', metadata, false, effective),
      );
      return mergeWardrobeWear(updated, matchWardrobeWear(final ?? '', mapped, true, effective));
    },
    recognizesWear(wear?: WardrobeWear): boolean {
      return Object.entries(wear ?? {}).every(([ref,value]) =>
        !!find(ref) || [...retired].some(item => item === ref || wardrobeId(item) === ref) ||
        Object.keys(matchWardrobeWear(final ?? '', {[ref]:value}, true, previousWear)).length > 0,
      );
    },
  };
}
export const NORMAL_WEAR: GarmentWear = { off: false, state: null };

export function garmentState(wear?: GarmentWear): string {
  return wear?.state !== undefined ? wear.state ?? '' : [wear?.fit, wear?.condition].filter(Boolean).join(', ');
}

/** Model replies refer to a wardrobe ID or an exact phrase for a new garment. */
export function parseWardrobeWear(value: unknown, stored = false): WardrobeWear | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const wear: WardrobeWear = Object.create(null);
  for (const [phrase, raw] of Object.entries(value).slice(0, stored ? undefined : 16)) {
    const item = key(phrase);
    if (!item || invalidWearText(item) || wardrobeParts(item).length !== 1) continue;
    if (raw === null) {
      wear[item] = NORMAL_WEAR;
      continue;
    }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const fields = raw as GarmentWear;
    const state: GarmentWear = {};
    if (typeof fields.off === 'boolean') state.off = fields.off;
    if (stored) {
      if (typeof fields.id === 'string' && knownId.test(fields.id)) state.id = fields.id;
      if (isGarmentCategory(fields.slot)) state.slot = fields.slot;
      if (typeof fields.locked === 'boolean') state.locked = fields.locked;
    }
    for (const field of ['state', 'fit', 'condition'] as const) {
      const text = fields[field];
      if (text === null) state[field] = null;
      else if (typeof text === 'string' && text.trim() && !invalidWearText(text)) {
        state[field] = text.trim();
      }
    }
    if (Object.keys(state).length) wear[item] = state;
  }
  return Object.keys(wear).length ? wear : undefined;
}

function invalidWearText(text: string): boolean {
  return text.length > 240 || /[<>@\r\n]/.test(text);
}

function hashWardrobePhrase(phrase: string): string {
  let hash=2166136261;
  for(const char of key(phrase))hash=Math.imul(hash^char.codePointAt(0)!,16777619);
  return 'w'+(hash>>>0).toString(36);
}

/** Refinement appends a detail clause after the original, distinct garment phrase. */
export const wardrobeId = (phrase: string): string => hashWardrobePhrase(phrase.split(refinementSeparator, 1)[0]);

export function availableWardrobeId(phrase: string, reserved: ReadonlySet<string>): string {
  let id = wardrobeId(phrase);
  for (let index = 1; reserved.has(id); index++) id = hashWardrobePhrase(phrase + '#' + index);
  return id;
}

export function mergeWardrobeWear(previous?: WardrobeWear, change?: WardrobeWear): WardrobeWear {
  const merged = Object.assign(Object.create(null) as WardrobeWear, previous);
  for (const [item, state] of Object.entries(change ?? {})) {
    const next = { ...merged[item], ...state };
    if (state.state !== undefined) {
      delete next.fit;
      delete next.condition;
    } else if (state.fit !== undefined || state.condition !== undefined) {
      delete next.state;
    }
    if (state.off === true && next.fit !== undefined) {
      next.fit = null;
    }
    merged[item] = next;
  }
  return merged;
}

/** Resolve IDs at the boundary; the archive retains the canonical garment phrase. */
export function matchWardrobeWear(outfit: string, wear?: WardrobeWear, allowUniqueAlias = false, metadata = wear): WardrobeWear {
  const records = garmentRecords(outfit, metadata);
  const items = records.map(item => key(item.phrase));
  return Object.fromEntries(Object.entries(wear ?? {}).flatMap(([ref,state]) => {
    const exact = records.find(item => item.id === ref);
    const matches = items.includes(ref) ? [ref] : exact ? [key(exact.phrase)] : records
      .filter(item => hashWardrobePhrase(item.phrase) === ref).map(item => key(item.phrase));
    if (!matches.length && allowUniqueAlias && /^(?:coat|jacket|blazer|shirt|blouse|sweater|cardigan|hoodie|vest|dress|skirt|pants|trousers|jeans|shorts|cape|scarf)$/.test(ref)) {
      // A bare garment type can only identify one unmistakable item in this person's outfit.
      const noun = new RegExp(`\\b${ref}$`);
      matches.push(...items.filter(item => noun.test(item.split(/ with | featuring /,1)[0])));
      if (matches.length === 1 && (Object.hasOwn(wear ?? {},matches[0]) || Object.hasOwn(wear ?? {},wardrobeId(matches[0])))) return [];
    }
    return matches.length===1?[[matches[0],state]]:[];
  }));
}

export function activeWardrobeWear(wear?: WardrobeWear): WardrobeWear {
  return Object.fromEntries(Object.entries(wear ?? {}).flatMap(([item, state]) => {
    const text = garmentState(state);
    const active = { ...(state.off ? { off: true } : {}),
      ...(state.state !== undefined && text ? { state: text } : {}),
      ...(!state.off && state.fit ? { fit: state.fit } : {}), ...(state.condition ? { condition: state.condition } : {}) };
    return Object.keys(active).length ? [[item, active]] : [];
  }));
}

/** A rejected replacement cannot safely apply its companion removal. */
export function withoutWearRemovals(wear: WardrobeWear): WardrobeWear {
  return Object.fromEntries(Object.entries(wear).flatMap(([item, state]) => {
    if (state.off !== true) return [[item, state]];
    const { off: _, ...remaining } = state;
    return Object.keys(remaining).length ? [[item, remaining]] : [];
  }));
}

export function renderWardrobeWear(outfit: string, wear?: WardrobeWear, visible = outfit, includeState = true): string {
  const states = matchWardrobeWear(outfit, wear);
  const visibleItems = wardrobeParts(visible).map(key);
  return wardrobeParts(outfit).flatMap(item => {
    const state = Object.hasOwn(states, key(item)) ? states[key(item)] : undefined;
    return visibleItems.includes(key(item)) && !state?.off ?
      [[item, includeState ? garmentState(state) : ''].filter(Boolean).join(' ')] : [];
  }).join(', ');
}

export function parseWardrobePatch(value: unknown): WardrobePatch | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const entries = Object.entries(value);
  if (!entries.length || entries.length > 16 || entries.some(([from, to]) =>
    !from.trim() || (to !== null && (typeof to !== 'string' || !to.trim())))) return;
  return Object.fromEntries(entries) as WardrobePatch;
}

/** Exact matching protects the rest of the outfit and rejects stale/ambiguous edits. */
export function patchWardrobe(outfit: string, patch: WardrobePatch): string | undefined {
  const pieces = wardrobeParts(outfit);
  const updates = new Map<number, string | null>();
  for (const [from, to] of Object.entries(patch)) {
    const index = pieces.findIndex(piece => key(piece) === key(from));
    if (index < 0 || updates.has(index) || pieces.findLastIndex(piece => key(piece) === key(from)) !== index) return;
    updates.set(index, to);
  }
  return pieces.map((piece, index) => updates.has(index) ? updates.get(index) : piece).filter(Boolean).join(', ');
}

/** A panel selects existing facts. A stale selection falls back to normal crop handling. */
export function selectWardrobe(outfit: string, view: string, allowPartial = false): string | undefined {
  const available = wardrobeParts(outfit);
  const selected = new Set(wardrobeParts(view).map(key));
  if (!allowPartial && [...selected].some(part => !available.some(piece => key(piece) === part))) return;
  return available.filter(piece => selected.has(key(piece))).join(', ');
}
