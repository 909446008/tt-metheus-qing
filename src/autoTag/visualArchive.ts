import { recordStreamDiagnostic } from './diagnostics';
import { shallowRef } from 'vue';
import { stripPlanning, maskStreamStorySource, prepareTargetText } from './clean';
import { getContext, isAiStoryMessage, type STMessage } from '@/st/context';
import { applyMessageText, isSameMessage } from '@/st/messageEdit';
import type { CharTagEntry } from '@/state/charTags';
import { comicFixedFields } from '@/comic/characters';
import { activeWardrobeWear, garmentRecords, matchWardrobeWear, mergeWardrobeWear, parseWardrobeEdits, parseWardrobeWear, wardrobeDescription, type ComicOutfits, type ComicWear, type GarmentWear, type WardrobeEdits, type WardrobeWear } from '@/comic/wardrobe';

export const VISUAL_EXTRA = 'bbiVisualArchive';
const VISUAL_CHAT_META = 'bbiVisualLocks';
export const VISUAL_LOOK_FIELDS = ['hair', 'eyes', 'skin', 'body', 'extra', 'makeup'] as const;
export type VisualLookField = typeof VISUAL_LOOK_FIELDS[number];
type VisualTextField = VisualLookField | 'outfit';
export type VisualFields = Partial<Record<VisualTextField, string | null>> & { wear?: WardrobeWear };
export type VisualChanges = Record<string, VisualFields>;
export interface TimedVisualChange { sourceLine: number; quote: string; changes: VisualChanges; order: number }
export type OutfitLocks = Record<string, string>;
export type AppearanceLocks = Record<string, Partial<Record<VisualLookField, string>>>;
type AppearanceLockChanges = Record<string, Partial<Record<VisualLookField, string | null>>>;
interface LockedOutfit { configuration: string; wear: WardrobeWear }
type ItemLockChanges = Record<string, { phrase: string; wear: GarmentWear } | null>;
interface ManualVisualEdit {
  floor: number;
  message?: string;
  previous?: string;
  end?: number;
  prefix?: string;
  changes: VisualChanges;
}
interface VisualChatArchive {
  v: 1;
  outfits?: Record<string, LockedOutfit | null>;
  appearance?: AppearanceLockChanges;
  garments?: Record<string, ItemLockChanges>;
  manualEdits?: ManualVisualEdit[];
}
export const VISUAL_FIELDS = ['outfit', ...VISUAL_LOOK_FIELDS] as const;
export interface VisualState {
  facts: string;
  changes: VisualChanges;
  complete?: false;
  /** Request-only metadata. The comic finalizer consumes it before archiving. */
  wardrobeSource?: string;
  wardrobePositions?: Record<string,string>;
  wardrobeEdits?: Record<string, WardrobeEdits>;
}

export function resolveVisualValue(field: VisualTextField, current?: VisualFields, fixed?: VisualFields): string {
  return current?.[field] ?? fixed?.[field] ?? '';
}

/** Archive metadata is optional. Incomplete metadata must never invalidate an image. */
export function parseVisualState(value: unknown, wardrobeSource?: string, wardrobePositions?: Record<string,string>, strict=false): VisualState | undefined {
  if (!value || typeof value !== 'object') return;
  const state = value as Record<string, unknown>;
  if (!state.changes || typeof state.changes !== 'object' || Array.isArray(state.changes)) return;
  const changes = Object.create(null) as VisualChanges;
  const wardrobeEdits: Record<string,WardrobeEdits> = Object.create(null);
  let valid = true;
  for (const [name, look] of Object.entries(state.changes)) {
    if (!name || !look || typeof look !== 'object' || Array.isArray(look)) { valid = false; continue; }
    const fields: VisualFields = {};
    for (const [key, value] of Object.entries(look)) {
      if (key === 'wardrobeEdits' && wardrobeSource !== undefined) {
        const edits = parseWardrobeEdits(value,strict?undefined:wardrobePositions);
        if (edits) wardrobeEdits[name] = edits;
        else valid = false;
        continue;
      }
      if (key === 'wear') {
        const wear = parseWardrobeWear(value);
        if (wear) fields.wear = wear;
        continue;
      }
      if (!VISUAL_FIELDS.some(field => field === key) || (value !== null && typeof value !== 'string')) { valid = false; continue; }
      fields[key as VisualTextField] = value === null ? null : value.trim();
    }
    if (Object.keys(fields).length) changes[name] = fields;
  }
  const metadata = wardrobeSource === undefined ? {} : { wardrobeSource, wardrobeEdits, ...(wardrobePositions ? {wardrobePositions} : {}) };
  const facts = typeof state.facts === 'string' ? state.facts.trim() : '';
  if (valid && state.complete === true && facts) return { facts, changes, ...metadata };
  if (Object.keys(changes).length || Object.keys(wardrobeEdits).length) return { facts: '', changes, complete: false, ...metadata };
}

export function archivedOutfits(changes?: VisualChanges): ComicOutfits {
  return Object.fromEntries(Object.entries(changes ?? {}).flatMap(([name, fields]) =>
    fields.outfit !== undefined ? [[name, fields.outfit]] : []));
}

export function archivedWear(changes?: VisualChanges): ComicWear {
  return Object.fromEntries(Object.entries(changes ?? {}).flatMap(([name, fields]) =>
    fields.wear ? [[name, fields.wear]] : []));
}

/** Standard and simple analysis only add wardrobe data to their existing prompts. */
export function wardrobeChanges(changes?: VisualChanges): VisualChanges {
  return Object.fromEntries(Object.entries(changes ?? {}).flatMap(([name, { outfit, wear }]) =>
    outfit !== undefined || wear ? [[name, { ...(outfit !== undefined ? { outfit } : {}), ...(wear ? { wear } : {}) }]] : []));
}

/** Legacy hair is only an initial value. A current style replaces it even for global profiles. */
export function withCurrentHair(entries:CharTagEntry[], changes?:VisualChanges, locks?:AppearanceLocks){
  return entries.map(entry=>{
    const hair=locks?.[entry.name]?.hair ?? changes?.[entry.name]?.hair;
    return hair ? {...entry,fields:{...entry.fields,hair}} : entry;
  });
}

export function wardrobeReferences(changes: VisualChanges, entries: readonly CharTagEntry[], text: string, viewer?: string): VisualChanges {
  const known = wardrobeChanges(changes);
  const fixed = Object.fromEntries(entries.flatMap(entry => {
    const legacy = comicFixedFields(entry).outfit;
    return legacy ? [[entry.name,legacy]] : [];
  }));
  const names = [...new Set([...Object.keys(known), ...Object.keys(fixed)])];
  const mentioned = names.filter(name => name === viewer || text.includes(name));
  const selected = mentioned.length || names.length !== 1 ? mentioned : names;
  return Object.fromEntries(selected.map(name => [name, { ...known[name], outfit: known[name]?.outfit ?? fixed[name] }]));
}
export interface VisualPoint extends VisualState { end: number; hash: string }
interface VisualBranch {
  floorWardrobe?: VisualPoint;
  basis: string;
  points: VisualPoint[];
  manual?: { hash: string; end: number; changes: VisualChanges; outfitLocks?: Record<string, string | null>; appearanceLocks?: AppearanceLockChanges };
}
interface VisualReceipt { v: 1; branches: Record<string, VisualBranch> }

const EMPTY_BASIS = 'start';
const EXTRA_TAGS = ['bbi_image', 'summary', 'action', 'UpdateVariable', 'JSONPatch', 'Analysis', 'statusplaceholder', 'CONTEXT_options', 'CONTEXT_conception', 'thought'];
export const visualArchiveRevision = shallowRef(0);
const prepared = new WeakMap<STMessage, { source: string; key: string; text: string; hash: string }>();

export function visualStory(text: string, stripTags: string[]): string {
  const tags = [...new Set([...stripTags, ...EXTRA_TAGS])];
  // Existing archive hashes and offsets include planning blocks. Filter only on model input.
  return prepareTargetText(maskStreamStorySource(text, tags), tags, true).segments.map(s=>s.text).join('\n\n');
}

/** With a one-floor budget, borrow only the preceding AI story for an unrecorded look.
 * Never expand the world-book scan or repeat text already supplied by continuity. */
export function wardrobeHistory(chat:STMessage[], floor:number, tags:string[], count:number,
  scene:string, entries:readonly CharTagEntry[], changes:VisualChanges, pending='') {
  if(count!==1 || pending.trim()) return '';
  const named=entries.filter(entry=>scene.includes(entry.name));
  const missing=named.length ? named.some(entry=>changes[entry.name]?.outfit===undefined && !comicFixedFields(entry).outfit)
    : !Object.keys(archivedOutfits(changes)).length;
  if(!missing) return '';
  const previous=chat.findLast((message,index)=>index<floor && isAiStoryMessage(message));
  const text=previous && stripPlanning(visualStory(previous.mes,tags)).trim();
  return text ? '【上一楼，仅参考明确且仍沿用的穿搭，不在此选图】\n'+text : '';
}

function signature(text: string): string {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return `${text.length}.${(hash >>> 0).toString(36)}`;
}

function preparedStory(message: STMessage, tags: string[], key: string) {
  const previous = prepared.get(message);
  if (previous?.source === message.mes && previous.key === key) return previous;
  const text = visualStory(message.mes, tags);
  const value = { source: message.mes, key, text, hash: signature(text) };
  prepared.set(message, value);
  return value;
}

function activeSwipe(message: STMessage): number | null {
  return Array.isArray(message.swipes) ? message.swipe_id ?? 0 : null;
}

function receipt(extra: STMessage['extra']): VisualReceipt | undefined {
  const value = extra?.[VISUAL_EXTRA] as VisualReceipt | undefined;
  return value?.v === 1 && value.branches && typeof value.branches === 'object' ? value : undefined;
}

function branchOf(message: STMessage): VisualBranch | undefined {
  const swipe = activeSwipe(message);
  return receipt(message.extra)?.branches[String(swipe ?? 0)] ??
    (swipe === null ? undefined : receipt(message.swipe_info?.[swipe]?.extra)?.branches[String(swipe)]);
}

function chatArchive(chat: STMessage[]): VisualChatArchive | undefined {
  const context = getContext();
  if (context?.chat !== chat) return;
  const saved = context.chatMetadata?.[VISUAL_CHAT_META] as VisualChatArchive | undefined;
  return saved?.v === 1 ? saved : undefined;
}

function messageIdentity(message: STMessage | undefined): string | undefined {
  if (!message?.send_date) return;
  return JSON.stringify([message.send_date, message.name, message.is_user]);
}

/** Manual edits belong between messages, even when the host rewrites the reply they followed. */
function manualEditsByBoundary(chat: STMessage[], edits: ManualVisualEdit[] | undefined) {
  const byBoundary = new Map<number, ManualVisualEdit[]>();
  if (!Array.isArray(edits) || !edits.length) return byBoundary;
  const floors = new Map<string, number>();
  for (const [floor, message] of chat.entries()) {
    const identity = messageIdentity(message);
    if (identity) floors.set(identity, floor);
  }
  for (const edit of edits) {
    if (!edit || !Number.isInteger(edit.floor) || edit.floor < 0 || !edit.changes) continue;
    let boundary = edit.floor + 1;
    if (edit.message && messageIdentity(chat[edit.floor]) !== edit.message) {
      const anchor = floors.get(edit.message);
      const previous = edit.previous ? floors.get(edit.previous) : undefined;
      // If the reply was replaced or deleted, keep the edit before the next reply.
      boundary = (anchor ?? previous ?? edit.floor - 1) + 1;
    }
    boundary = Math.min(boundary, chat.length);
    const existing = byBoundary.get(boundary);
    if (existing) existing.push(edit);
    else byBoundary.set(boundary, [edit]);
  }
  return byBoundary;
}

export function mergeVisualChanges(...sources: (VisualChanges | undefined)[]): VisualChanges {
  const merged = Object.create(null) as VisualChanges;
  for (const source of sources) for (const [name, fields] of Object.entries(source ?? {})) {
    const previous = merged[name];
    const next = { ...previous, ...fields };
    if (previous?.wear || fields.wear) {
      const wear = mergeWardrobeWear(previous?.wear, fields.wear);
      next.wear = fields.outfit !== undefined ? matchWardrobeWear(fields.outfit ?? '', wear) : wear;
    }
    merged[name] = next;
  }
  return merged;
}

export function visualPoint(source: string, changes: VisualChanges, facts: string, complete = true): VisualPoint {
  return { end: source.length, hash: signature(source), changes, facts, ...(complete ? {} : { complete: false }) };
}

/** A sparse image list can still update looks without consuming unchecked prose. */
export function visualPointsForImages(
  source: string, tags: string[], images: readonly { sourceLine: number; stateSourceLine?: number; visualState?: VisualState; wardrobePoints?: TimedVisualChange[] }[], covered = true,
  floorEnd?: VisualState,
): VisualPoint[] {
  const lines = source.split(/\r\n|\r|\n/);
  const points = new Map<number, VisualPoint>();
  const stateLine = (image: (typeof images)[number]) => image.stateSourceLine ?? image.sourceLine;
  const records = floorEnd ? [...images, { sourceLine: lines.length - 1, visualState: floorEnd }] : [...images];
  for (const image of records.sort((a, b) => stateLine(a) - stateLine(b))) {
    const state = image.visualState;
    covered &&= !!state && state.complete !== false;
    if (!state) continue;
    const prefix = visualStory(lines.slice(0, stateLine(image) + 1).join('\n'), tags);
    if (!prefix) continue;
    const previous = points.get(prefix.length);
    points.set(prefix.length, visualPoint(prefix, mergeVisualChanges(previous?.changes, state.changes), state.facts, covered));
  }
  return mergeTimedVisualPoints(source,tags,[...points.values()],images.flatMap(image => image.wardrobePoints ?? []));
}

/** A quoted wardrobe edit updates its own position without marking untouched prose as covered. */
export function mergeTimedVisualPoints(source: string, tags: string[], points: VisualPoint[], timed: TimedVisualChange[]): VisualPoint[] {
  if (!timed.length) return points;
  const lines = source.split(/\r\n|\r|\n/);
  const storyLines = prepareTargetText(source,tags).segments;
  const merged = new Map<number,VisualPoint>();
  for (const {sourceLine,quote,changes} of timed.toSorted((a,b)=>a.sourceLine-b.sourceLine||a.order-b.order)) {
    const hits = storyLines.filter(segment=>segment.text.replace(/\s+/g,' ').includes(quote.replace(/\s+/g,' ')));
    const positions = hits.some(segment=>segment.sourceLine===sourceLine) ? [sourceLine] : hits.map(segment=>segment.sourceLine);
    if (positions.length !== 1) continue;
    const prefix = visualStory(lines.slice(0,positions[0]+1).join('\n'),tags);
    if (prefix) merged.set(prefix.length,visualPoint(prefix,mergeVisualChanges(merged.get(prefix.length)?.changes,changes),'',false));
  }
  for (const point of points) {
    const event = merged.get(point.end);
    merged.set(point.end,event ? {...point, changes:mergeVisualChanges(point.changes,event.changes)} : point);
  }
  return [...merged.values()].sort((a,b) => a.end-b.end);
}

/** Replay checked paragraphs and preserve every unchecked gap since tracking began. */
export function readVisualArchive(chat: STMessage[], before: number, tags: string[], through?: number,
  options: { includeLocks?: boolean; includePending?: boolean } = {},
) {
  let basis = EMPTY_BASIS;
  let changes: VisualChanges = {};
  const outfitLocks: OutfitLocks = Object.create(null);
  const appearanceLocks: AppearanceLocks = Object.create(null);
  const savedArchive = chatArchive(chat);
  const savedLocks = options.includeLocks === false ? undefined : savedArchive;
  const manualEdits = manualEditsByBoundary(chat, savedArchive?.manualEdits);
  let facts = '', scene = '';
  let pending: string[] = [];
  let legacy = '';
  let tracked = false;
  const currentPoints: VisualPoint[] = [];
  const sources: Record<string, number> = Object.create(null);
  const key = JSON.stringify([...new Set([...tags, ...EXTRA_TAGS])].sort());
  const appliedOnFloor = new Set<ManualVisualEdit>();
  function applyManualChange(edit: VisualChanges, floor: number) {
    if (!tracked) {
      tracked = true;
      if (legacy && options.includePending !== false) pending.push(legacy);
    }
    changes = mergeVisualChanges(changes, edit);
    for (const name of Object.keys(edit)) sources[name] = floor;
  }
  function applyManualEdits(boundary: number) {
    for (const edit of manualEdits.get(boundary) ?? []) {
      if (!appliedOnFloor.has(edit)) applyManualChange(edit.changes, Math.max(0, boundary - 1));
      // A request started before this edit cannot write stale automatic changes after it.
      basis = signature(`${basis}|manual|${JSON.stringify(edit.changes)}`);
    }
  }
  const stop = Math.min(chat.length, before + (through === undefined ? 0 : 1));
  for (let floor = 0; floor < stop; floor++) {
    applyManualEdits(floor);
    const message = chat[floor];
    if (!isAiStoryMessage(message)) continue;
    if (floor < before) scene = ''; // Never carry a pose across a missing or invalid snapshot.
    const { text, hash } = preparedStory(message, tags, key);
    if (!text) continue;
    const branch = branchOf(message);
    const limit = floor === before ? Math.min(text.length, through!) : text.length;
    const points = branch?.basis === basis && Array.isArray(branch.points) ? branch.points : [];
    const manual = branch?.manual;
    if (!tracked && (branch || receipt(message.extra) || message.swipe_info?.some(info => receipt(info.extra)))) {
      tracked = true;
      if (legacy) pending.push(legacy);
    }
    // The prefix determines where to replay a same-floor edit. If the reply changed,
    // the durable edit still takes effect at the message boundary.
    const followingEdits = manualEdits.get(floor + 1) ?? [];
    const identity = messageIdentity(message);
    const samePrefix = followingEdits.every(edit =>
      (edit.message ? edit.message === identity : edit.floor === floor) &&
      edit.end !== undefined && edit.end <= text.length && edit.prefix === signature(text.slice(0, edit.end)));
    const positioned = (samePrefix ? followingEdits : [])
      .filter(edit => edit.end! <= limit).toSorted((a, b) => a.end! - b.end!);
    const legacyManual = manual && manual.end <= limit && manual.hash === signature(text.slice(0, manual.end)) ? manual : undefined;
    let legacyApplied = false;
    let positionedIndex = 0;
    const applyLegacyManual = (manual: NonNullable<VisualBranch['manual']>) => {
      legacyApplied = true;
      changes = mergeVisualChanges(changes, manual.changes);
      for (const [name, value] of Object.entries(options.includeLocks === false ? {} : manual.outfitLocks ?? {})) {
        if (Object.hasOwn(savedLocks?.outfits ?? {}, name)) continue;
        if (value === null) delete outfitLocks[name];
        else if (typeof value === 'string') outfitLocks[name] = value;
        sources[name] = floor;
      }
      if (options.includeLocks !== false) {
        for (const [name, values] of Object.entries(manual.appearanceLocks ?? {})) {
          if (!values || typeof values !== 'object' || Array.isArray(values)) continue;
          const locks = { ...appearanceLocks[name] };
          for (const field of VISUAL_LOOK_FIELDS) {
            if (Object.hasOwn(savedLocks?.appearance?.[name] ?? {}, field)) continue;
            const value = values[field];
            if (value === null) delete locks[field];
            else if (typeof value === 'string' && value.trim()) locks[field] = value;
          }
          if (Object.keys(locks).length) appearanceLocks[name] = locks;
          else delete appearanceLocks[name];
          sources[name] = floor;
        }
      }
      for (const name of Object.keys(manual.changes)) sources[name] = floor;
    };
    const applyPositioned = (beforeEnd: number) => {
      while (positionedIndex < positioned.length && positioned[positionedIndex].end! < beforeEnd) {
        const edit = positioned[positionedIndex++];
        if (legacyManual && !legacyApplied && legacyManual.end <= edit.end!) applyLegacyManual(legacyManual);
        applyManualChange(edit.changes, floor);
        appliedOnFloor.add(edit);
      }
      if (legacyManual && !legacyApplied && positioned.length && legacyManual.end < beforeEnd) applyLegacyManual(legacyManual);
    };
    let end = 0, coveredEnd = 0;
    for (const point of points) {
      if (!point || !Number.isInteger(point.end) || point.end > limit) break;
      if (point.end <= end || point.hash !== signature(text.slice(0, point.end)) ||
          !point.changes || typeof point.changes !== 'object') break;
      applyPositioned(point.end);
      const accepted = withoutLockedVisualChanges(point.changes, outfitLocks, appearanceLocks);
      changes = mergeVisualChanges(changes, accepted);
      for (const name of Object.keys(accepted)) sources[name] = floor;
      if (point.complete !== false) {
        facts = point.facts || facts;
        coveredEnd = point.end;
      }
      end = point.end;
      if (floor === before) currentPoints.push(point);
    }
    // A floor snapshot is never available to an earlier frame on that floor.
    const final=branch?.basis===basis ? branch.floorWardrobe : undefined;
    if(floor<before && final && final.end<=limit && final.hash===signature(text.slice(0,final.end))){
      if (final.end === text.length) scene = final.facts || '';
      changes=mergeVisualChanges(changes,final.changes);
      for(const name of Object.keys(final.changes))sources[name]=floor;
      coveredEnd=Math.max(coveredEnd,final.end);
    }
    applyPositioned(limit + 1);
    if (legacyManual && !legacyApplied) applyLegacyManual(legacyManual);
    if (options.includePending !== false) {
      if (tracked) {
        if (coveredEnd) pending = [];
        const tail = text.slice(coveredEnd, limit).trim();
        if (tail) pending.push(tail);
      } else legacy = text.slice(0, limit);
    }
    if (floor < before) basis = signature(`${basis}|${activeSwipe(message) ?? 0}|${hash}`);
  }
  if (stop <= before) applyManualEdits(stop);
  // Locks follow the chat, even when the host rewrites or replaces a message.
  if (savedLocks) changes = Object.assign(Object.create(null), changes);
  for (const [name, lock] of Object.entries(savedLocks?.outfits ?? {})) {
    if (!lock || typeof lock.configuration !== 'string') continue;
    outfitLocks[name] = lock.configuration;
    changes[name] = { ...changes[name], outfit: lock.configuration, wear: mergeWardrobeWear(
      matchWardrobeWear(lock.configuration, parseWardrobeWear(lock.wear,true)),
      matchWardrobeWear(lock.configuration, changes[name]?.wear),
    ) };
  }
  for (const [name, pins] of Object.entries(savedLocks?.garments ?? {})) {
    if (Object.hasOwn(outfitLocks,name)) continue;
    const current = changes[name];
    const wear = matchWardrobeWear(current?.outfit ?? '',current?.wear);
    const items = garmentRecords(current?.outfit ?? '',wear);
    let updated = false;
    for (const [id,pin] of Object.entries(pins)) {
      const clean = (value: string) => value.trim().toLowerCase().replace(/\s+/g,' ');
      const item = items.find(item => item.id === id || pin && clean(item.phrase) === clean(pin.phrase));
      if (!pin) {
        if (item && wear[clean(item.phrase)]?.locked) {
          wear[clean(item.phrase)].locked = false;
          updated = true;
        }
        continue;
      }
      const key = clean(pin.phrase), old = item && clean(item.phrase);
      const status = old ? wear[old] : undefined;
      if (old && old !== key) delete wear[old];
      wear[key] = { ...pin.wear, ...status, id, slot: pin.wear.slot, locked:true };
      if (item) item.phrase = pin.phrase;
      else items.push({id,phrase:pin.phrase,category:pin.wear.slot ?? '待归类',locked:true});
      updated = true;
    }
    if (updated) changes[name] = { ...current, outfit: items.map(item=>item.phrase).join('; '), wear };
  }
  for (const [name, fields] of Object.entries(savedLocks?.appearance ?? {})) {
    if (!fields || typeof fields !== 'object') continue;
    const pins = Object.fromEntries(VISUAL_LOOK_FIELDS.flatMap(field => {
      const value = fields[field];
      return typeof value === 'string' && value.trim() ? [[field, value]] : [];
    }));
    if (!Object.keys(pins).length) continue;
    appearanceLocks[name] = { ...appearanceLocks[name], ...pins };
    changes[name] = { ...changes[name], ...pins };
  }
  return { basis, changes, outfitLocks, appearanceLocks, facts, scene, pending: tracked ? pending.join('\n\n') : legacy, sources, points: currentPoints };
}

export function withoutLockedVisualChanges(changes: VisualChanges, outfitLocks: OutfitLocks, appearanceLocks: AppearanceLocks = {}): VisualChanges {
  if (!Object.keys(outfitLocks).length && !Object.keys(appearanceLocks).length) return changes;
  return Object.fromEntries(Object.entries(changes).flatMap(([name, fields]) => {
    const rest = { ...fields };
    if (Object.hasOwn(outfitLocks, name)) delete rest.outfit;
    if (Object.hasOwn(appearanceLocks, name)) {
      for (const field of VISUAL_LOOK_FIELDS) if (Object.hasOwn(appearanceLocks[name], field)) delete rest[field];
    }
    return Object.keys(rest).length ? [[name, rest]] : [];
  }));
}

export function isAppearanceFieldLocked(locks: AppearanceLocks, name: string, field: string): boolean {
  return Object.hasOwn(locks,name) && Object.hasOwn(locks[name],field);
}

const numberedOutfit = (outfit: string, wear?: WardrobeWear) => Object.fromEntries(garmentRecords(outfit,wear).map(item=>[item.id,wardrobeDescription(item.phrase)]));

export function visualLockNote(outfits: OutfitLocks, appearance: AppearanceLocks, compact = false): string {
  const numberedLocks = Object.entries(outfits).map(([name,outfit])=>[name,compact ? garmentRecords(outfit).map(item=>item.id) : numberedOutfit(outfit)]);
  const clothes = numberedLocks.length
    ? `【本聊天锁定衣着】${JSON.stringify(Object.fromEntries(numberedLocks))}。${compact ? '按编号锁定款式；[] 表示明确无衣着。' : '固定衣物款式，outfitView和wear使用这些编号。'}` : '';
  const looks = Object.keys(appearance).length
    ? `【本聊天锁定外观】${JSON.stringify(appearance)}。只在本人栏按可见部位使用锁定值，禁止写冲突词或上报该字段变化。公共画面栏只写环境、取景与动作。` : '';
  return [clothes, looks].filter(Boolean).join('\n');
}

export function visualArchiveNote(archive: { pending: string; facts: string; scene?: string; changes: VisualChanges }, fastLook = false): string {
  const changes = Object.fromEntries(Object.entries(archive.changes).flatMap(([name, { wear, ...fields }]) => {
    const outfit = fields.outfit;
    const active = activeWardrobeWear(typeof outfit === 'string' ? matchWardrobeWear(outfit,wear) : wear);
    const records = typeof outfit === 'string' ? garmentRecords(outfit,wear) : [];
    const pins = records.filter(item=>item.locked).map(item=>item.id);
    const keyedWear = typeof outfit === 'string' ? Object.fromEntries(records.flatMap(({ phrase, id }) => {
      const state = active[phrase.trim().toLowerCase().replace(/\s+/g,' ')];
      return state ? [[id,state]] : [];
    })) : active;
    const summary = {
      ...fields,
      ...(outfit ? { outfit:numberedOutfit(outfit,wear) } : {}),
      ...(Object.keys(keyedWear).length ? { wear:keyedWear } : {}),
      ...(pins.length ? { locked:pins } : {}),
    };
    return Object.keys(summary).length ? [[name,summary]] : [];
  }));
  return [fastLook && archive.scene && `【上一楼结束时的互动】${archive.scene}。只作起点，按正文逐段更新，转场或动作结束即停用。`,
    archive.facts && `【已确认的前情】${archive.facts}`,
    Object.keys(changes).length && `【当前造型】${JSON.stringify(changes)}。${fastLook ? 'outfit 为款式，wear 为状态，locked 为锁款编号。' : 'outfit 是衣物配置，wear 是每件衣物的当前状态。沿用未变化的档案，其次用固定档案。'}`,
    archive.pending && `【尚未记录的较早正文，仅用于续接，无需为其选图】\n${archive.pending}`].filter(Boolean).join('\n');
}

/** Manual edits are saved with the chat; automatic changes still belong to the analyzed prose. */
// Image completions and the independent wardrobe task both write the same message extra.
const writing=new WeakMap<STMessage,Promise<unknown>>();
export function saveVisualArchive(...args:Parameters<typeof persistVisualArchive>):Promise<boolean>{
  const message=args[2],last=writing.get(message);
  const next=last ? last.catch(()=>{}).then(()=>persistVisualArchive(...args)) : persistVisualArchive(...args);
  writing.set(message,next);
  return next.finally(()=>{if(writing.get(message)===next)writing.delete(message)});
}
export function saveFloorWardrobe(floor:number,chatId:string,message:STMessage,tags:string[],basis:string,point:VisualPoint,signal:AbortSignal){
  return saveVisualArchive(floor,chatId,message,activeSwipe(message),tags,basis,[],undefined,undefined,undefined,undefined,{point,signal});
}
async function persistVisualArchive(
  floor: number, chatId: string, message: STMessage, swipe: number | null, tags: string[], basis: string,
  points: VisualPoint[], manual?: VisualChanges, outfitLockChanges?: Record<string, LockedOutfit | null>, appearanceLockChanges?: AppearanceLockChanges,
  itemLockChanges?: Record<string, ItemLockChanges>,
  final?:{point:VisualPoint;signal:AbortSignal},
): Promise<boolean> {
  const context = getContext();
  const live = context?.chat[floor];
  if (!context || !live) return false;
  if (manual || outfitLockChanges || appearanceLockChanges || itemLockChanges) {
    if (!context.saveChat || !context.chatMetadata || context.getCurrentChatId() !== chatId ||
        !isSameMessage(live, message) || activeSwipe(live) !== swipe) return false;
    const metadata = context.chatMetadata;
    const previousValue = metadata[VISUAL_CHAT_META];
    const previous = chatArchive(context.chat);
    const appearance = Object.assign(Object.create(null) as AppearanceLockChanges, previous?.appearance);
    for (const [name, fields] of Object.entries(appearanceLockChanges ?? {})) {
      appearance[name] = { ...appearance[name], ...fields };
    }
    const garments = { ...previous?.garments };
    for (const [name, pins] of Object.entries(itemLockChanges ?? {})) garments[name] = { ...garments[name], ...pins };
    const next: VisualChatArchive = { ...previous, v: 1, outfits: { ...previous?.outfits, ...outfitLockChanges }, appearance, garments };
    if (manual && Object.keys(manual).length) {
      const text = visualStory(live.mes, tags);
      const edit = { floor, message: messageIdentity(live), previous: messageIdentity(context.chat[floor - 1]),
        end: text.length, prefix: signature(text), changes: manual };
      const edits = [...(previous?.manualEdits ?? [])];
      const latest = edits.at(-1);
      if (latest && latest.floor === floor && latest.message === edit.message && latest.previous === edit.previous &&
          (latest.prefix === undefined || latest.prefix === edit.prefix)) {
        edits[edits.length - 1] = { ...edit, changes: mergeVisualChanges(latest.changes, manual) };
      } else {
        edits.push(edit);
      }
      next.manualEdits = edits;
    }
    metadata[VISUAL_CHAT_META] = next;
    try {
      await context.saveChat();
    } catch (error) {
      if (metadata[VISUAL_CHAT_META] === next) {
        if (previousValue === undefined) delete metadata[VISUAL_CHAT_META];
        else metadata[VISUAL_CHAT_META] = previousValue;
      }
      throw error;
    }
    visualArchiveRevision.value++;
    return true;
  }
  const key = String(swipe ?? 0);
  const text = visualStory(live.mes, tags);
  const skipped=(reason:string)=>{
    recordStreamDiagnostic('stream:wardrobe',{phase:'save',ok:false,reason});
    return false;
  };
  if (!text || readVisualArchive(context.chat, floor, tags, undefined, { includeLocks: false, includePending: false }).basis !== basis) return skipped('basis-changed');
  if (points.some(point => point.end > text.length || point.hash !== signature(text.slice(0, point.end)))) return skipped('story-changed');
  if(final && (final.signal.aborted || final.point.end!==text.length || final.point.hash!==signature(text)))return false;
  const existing = branchOf(live);
  const floorWardrobe=final?.point ?? (existing?.basis===basis ? existing.floorWardrobe : undefined);
  const previous = existing?.basis === basis && Array.isArray(existing.points) ? existing.points
    .filter(point => point && point.end <= text.length && point.hash === signature(text.slice(0, point.end))) : [];
  const retained = new Map(previous.map(point => [point.end, point]));
  for (const point of points) {
    const prior = retained.get(point.end);
    retained.set(point.end, prior && point.complete === false
      ? { ...prior, changes: mergeVisualChanges(prior.changes, point.changes) }
      : point);
  }
  const savedManual = existing?.manual &&
    existing.manual.end <= text.length && existing.manual.hash === signature(text.slice(0, existing.manual.end))
    ? existing.manual : undefined;
  const next: VisualReceipt = { v: 1, branches: { ...(receipt(live.extra)?.branches ?? {}),
    [key]: { basis, ...(floorWardrobe ? {floorWardrobe}:{}), points: [...retained.values()].sort((a, b) => a.end - b.end), ...(savedManual ? { manual: savedManual } : {}) } } };
  // A streaming reanalysis can race with a later floor. Only the captured floor and swipe own this update.
  const result = await applyMessageText(floor, raw => visualStory(raw, tags) === text ? raw : null,
    chatId, swipe, message, { key: VISUAL_EXTRA, value: next });
  if (result === 'saved') visualArchiveRevision.value++;
  else return skipped(result);
  return result === 'saved';
}
