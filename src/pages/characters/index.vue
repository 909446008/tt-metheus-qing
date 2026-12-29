<script setup lang="ts">
import BbiTextarea from '@/components/BbiTextarea.vue';
import ConfirmDialog from '@/components/ConfirmDialog.vue';
import Icon from '@/components/Icon.vue';
import ModalMask from '@/components/ModalMask.vue';
import VocabularyBrowser from '@/components/VocabularyBrowser.vue';
import WardrobeRows from './WardrobeRows.vue';
import VocabularyInput from '@/components/VocabularyInput.vue';
import { generateCharTags } from '@/autoTag/charAnchors';
import { readBookMemory } from '@/autoTag/bookMemory';
import { MAX_WARDROBE_REFRESH_FLOORS, readFixedAppearance, recentWardrobeSources, refreshWardrobe } from '@/autoTag/manualCharacterRefresh';
import { readVisualArchive, resolveVisualValue, saveVisualArchive, VISUAL_FIELDS, VISUAL_LOOK_FIELDS, visualArchiveRevision, type VisualFields, type VisualLookField } from '@/autoTag/visualArchive';
import { availableWardrobeId, garmentRecords, garmentState, matchWardrobeWear, wardrobeParts, type GarmentCategory, type GarmentWear, type WardrobeWear } from '@/comic/wardrobe';
import { comicFixedFields } from '@/comic/characters';
import { appearanceVocabularyPreferences } from '@/state/tagVocabulary';
import { settings } from '@/state/settings';
import {
  CHAR_TAG_FIELDS,
  CHAR_TAG_FIELD_LABELS,
  buildEntryTag,
  charTagBaseNames,
  charTagLib,
  emptyCharFields,
  findCharTag,
  removeCharTag,
  rollbackCharTag,
  upsertCharTag,
  type CharTagChangeRecord,
  type CharTagEntry,
  type CharTagField,
} from '@/state/charTags';
import {
  copyGlobalCharTagToChat,
  globalCharTagLib,
  promoteCharTagToGlobal,
  removeGlobalCharTag,
  upsertGlobalCharTag,
} from '@/state/globalCharTags';
import { getContext, isAiStoryMessage } from '@/st/context';
import { computed, ref } from 'vue';

/**
 * 角色管理 —— 两层固定外貌库:
 * - 全局库:跨所有聊天生效的只读模板,AI 永不修改,仅手动维护(适合玩家角色等固定形象)。
 * - 本聊天库:仅当前聊天,柏宝书自动建档、AI 随剧情变更;同名时优先于全局。
 * 外貌按字段记录(sex/hair/eyes/...),拼接结果即最终 tag;生成 tag 时 AI 照抄库中字段,
 * 残留的 @角色名 占位符由插件兜底替换 —— 外貌稳定不漂移。
 */

type Scope = 'chat' | 'global';

interface Draft {
  name: string;
  fields: Record<CharTagField, string>;
  raw: string;
  nl: string;
}

// editingName:正在编辑的已有条目名;null = 新建。弹窗开关以 draft 是否存在为准。
const editingName = ref<string | null>(null);
// editingScope:被编辑条目所在层;draftScope:草稿保存到哪层(仅新建时可选)。
const editingScope = ref<Scope>('chat');
const draftScope = ref<Scope>('chat');
const draft = ref<Draft | null>(null);
// 草稿来源:手改内容即转 manual;「从柏宝书重新生成」后转 book。
const draftSource = ref<CharTagEntry['source']>('manual');
const draftDesc = ref('');
const regenerating = ref(false);
const refreshingWorld = ref(false);
// 弹窗内历史面板开关
const historyOpen = ref(false);
// 回滚确认
const confirmRollbackOpen = ref(false);
const pendingRollback = ref<{ name: string; record: CharTagChangeRecord } | null>(null);

const activeView = ref<'fixed' | 'current' | 'vocabulary'>('fixed');
const visualFields = VISUAL_FIELDS;
type VisualField = (typeof visualFields)[number];
const visualLabels: Record<(typeof visualFields)[number], string> = {
  outfit: '穿搭配置', hair: '头发', eyes: '眼睛', skin: '肤色', body: '体型', extra: '其他外观', makeup: '妆容',
};
const currentVisual = computed(() => {
  void visualArchiveRevision.value;
  // Fixed entries also refresh on chat switches and message edits.
  const fixed = charTagLib.entries;
  const chat = getContext()?.chat ?? [];
  const archive = readVisualArchive(chat, chat.length, settings.excludes.customStripTags);
  return { archive, names: [...new Set([...fixed.map(entry => entry.name), ...Object.keys(archive.changes)])] };
});
const visualDraft = ref<{
  name: string;
  chatId: string;
  fields: Record<VisualField, string>;
  initial: VisualFields;
  fixed: VisualFields;
  restored: Set<VisualField>;
  noOutfit: boolean;
  originalLocks: Partial<Record<VisualField,string>>;
  locks: Set<VisualField>;
  wear: WardrobeWear;
  garments: { id: string; phrase: string; category: GarmentCategory; wear: GarmentWear }[];
  wardrobeDirty: boolean;
  archiveAtOpen: string;
  refreshBase?: { count: number; sources: string; archive: string };
} | null>(null);
const visualSaving = ref(false);
const refreshingWardrobe = ref(false);
const wardrobeFloorCount = ref<number | string>(3);
const outfitLocked = computed(() => visualDraft.value?.locks.has('outfit') ?? false);
let draftGarmentSequence = 0;
const fixedFields = CHAR_TAG_FIELDS.filter(field => field !== 'outfit' && field !== 'hair');
const visibleLook = (field: VisualLookField, current?: VisualFields, locked?: string) =>
  field === 'hair' || field === 'makeup' || !!current?.[field] || locked !== undefined;
const shownDraftFields = computed(() => VISUAL_LOOK_FIELDS.filter(field =>
  visibleLook(field,visualDraft.value?.initial,visualDraft.value?.originalLocks[field])));
const draftGarments = computed(() => visualDraft.value?.garments ?? []);
const garmentKey = (value: string) => value.trim().toLowerCase().replace(/\s+/g,' ');

function garmentDraft(outfit: string, wear: WardrobeWear) {
  return garmentRecords(outfit,wear).map(item=>({...item,wear:{...wear[garmentKey(item.phrase)]}}));
}

function stageGarmentDraft(edit: NonNullable<typeof visualDraft.value>): boolean {
  if (!edit.wardrobeDirty) return true;
  const items = edit.garments.map(item=>({...item,phrase:item.phrase.replace(/[\r\n]+/g,' ').trim()}));
  const keys = items.map(item=>garmentKey(item.phrase));
  if (items.some(item=> !item.phrase || wardrobeParts(item.phrase).length !== 1) || new Set(keys).size !== keys.length) {
    toastr.info('请给每行填写一件不同的衣物，或移除空白行。', '柏宝绘');
    return false;
  }
  const reserved = new Set(items.filter(item=>item.id.startsWith('w')).map(item=>item.id));
  const ids = items.map(item=>{
    if (item.id.startsWith('w')) return item.id;
    const id = availableWardrobeId(item.phrase, reserved);
    reserved.add(id);
    return id;
  });
  edit.fields.outfit = items.map(item=>item.phrase).join('; ');
  edit.wear = Object.fromEntries(items.map((item,index)=>[keys[index],{
    ...item.wear, id: ids[index], slot:item.category,
  }]));
  edit.noOutfit = !items.length && edit.noOutfit;
  return true;
}

function visualLabel(name: string, field: (typeof visualFields)[number]): string {
  const current = currentVisual.value.archive.changes[name];
  if (field === 'outfit' && current?.outfit === '') return '明确无衣着';
  if (field !== 'outfit') {
    const pinned = currentVisual.value.archive.appearanceLocks[name]?.[field];
    if (pinned !== undefined) return pinned;
  }
  const entry = findCharTag(name);
  return resolveVisualValue(field, current, entry && comicFixedFields(entry));
}

function visualWardrobe(name: string) {
  const outfit = visualLabel(name,'outfit');
  if (outfit === '明确无衣着') return [];
  const wear = matchWardrobeWear(outfit,currentVisual.value.archive.changes[name]?.wear);
  return garmentRecords(outfit,wear).map(item => {
    const state = wear[item.phrase.toLowerCase().replace(/\s+/g,' ')];
    return {...item, state: [state?.off ? '已脱下' : '', garmentState(state)].filter(Boolean).join(' · ')};
  });
}

function editVisual(name: string) {
  const context = getContext(), chatId = context?.getCurrentChatId();
  if (!context || !chatId) return;
  const initial = { ...currentVisual.value.archive.changes[name] };
  const entry = findCharTag(name);
  const fixed = entry ? comicFixedFields(entry) : {};
  const fields = Object.fromEntries(visualFields.map(field => [field, resolveVisualValue(field, initial, fixed)])) as Record<VisualField, string>;
  const originalLocks: Partial<Record<VisualField,string>> = {...currentVisual.value.archive.appearanceLocks[name]};
  const pinnedOutfit = currentVisual.value.archive.outfitLocks[name];
  if (pinnedOutfit !== undefined) originalLocks.outfit = pinnedOutfit;
  if (pinnedOutfit !== undefined) fields.outfit = pinnedOutfit;
  for (const field of VISUAL_LOOK_FIELDS) if (originalLocks[field] !== undefined) fields[field] = originalLocks[field]!;
  const wear = matchWardrobeWear(fields.outfit,initial.wear);
  visualDraft.value = { name, chatId, initial, fixed, fields,
    restored: new Set(), noOutfit: initial.outfit === '', originalLocks, locks: new Set(visualFields.filter(field=>originalLocks[field]!==undefined)),
    wear, garments:garmentDraft(fields.outfit,wear), wardrobeDirty:false,
    archiveAtOpen: savedWardrobeKey(name, context.chat, settings.excludes.customStripTags) };
}

function addGarment(category: GarmentCategory) {
  const edit = visualDraft.value;
  if (!edit || edit.locks.has('outfit')) return;
  edit.garments.push({id:'draft'+ ++draftGarmentSequence,phrase:'',category,wear:{}});
  edit.noOutfit = false;
  markWardrobeDraft();
}

function markWardrobeDraft() {
  const edit = visualDraft.value;
  if (!edit) return;
  edit.wardrobeDirty = true;
  edit.restored.delete('outfit');
}

function removeGarment(id: string) {
  const edit = visualDraft.value;
  if (!edit) return;
  edit.garments = edit.garments.filter(item=>item.id!==id);
  markWardrobeDraft();
}

function restoreVisualField(field: VisualField) {
  const edit = visualDraft.value;
  if (!edit || edit.locks.has(field)) return;
  edit.fields[field] = resolveVisualValue(field, undefined, edit.fixed);
  edit.restored.add(field);
  if (field === 'outfit') {
    edit.noOutfit = false; edit.wear = {};
    edit.garments = garmentDraft(edit.fields.outfit,{});
    edit.wardrobeDirty = false;
  }
}

function setVisualOutfitAbsent(absent: boolean) {
  const edit = visualDraft.value;
  if (!edit || edit.locks.has('outfit')) return;
  if (!absent) { restoreVisualField('outfit'); return; }
  edit.noOutfit = true;
  edit.fields.outfit = '';
  edit.garments = [];
  markWardrobeDraft();
}

function savedWardrobeKey(name: string, chat: NonNullable<ReturnType<typeof getContext>>['chat'], tags: string[]) {
  const archive = readVisualArchive(chat, chat.length, tags, undefined, { includePending: false });
  const { outfit, wear } = archive.changes[name] ?? {};
  return JSON.stringify([outfit, wear, archive.outfitLocks[name]]);
}

async function refreshCurrentWardrobe() {
  const edit = visualDraft.value, context = getContext();
  const count = Number(wardrobeFloorCount.value);
  if (!edit || !context || context.getCurrentChatId() !== edit.chatId || refreshingWardrobe.value || visualSaving.value) return;
  if (!Number.isInteger(count) || count < 1 || count > MAX_WARDROBE_REFRESH_FLOORS) {
    toastr.info(`填写 1 至 ${MAX_WARDROBE_REFRESH_FLOORS} 楼。`, '柏宝绘'); return;
  }
  const tags = settings.excludes.customStripTags;
  const sources = recentWardrobeSources(context.chat, count, tags);
  if (!sources.length) { toastr.info('这段聊天还没有可分析的 AI 正文。', '柏宝绘'); return; }
  if (!stageGarmentDraft(edit)) return;
  const snapshot = () => JSON.stringify([edit.garments, edit.noOutfit, edit.locks.has('outfit')]);
  const initial = snapshot();
  const base = { count, sources: JSON.stringify(sources), archive: savedWardrobeKey(edit.name, context.chat, tags) };
  if (edit.archiveAtOpen !== base.archive) {
    toastr.info('穿搭存档已变化，请重新打开「当前造型」。', '柏宝绘'); return;
  }
  refreshingWardrobe.value = true;
  try {
    const result = await refreshWardrobe({ name: edit.name, outfit: edit.fields.outfit, wear: edit.wear,
      locked: edit.locks.has('outfit'), sources });
    const live = getContext();
    if (visualDraft.value !== edit || !live || live.getCurrentChatId() !== edit.chatId) return;
    if (snapshot() !== initial || JSON.stringify(recentWardrobeSources(live.chat, count, tags)) !== base.sources ||
        savedWardrobeKey(edit.name, live.chat, tags) !== base.archive) {
      toastr.info('正文或穿搭已变化，请重新读取。', '柏宝绘'); return;
    }
    if (!result) { toastr.info('最近正文没有找到可更新的穿搭信息。', '柏宝绘'); return; }
    if (result.outfit !== edit.fields.outfit) {
      edit.fields.outfit = result.outfit;
      edit.noOutfit = !result.outfit;
      edit.restored.delete('outfit');
    }
    edit.wear = result.wear;
    edit.garments = garmentDraft(result.outfit,result.wear);
    edit.refreshBase = base;
    toastr.success('已填入穿搭，检查后点「保存」。', '柏宝绘');
  } catch (error) {
    if (visualDraft.value === edit) toastr.error(error instanceof Error ? error.message : String(error), '柏宝绘');
  } finally { refreshingWardrobe.value = false; }
}

async function confirmVisual() {
  const edit = visualDraft.value, context = getContext();
  if (!edit || !context || context.getCurrentChatId() !== edit.chatId || visualSaving.value || refreshingWardrobe.value) return;
  if (!stageGarmentDraft(edit)) return;
  const tags = settings.excludes.customStripTags;
  const floor = recentWardrobeSources(context.chat, 1, tags)[0]?.floor ?? -1;
  const message = context.chat[floor];
  if (!message) { toastr.info('先生成一条正文，再保存当前造型。', '柏宝绘'); return; }
  const base = edit.refreshBase;
  if (edit.wardrobeDirty && savedWardrobeKey(edit.name, context.chat, tags) !== edit.archiveAtOpen || base && (JSON.stringify(recentWardrobeSources(context.chat, base.count, tags)) !== base.sources ||
      savedWardrobeKey(edit.name, context.chat, tags) !== base.archive)) {
    toastr.warning('正文或存档已变化，请重新打开「当前造型」再更新。', '柏宝绘'); return;
  }
  const changed: VisualFields = {};
  for (const key of visualFields) {
    if (key === 'outfit' && edit.noOutfit) {
      if (edit.initial.outfit !== '') changed.outfit = '';
      continue;
    }
    const value = edit.fields[key].trim();
    const fallback = resolveVisualValue(key, undefined, edit.fixed);
    const initialValue = key === 'outfit' ? resolveVisualValue(key, edit.initial, edit.fixed) :
      edit.originalLocks[key] ?? resolveVisualValue(key, edit.initial, edit.fixed);
    if (!edit.restored.has(key) && value === initialValue) continue;
    if (key === 'outfit' && value && !edit.restored.has(key)) {
      changed.outfit = value;
    } else if (key === 'outfit' && !value && edit.wardrobeDirty && !edit.restored.has(key)) {
      changed.outfit = null;
    } else if (edit.restored.has(key) || !value || value === fallback) {
      if (edit.initial[key] != null) changed[key] = null;
    } else if (value !== edit.initial[key]) changed[key] = value;
  }
  const currentOutfit=edit.noOutfit?'':edit.fields.outfit.trim();
  const initialWear=matchWardrobeWear(currentOutfit,edit.initial.wear);
  const nextWear=matchWardrobeWear(currentOutfit,edit.wear);
  const initialItems = garmentRecords(resolveVisualValue('outfit',edit.initial,edit.fixed),edit.initial.wear);
  const itemLocks = Object.fromEntries(garmentRecords(currentOutfit,nextWear).flatMap<[string,{phrase:string;wear:GarmentWear}|null]>(item=>{
    const prior = initialItems.find(before=>before.id===item.id);
    if (!item.locked && prior?.locked) return [[item.id,null]];
    if (item.locked && (!prior?.locked || prior.phrase !== item.phrase || prior.category !== item.category)) {
      return [[item.id,{phrase:item.phrase,wear:nextWear[garmentKey(item.phrase)]}]];
    }
    return [];
  }));
  for (const item of initialItems) {
    if (item.locked && !edit.garments.some(row=>row.id===item.id)) itemLocks[item.id] = null;
  }
  const wearChanges=Object.fromEntries([...new Set([...Object.keys(initialWear),...Object.keys(nextWear)])].flatMap(item=>{
    const before=initialWear[item],after=nextWear[item];
    const delta: GarmentWear = {};
    if (Boolean(before?.off)!==Boolean(after?.off)) delta.off=Boolean(after?.off);
    if (after?.state !== undefined && before?.state !== after.state) delta.state=after.state;
    if (after?.fit !== undefined && before?.fit !== after.fit) delta.fit=after.fit;
    if (after?.condition !== undefined && before?.condition !== after.condition) delta.condition=after.condition;
    if (after?.id && before?.id !== after.id) delta.id=after.id;
    if (after?.slot && before?.slot !== after.slot) delta.slot=after.slot;
    if (Boolean(before?.locked)!==Boolean(after?.locked)) delta.locked=Boolean(after?.locked);
    return Object.keys(delta).length?[[item,delta]]:[];
  }));
  if(Object.keys(wearChanges).length)changed.wear=wearChanges;
  const outfitWasLocked = edit.originalLocks.outfit !== undefined;
  const outfitIsLocked = edit.locks.has('outfit');
  const lockChanged = outfitWasLocked !== outfitIsLocked;
  if (lockChanged && changed.outfit === undefined) {
    changed.outfit = currentOutfit;
    changed.wear = { ...nextWear, ...changed.wear };
  }
  const lookLocks: Partial<Record<VisualLookField,string|null>> = {};
  for (const field of VISUAL_LOOK_FIELDS) {
    const value = edit.locks.has(field) ? edit.fields[field].trim() : undefined;
    if (value !== edit.originalLocks[field]) lookLocks[field]=value||null;
  }
  if (!Object.keys(changed).length && !lockChanged && !Object.keys(lookLocks).length && !Object.keys(itemLocks).length) {
    visualDraft.value = null; return;
  }
  visualSaving.value = true;
  try {
    const basis = readVisualArchive(context.chat, floor, tags).basis;
    const swipe = Array.isArray(message.swipes) ? message.swipe_id ?? 0 : null;
    const fields = Object.keys(changed).length ? { [edit.name]: changed } : undefined;
    const locks = lockChanged ? { [edit.name]: outfitIsLocked
      ? { configuration: currentOutfit, wear: nextWear }
      : null } : undefined;
    const appearanceLocks = Object.keys(lookLocks).length ? { [edit.name]: lookLocks } : undefined;
    const garmentLocks = Object.keys(itemLocks).length ? { [edit.name]: itemLocks } : undefined;
    if (await saveVisualArchive(floor, edit.chatId, message, swipe, tags, basis, [], fields, locks, appearanceLocks, garmentLocks)) visualDraft.value = null;
    else toastr.warning('正文已变化，请重新打开当前造型再保存。', '柏宝绘');
  } catch {
    toastr.warning('当前造型保存失败。', '柏宝绘');
  } finally { visualSaving.value = false; }
}

const FIELD_PLACEHOLDERS: Partial<Record<CharTagField, string>> = {
  fandom: '同人角色填: character name (copyright name), 不带转义括号; 原创留空',
  sex: '如 1girl / 1boy',
  hair: '如 long black hair',
  eyes: '如 red eyes',
  skin: '如 pale skin(可不填)',
  body: '如 slender frame, hourglass figure', eyeShape: '如 tsurime', face: '如 oval face',
  brows: '如 thick eyebrows', nose: '如 aquiline nose', lips: '如 full lips',
  height: '如 tall', waist: '如 narrow waist',
  nippleAppearance: '分别填写乳头和乳晕的已知特征',
  extra: '如 heterochromia(可不填)',
  outfit: '固定着装,可不填',
};

const detailTab = ref<'fixed'|'current'>('fixed');
let fixedAtOpen = '';
function showLook(){
  if (!editingName.value || draft.value?.name.trim() !== editingName.value) {
    toastr.info('请先保存角色名，再切换穿搭。','柏宝绘');return;
  }
  if (!visualDraft.value) editVisual(editingName.value);
  if (visualDraft.value) detailTab.value='current';
}
function showAppearance(){
  const name=visualDraft.value?.name;
  if(!name)return;
  if(!draft.value){
    const entry=findCharTag(name);
    if(entry)openEntry(entry,chatEntries.value.some(e=>e.name===name)?'chat':'global');
    else {addEntry();draft.value!.name=name;fixedAtOpen=JSON.stringify(draft.value);}
  }
  detailTab.value='fixed';
}
async function saveDetails(){
  const fixedChanged=draft.value && JSON.stringify(draft.value)!==fixedAtOpen;
  if(fixedChanged && (!draft.value?.name.trim() || !previewTag.value ||
     visualDraft.value && draft.value.name.trim()!==visualDraft.value.name)){
    toastr.warning('请检查角色名和外貌。修改穿搭时请保持原角色名。','柏宝绘');return;
  }
  if(visualDraft.value){
    await confirmVisual();
    if(visualDraft.value)return;
  }
  if(fixedChanged || draft.value && !editingName.value && !fixedAtOpen){
    detailTab.value='fixed';confirmEntry();
  }else closeEntry();
}

/** 全局库名字集(响应式),用于分区与「覆盖」徽标。 */
const globalNameSet = computed(() => new Set(globalCharTagLib.entries.map(entry => entry.name)));

/**
 * 本聊天分区 = 派生库里「属于本聊天」的条目:
 * 本聊天基线里的(含覆盖全局的同名条目)+ 非全局的(AI 楼层建档等)。
 * 纯全局条目只出现在全局分区。
 */
const chatEntries = computed(() =>
  charTagLib.entries.filter(
    entry => charTagBaseNames.has(entry.name) || !globalNameSet.value.has(entry.name),
  ),
);

const previewTag = computed(() => {
  const d = draft.value;
  if (!d) return '';
  return buildEntryTag({...d,fields:{...d.fields,hair:''}});
});

/** 正在编辑的本聊天条目的实时历史(回滚后随之刷新);全局条目不记历史。 */
const editingHistory = computed<CharTagChangeRecord[]>(() => {
  if (!editingName.value || editingScope.value !== 'chat') return [];
  return findCharTag(editingName.value)?.history ?? [];
});

/** 卡片上的固定外貌字段。 */
function chipsOf(entry: CharTagEntry): { label: string; value: string }[] {
  const chips: { label: string; value: string }[] = [];
  for (const f of fixedFields) {
    const value = entry.fields[f]?.trim();
    if (value) chips.push({ label: CHAR_TAG_FIELD_LABELS[f], value });
  }
  return chips;
}

function openEntry(entry: CharTagEntry, scope: Scope) {
  detailTab.value='fixed';
  editingName.value = entry.name;
  editingScope.value = scope;
  draftScope.value = scope;
  draft.value = {
    name: entry.name,
    fields: { ...emptyCharFields(), ...entry.fields },
    raw: entry.raw,
    nl: entry.nl,
  };
  fixedAtOpen=JSON.stringify(draft.value);
  draftSource.value = entry.source;
  draftDesc.value = entry.desc;
  historyOpen.value = false;
}

function addEntry(scope: Scope = 'chat') {
  detailTab.value='fixed';fixedAtOpen='';
  editingName.value = null;
  editingScope.value = scope;
  draftScope.value = scope;
  draft.value = { name: '', fields: emptyCharFields(), raw: '', nl: '' };
  draftSource.value = 'manual';
  draftDesc.value = '';
  historyOpen.value = false;
}

/* —— 分区折叠(参照柏宝书「计划/悬念」)——
 * 标题行兼作折叠开关;折叠态是本机视图偏好,走 localStorage、不进设置(跨设备同步没意义)。 */
const COLLAPSE_KEYS: Record<Scope, string> = {
  global: 'bbi.ui.charGlobalCollapsed.v1',
  chat: 'bbi.ui.charChatCollapsed.v1',
};
function loadCollapsed(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}
function persistCollapsed(key: string, value: boolean) {
  try {
    localStorage.setItem(key, value ? '1' : '0');
  } catch {
    /* localStorage 不可用时仅本次会话生效 */
  }
}
const globalCollapsed = ref(loadCollapsed(COLLAPSE_KEYS.global));
const chatCollapsed = ref(loadCollapsed(COLLAPSE_KEYS.chat));
function toggleFold(scope: Scope) {
  const target = scope === 'global' ? globalCollapsed : chatCollapsed;
  target.value = !target.value;
  persistCollapsed(COLLAPSE_KEYS[scope], target.value);
}
// 无条目即无可折叠:不显示箭头与计数,也强制展开(避免删空后卡在收拢的空态)
const globalFoldable = computed(() => globalCharTagLib.entries.length > 0);
const globalShown = computed(() => !globalCollapsed.value || !globalFoldable.value);
const chatFoldable = computed(() => chatEntries.value.length > 0);
const chatShown = computed(() => !chatCollapsed.value || !chatFoldable.value);

function closeEntry() {
  visualDraft.value = null;
  fixedAtOpen='';
  editingName.value = null;
  draft.value = null;
  regenerating.value = false;
  historyOpen.value = false;
}

/** 手动编辑过的字段 → 条目归手动(但仍可被 AI 变更接管) */
function markManual() {
  draftSource.value = 'manual';
  draftDesc.value = '';
}

function confirmEntry() {
  const d = draft.value;
  if (!d) return;
  const name = d.name.trim();
  if (!name) {
    toastr.warning('角色名不能为空', '柏宝绘');
    return;
  }
  if (!previewTag.value) {
    toastr.warning('至少填一个外貌字段', '柏宝绘');
    return;
  }
  const entryData: CharTagEntry = {
    name,
    fields: d.fields,
    raw: d.raw,
    nl: d.nl,
    source: draftSource.value,
    desc: draftDesc.value,
    history: [],
  };
  const ok =
    draftScope.value === 'global'
      ? upsertGlobalCharTag(entryData, editingName.value ?? undefined)
      : upsertCharTag(entryData, editingName.value ?? undefined, { recordChanges: true });
  if (ok) closeEntry();
}

/* —— 删除:二次确认 —— */
const confirmDeleteOpen = ref(false);
function askRemove() {
  confirmDeleteOpen.value = true;
}
function confirmRemove() {
  confirmDeleteOpen.value = false;
  if (!editingName.value) return;
  if (editingScope.value === 'global') removeGlobalCharTag(editingName.value);
  else removeCharTag(editingName.value);
  closeEntry();
}

/* —— 提升为全局 / 复制到本聊天 —— */
const confirmPromoteOpen = ref(false);
function askPromote() {
  confirmPromoteOpen.value = true;
}
function confirmPromote() {
  confirmPromoteOpen.value = false;
  if (!editingName.value) return;
  if (promoteCharTagToGlobal(editingName.value)) {
    toastr.success(`「${editingName.value}」已提升为全局角色,所有聊天生效`, '柏宝绘');
  }
  closeEntry();
}

function copyToChat() {
  if (!editingName.value) return;
  const name = editingName.value;
  if (copyGlobalCharTagToChat(name)) {
    toastr.success(`已把「${name}」复制到本聊天,之后本聊天以副本为准`, '柏宝绘');
  }
  closeEntry();
}

/* —— 从柏宝书最新状态建档:取最新楼的角色参考,找到同名角色的外貌记录,批量转换接口转字段 —— */
async function regenerateFromBook() {
  const d = draft.value;
  if (!d) return;
  const name = d.name.trim();
  if (!name) {
    toastr.warning('先填写角色名', '柏宝绘');
    return;
  }
  const ctx = getContext();
  const floor = (ctx?.chat.length ?? 0) - 1;
  if (!ctx || floor < 0) {
    toastr.info('当前没有打开的聊天', '柏宝绘');
    return;
  }
  regenerating.value = true;
  try {
    const memory = readBookMemory(floor, ctx.chat[floor]?.mes ?? '', ctx.name1);
    const role = memory?.roles.find(r => r.name === name);
    if (!role?.desc) {
      toastr.info('柏宝书最新状态里没有该角色的外貌记录,可手动填写', '柏宝绘');
      return;
    }
    const [result] = await generateCharTags([{ name, desc: role.desc }]);
    if (!result) {
      toastr.warning('模型没有返回该角色的 tag,请重试或手动填写', '柏宝绘');
      return;
    }
    const fields = { ...emptyCharFields(), ...result.fields };
    d.fields = fields;
    d.raw = '';
    draftSource.value = 'book';
    draftDesc.value = role.desc;
    toastr.success('已按柏宝书最新外貌生成,点「完成」保存', '柏宝绘');
  } catch (error) {
    toastr.error(error instanceof Error ? error.message : String(error), '柏宝绘');
  } finally {
    regenerating.value = false;
  }
}

async function refreshFromWorld() {
  const edit = draft.value, context = getContext();
  const name = edit?.name.trim(), chatId = context?.getCurrentChatId();
  if (!edit || refreshingWorld.value || regenerating.value) return;
  if (!name || !context || !chatId) { toastr.info('打开聊天并填写角色名后再读取。', '柏宝绘'); return; }
  const floor = context.chat.findLastIndex(isAiStoryMessage);
  const original = JSON.stringify(edit);
  const existingRaw = CHAR_TAG_FIELDS.every(field => !edit.fields[field]?.trim()) ? edit.raw.trim() : '';
  refreshingWorld.value = true;
  try {
    const result = await readFixedAppearance(name, floor, existingRaw || undefined);
    if (draft.value !== edit || getContext()?.getCurrentChatId() !== chatId) return;
    if (JSON.stringify(edit) !== original) { toastr.info('表单已修改，请重新读取。', '柏宝绘'); return; }
    if (result.status === 'no-source') { toastr.info('世界书中没有找到能确认属于这个角色的外貌条目。', '柏宝绘'); return; }
    if (result.status === 'no-fields') { toastr.info('副 API 没有返回可填写的外貌字段。', '柏宝绘'); return; }
    edit.fields = { ...edit.fields, ...result.fields };
    markManual();
    toastr.success(existingRaw ? '已填入外貌。旧档为整串标签，请核对分栏后点「完成」。' : '已填入外貌，检查后点「完成」。', '柏宝绘');
  } catch (error) {
    if (draft.value === edit) toastr.error(error instanceof Error ? error.message : String(error), '柏宝绘');
  } finally { refreshingWorld.value = false; }
}

/* —— 历史展示与回滚(仅本聊天条目) —— */
function fieldLabel(field: CharTagChangeRecord['field']): string {
  if (field === 'new') return '建档';
  if (field === 'raw') return '整串';
  if (field === 'nl') return '自然语言';
  return CHAR_TAG_FIELD_LABELS[field];
}

function askRollback(record: CharTagChangeRecord) {
  if (!editingName.value) return;
  pendingRollback.value = { name: editingName.value, record };
  confirmRollbackOpen.value = true;
}

function confirmRollback() {
  confirmRollbackOpen.value = false;
  const p = pendingRollback.value;
  pendingRollback.value = null;
  if (!p) return;
  if (rollbackCharTag(p.name, p.record)) {
    toastr.success(`已回滚「${p.name}」的${fieldLabel(p.record.field)}变更`, '柏宝绘');
  } else {
    toastr.warning('回滚失败:条目可能已删除', '柏宝绘');
  }
}

function sourceLabel(entry: CharTagEntry): string {
  return entry.source === 'book' ? '柏宝书' : entry.source === 'ai' ? 'AI 维护' : '手动';
}
</script>

<template>
  <section class="bbi-page">
    <div class="bbi-page-head">
      <h2 class="bbi-title bbi-title-sub">角色管理</h2>
    </div>
    <hr class="bbi-rule" />

    <div class="bbi-char-section-head">
      <button type="button" class="bbi-btn" :class="{'bbi-btn-primary': activeView === 'fixed'}" @click="activeView = 'fixed'">固定外貌</button>
      <button type="button" class="bbi-btn" :class="{'bbi-btn-primary': activeView === 'current'}" @click="activeView = 'current'">当前造型</button>
      <button type="button" class="bbi-btn" :class="{'bbi-btn-primary': activeView === 'vocabulary'}" @click="activeView = 'vocabulary'">词库</button>
    </div>
    <VocabularyBrowser v-if="activeView === 'vocabulary'" />
    <template v-else-if="activeView === 'current'">
      <p class="bbi-field-hint">漫画配图会按正文记录穿搭、发型和妆容变化。手动修改从最新一楼的结尾生效。</p>
      <ul v-if="currentVisual.names.length" class="bbi-char-grid">
        <li v-for="name in currentVisual.names" :key="name" class="bbi-char-card">
          <button type="button" class="bbi-char-card-btn" @click="detailTab='current'; editVisual(name)">
            <span class="bbi-char-card-head"><span class="bbi-char-name">{{ name }}</span></span>
            <span class="bbi-char-chips">
              <template v-for="field in VISUAL_LOOK_FIELDS" :key="field">
                <span v-if="visibleLook(field,currentVisual.archive.changes[name],currentVisual.archive.appearanceLocks[name]?.[field]) && visualLabel(name, field)" class="bbi-chip">{{ visualLabels[field] }} {{ visualLabel(name, field) }}</span>
              </template>
            </span>
            <span v-for="item in visualWardrobe(name)" :key="item.phrase" class="bbi-field-hint bbi-garment-summary">
              {{ item.category }} · {{ item.phrase }}
              <span v-if="item.state">状态 · {{ item.state }}</span>
            </span>
            <span v-if="visualLabel(name,'outfit') === '明确无衣着'" class="bbi-field-hint">明确无衣着</span>
            <span v-if="currentVisual.archive.outfitLocks[name] !== undefined || currentVisual.archive.appearanceLocks[name]"
              class="bbi-field-hint">已锁定 {{ visualFields.filter(field => field === 'outfit' ? currentVisual.archive.outfitLocks[name] !== undefined : currentVisual.archive.appearanceLocks[name]?.[field] !== undefined).map(field => visualLabels[field]).join('、') }}</span>
            <span v-if="currentVisual.archive.sources[name] !== undefined" class="bbi-field-hint">最近更新于第 {{ currentVisual.archive.sources[name] }} 楼</span>
          </button>
        </li>
      </ul>
      <p v-else class="bbi-char-empty">当前聊天还没有角色档案。</p>

    </template>
    <template v-else>

    <p class="bbi-field-hint">
      角色固定外貌库:生成 tag 时 AI 照抄库中字段,@角色名 占位符也会被替换为库中最新外貌,稳定不漂移。
    </p>

    <!-- ===== 全局角色库 ===== -->
    <div class="bbi-char-section">
      <div class="bbi-char-section-head">
        <button
          class="bbi-fold-head"
          type="button"
          :class="{ 'is-static': !globalFoldable }"
          :disabled="!globalFoldable"
          :aria-expanded="globalShown"
          :title="globalFoldable ? (globalShown ? '收起全局角色库' : '展开全局角色库') : ''"
          @click="toggleFold('global')"
        >
          <Icon v-if="globalFoldable" name="chevron" class="bbi-fold-caret" :class="{ 'is-collapsed': !globalShown }" />
          <span class="bbi-field-label">全局角色库</span>
          <span v-if="globalFoldable" class="bbi-count">{{ globalCharTagLib.entries.length }}</span>
        </button>
        <button class="bbi-add-mini" type="button" title="添加全局角色" @click="addEntry('global')">
          <Icon name="plus" />
        </button>
      </div>
      <!-- grid 1fr↔0fr 收展:高度自适应、无需写死 max-height -->
      <div class="bbi-fold-wrap" :class="{ 'is-collapsed': !globalShown }">
        <div class="bbi-fold-inner">
          <p class="bbi-field-hint">
            所有聊天生效,仅手动维护——AI 不会修改全局角色,适合玩家角色等固定形象。本聊天有同名角色时以本聊天为准。
          </p>
          <ul v-if="globalCharTagLib.entries.length" class="bbi-char-grid">
          <li v-for="entry in globalCharTagLib.entries" :key="entry.name" class="bbi-char-card">
            <button class="bbi-char-card-btn" type="button" @click="openEntry(entry, 'global')">
              <span class="bbi-char-card-head">
                <span class="bbi-char-name">{{ entry.name }}</span>
                <span class="bbi-char-pills">
                  <span class="bbi-char-pill is-global">全局</span>
                  <span v-if="charTagBaseNames.has(entry.name)" class="bbi-char-pill is-override" title="本聊天有同名角色,当前聊天以本聊天的为准">
                    本聊天已覆盖
                  </span>
                </span>
              </span>
              <span v-if="chipsOf(entry).length" class="bbi-char-chips">
                <span v-for="chip in chipsOf(entry)" :key="chip.label" class="bbi-chip" :title="chip.label">
                  {{ chip.value }}
                </span>
              </span>
              <span v-else class="bbi-field-hint">待补充分栏外貌</span>
            </button>
          </li>
          </ul>
          <p v-else class="bbi-char-empty">
            还没有全局角色。在本聊天角色的编辑弹窗里点「提升为全局」,或点右上角「+」添加。
          </p>
        </div>
      </div>
    </div>

    <!-- ===== 本聊天角色 ===== -->
    <div class="bbi-char-section">
      <div class="bbi-char-section-head">
        <button
          class="bbi-fold-head"
          type="button"
          :class="{ 'is-static': !chatFoldable }"
          :disabled="!chatFoldable"
          :aria-expanded="chatShown"
          :title="chatFoldable ? (chatShown ? '收起本聊天角色' : '展开本聊天角色') : ''"
          @click="toggleFold('chat')"
        >
          <Icon v-if="chatFoldable" name="chevron" class="bbi-fold-caret" :class="{ 'is-collapsed': !chatShown }" />
          <span class="bbi-field-label">本聊天角色</span>
          <span v-if="chatFoldable" class="bbi-count">{{ chatEntries.length }}</span>
        </button>
        <button class="bbi-add-mini" type="button" title="添加本聊天角色" @click="addEntry('chat')">
          <Icon name="plus" />
        </button>
      </div>
      <div class="bbi-fold-wrap" :class="{ 'is-collapsed': !chatShown }">
        <div class="bbi-fold-inner">
          <p class="bbi-field-hint">
            仅当前聊天生效:柏宝书角色自动建档,AI 随剧情报告永久变化;可查看历史并回滚。
          </p>
          <ul v-if="chatEntries.length" class="bbi-char-grid">
          <li v-for="entry in chatEntries" :key="entry.name" class="bbi-char-card">
            <button class="bbi-char-card-btn" type="button" @click="openEntry(entry, 'chat')">
              <span class="bbi-char-card-head">
                <span class="bbi-char-name">{{ entry.name }}</span>
                <span class="bbi-char-pills">
                  <span
                    class="bbi-char-pill"
                    :class="{ 'is-book': entry.source === 'book', 'is-ai': entry.source === 'ai' }"
                  >
                    {{ sourceLabel(entry) }}
                  </span>
                  <span v-if="globalNameSet.has(entry.name)" class="bbi-char-pill is-override" title="与全局库同名,当前聊天以本条为准">
                    覆盖全局
                  </span>
                  <span
                    v-if="entry.history.length"
                    class="bbi-char-history-badge"
                    :title="`${entry.history.length} 条变更记录,点卡片查看`"
                  >
                    <Icon name="history" />{{ entry.history.length }}
                  </span>
                </span>
              </span>
              <span v-if="chipsOf(entry).length" class="bbi-char-chips">
                <span v-for="chip in chipsOf(entry)" :key="chip.label" class="bbi-chip" :title="chip.label">
                  {{ chip.value }}
                </span>
              </span>
            </button>
          </li>
          </ul>
          <p v-else class="bbi-char-empty">
            本聊天还没有角色。生成 tag 时柏宝书角色会自动建档,也可点右上角「+」手动补。
          </p>
        </div>
      </div>
    </div>

    <!-- ===== 角色编辑弹窗 ===== -->
    </template>
      <ModalMask :open="!!visualDraft && detailTab==='current'" @close="closeEntry">
        <div v-if="visualDraft" class="bbi-modal bbi-char-modal" role="dialog" aria-modal="true" aria-label="编辑当前造型">
          <h3>{{ visualDraft.name }}的当前造型</h3>
          <div class="bbi-segmented">
            <button class="bbi-seg" type="button" :disabled="visualSaving || refreshingWardrobe" @click="showAppearance">外貌</button>
            <button class="bbi-seg is-on" type="button">穿搭</button>
          </div>
          <p class="bbi-field-hint">锁定穿搭配置后，衣物款式会保持，穿脱、穿法和破损继续更新。点保存后生效。</p>
          <div v-for="field in shownDraftFields" :key="field" class="bbi-num-row bbi-visual-field">
            <label :for="'bbi-visual-' + field">{{ visualLabels[field] }}</label>
            <VocabularyInput :id="'bbi-visual-' + field" :label="visualLabels[field]"
              :model-value="visualDraft.fields[field]" :disabled="visualDraft.locks.has(field)"
              placeholder="暂无记录"
              @update:model-value="visualDraft.fields[field] = $event; visualDraft.restored.delete(field)" />
            <span>
              <button type="button" class="bbi-btn bbi-btn-sm" :disabled="visualDraft.locks.has(field)" @click="restoreVisualField(field)">恢复固定</button>
              <button type="button" class="bbi-btn bbi-btn-sm" :aria-pressed="visualDraft.locks.has(field)" :aria-label="(visualDraft.locks.has(field) ? '解锁' : '锁定') + visualLabels[field]"
                :disabled="!visualDraft.locks.has(field) && !visualDraft.fields[field].trim()"
                @click="visualDraft.locks.has(field) ? visualDraft.locks.delete(field) : visualDraft.locks.add(field)">{{ visualDraft.locks.has(field) ? '解锁' : '锁定' }}</button>
            </span>
          </div>
          <section class="bbi-wardrobe-list" aria-label="穿搭配置">
            <div class="bbi-num-row bbi-garment-head">
              <strong>穿搭配置</strong>
              <button type="button" class="bbi-btn bbi-btn-sm" :aria-pressed="outfitLocked"
                :disabled="!outfitLocked && !draftGarments.some(item => item.phrase.trim()) && !visualDraft.noOutfit"
                @click="outfitLocked ? visualDraft.locks.delete('outfit') : visualDraft.locks.add('outfit')">{{ outfitLocked ? '解锁穿搭' : '锁定穿搭' }}</button>
            </div>
            <div class="bbi-garment-detail bbi-wardrobe-refresh">
              <label for="bbi-wardrobe-refresh-floors">最近 AI 楼数</label>
              <input id="bbi-wardrobe-refresh-floors" v-model.number="wardrobeFloorCount" class="bbi-input" type="number"
                min="1" :max="MAX_WARDROBE_REFRESH_FLOORS" step="1" :disabled="refreshingWardrobe" />
              <button type="button" class="bbi-btn bbi-btn-sm" :disabled="refreshingWardrobe || visualSaving" @click="refreshCurrentWardrobe">
                {{ refreshingWardrobe ? '读取中…' : '按最近正文更新穿搭' }}
              </button>
            </div>
            <p class="bbi-field-hint">含本楼。检查看到的更新，点保存生效。锁定款式后仍可更新穿脱和衣况。</p>
            <WardrobeRows :items="draftGarments" :locked="outfitLocked" @add="addGarment" @remove="removeGarment" @change="markWardrobeDraft" />
          </section>
          <label v-if="!draftGarments.length" class="bbi-switch-row"><span>明确无衣着</span><input type="checkbox" :checked="visualDraft.noOutfit" :disabled="outfitLocked"
            @change="setVisualOutfitAbsent(($event.target as HTMLInputElement).checked)" /></label>
          <button type="button" class="bbi-btn bbi-btn-primary" :disabled="visualSaving || refreshingWardrobe" @click="saveDetails">保存</button>
        </div>
      </ModalMask>
    <ModalMask :open="!!draft && detailTab==='fixed'" @close="closeEntry">
      <div v-if="draft" class="bbi-modal bbi-char-modal" role="dialog" aria-modal="true" aria-label="编辑角色">
        <header class="bbi-modal-head">
          <span class="bbi-modal-title">
            {{ editingName ? '编辑角色' : '添加角色' }}
            <span v-if="editingName" class="bbi-char-pill" :class="editingScope === 'global' ? 'is-global' : 'is-chat'">
              {{ editingScope === 'global' ? '全局' : '本聊天' }}
            </span>
          </span>
          <button class="bbi-icon-mini" type="button" title="关闭" @click="closeEntry"><Icon name="close" /></button>
        </header>

        <div v-if="editingName || visualDraft" class="bbi-segmented">
          <button class="bbi-seg is-on" type="button">外貌</button>
          <button class="bbi-seg" type="button" :disabled="regenerating || refreshingWorld || visualSaving" @click="visualDraft ? detailTab='current' : showLook()">穿搭</button>
        </div>
        <!-- 作用域:仅新建时可选;已有条目换层用底部「提升为全局 / 复制到本聊天」 -->
        <div v-if="!editingName" class="bbi-modal-field">
          <span class="bbi-modal-label">保存到</span>
          <div class="bbi-segmented">
            <button
              class="bbi-seg"
              :class="{ 'is-on': draftScope === 'chat' }"
              type="button"
              @click="draftScope = 'chat'"
            >
              本聊天
            </button>
            <button
              class="bbi-seg"
              :class="{ 'is-on': draftScope === 'global' }"
              type="button"
              @click="draftScope = 'global'"
            >
              全局
            </button>
          </div>
          <span class="bbi-field-hint">
            {{ draftScope === 'global' ? '全局:所有聊天生效,AI 不会修改,tag 有问题需手动改。' : '本聊天:仅当前聊天,AI 可随剧情自动变更。' }}
          </span>
        </div>

        <label class="bbi-modal-field">
          <span class="bbi-modal-label">角色名</span>
          <input v-model="draft.name" class="bbi-input" placeholder="与正文/柏宝书中的名字一致" @input="markManual" />
        </label>
        <span class="bbi-field-hint">按这个名字去正文和柏宝书角色参考里匹配;AI 引用时也用它(@角色名)。改名不会自动跟随。</span>

        <div class="bbi-modal-field">
          <span class="bbi-modal-label">外貌字段</span>
          <div class="bbi-char-form">
            <div
              v-for="f in fixedFields"
              :key="f"
              class="bbi-char-form-row"
            >
              <label :for="'bbi-appearance-' + f" class="bbi-char-form-label">{{ CHAR_TAG_FIELD_LABELS[f] }}</label>
              <VocabularyInput :id="'bbi-appearance-' + f" v-model="draft.fields[f]" :placeholder="FIELD_PLACEHOLDERS[f]"
                :prefer="appearanceVocabularyPreferences[f]" @update:model-value="markManual" />
            </div>
          </div>
        </div>
        <span class="bbi-field-hint">发型、妆容和衣物在「穿搭」里修改。切换页签保留修改，保存时一起生效。</span>
        <label class="bbi-modal-field">
          <span class="bbi-modal-label">自然语言外貌(可选)</span>
          <BbiTextarea
            v-model="draft.nl"
            :rows="2"
            :max-rows="4"
            mono
            placeholder="一句连贯英文外貌描述,自然语言模式下替换 nl 里的 @角色名 用;留空则用 tag 串替换"
            @input="markManual"
          />
        </label>

        <div class="bbi-char-preview">
          <span class="bbi-field-label">最终 tag 预览</span>
          <code class="bbi-char-preview-tag">{{ previewTag || '(空)' }}</code>
        </div>

        <!-- 变更历史:仅本聊天条目;全局条目无历史(AI 不可改,手动编辑不留痕) -->
        <div v-if="editingHistory.length" class="bbi-char-history">
          <button class="bbi-char-history-toggle" type="button" @click="historyOpen = !historyOpen">
            <span class="bbi-char-history-caret" :class="{ 'is-open': historyOpen }"><Icon name="chevron" /></span>
            变更历史({{ editingHistory.length }})
          </button>
          <ul v-if="historyOpen" class="bbi-char-history-list">
            <li v-for="(record, i) in [...editingHistory].reverse()" :key="i" class="bbi-char-history-item">
              <div class="bbi-char-history-main">
                <span class="bbi-char-history-field">{{ fieldLabel(record.field) }}</span>
                <span class="bbi-char-history-change">
                  <template v-if="record.from">{{ record.from }} → {{ record.to }}</template>
                  <template v-else>{{ record.to }}</template>
                </span>
                <span v-if="record.reason" class="bbi-char-history-reason">{{ record.reason }}</span>
                <span class="bbi-char-history-meta">{{ record.floor >= 0 ? `第${record.floor}楼` : '手动' }}·{{ new Date(record.at).toLocaleString() }}</span>
              </div>
              <button class="bbi-btn bbi-btn-sm" type="button" title="把该字段回滚到变更前的值" @click="askRollback(record)">
                回滚
              </button>
            </li>
          </ul>
        </div>

        <footer class="bbi-modal-foot">
          <button v-if="editingName" class="bbi-btn bbi-btn-danger" type="button" @click="askRemove">
            <Icon name="trash" /> 删除
          </button>
          <span class="bbi-modal-foot-spacer"></span>
          <button
            v-if="editingName && editingScope === 'chat'"
            class="bbi-btn"
            type="button"
            title="把当前外貌快照进全局库,所有聊天生效;本聊天副本与变更记录将清除"
            @click="askPromote"
          >
            <Icon name="star" /> 提升为全局
          </button>
          <button
            v-if="editingName && editingScope === 'global'"
            class="bbi-btn"
            type="button"
            title="复制为本聊天副本:之后本聊天以副本为准,AI 可对其变更"
            @click="copyToChat"
          >
            <Icon name="copy" /> 复制到本聊天
          </button>
          <button
            class="bbi-btn"
            type="button"
            title="读取柏宝书最新状态里该角色的外貌,重新转换成字段"
            :disabled="regenerating || refreshingWorld"
            @click="regenerateFromBook"
          >
            <Icon name="refresh" /> {{ regenerating ? '生成中…' : '从柏宝书生成' }}
          </button>
          <button class="bbi-btn" type="button" :disabled="regenerating || refreshingWorld" @click="refreshFromWorld">
            <Icon name="refresh" /> {{ refreshingWorld ? '读取中…' : '读取世界书外貌' }}
          </button>
          <button class="bbi-btn bbi-btn-primary" type="button" :disabled="regenerating || refreshingWorld" @click="saveDetails">保存</button>
        </footer>

        <ConfirmDialog
          v-model:open="confirmDeleteOpen"
          title="删除角色"
          confirm-text="删除"
          confirm-icon="trash"
          tone="danger"
          top-layer
          @confirm="confirmRemove"
        >
          确定删除「{{ editingName }}」的固定外貌 tag 吗?之后生成时该角色的外貌将不再锚定。
        </ConfirmDialog>

        <ConfirmDialog
          v-model:open="confirmPromoteOpen"
          title="提升为全局"
          confirm-text="提升"
          confirm-icon="star"
          top-layer
          @confirm="confirmPromote"
        >
          把「{{ editingName }}」的当前外貌快照进全局库?之后所有聊天(包括本聊天)都以全局值为准,
          AI 不能再修改它;本聊天的副本与变更记录将被清除。
        </ConfirmDialog>
      </div>
    </ModalMask>

    <!-- ===== 回滚确认 ===== -->
    <ConfirmDialog
      v-model:open="confirmRollbackOpen"
      title="回滚变更"
      confirm-text="回滚"
      tone="danger"
      top-layer
      @confirm="confirmRollback"
    >
      <template v-if="pendingRollback">
        把「{{ pendingRollback.name }}」的「{{ fieldLabel(pendingRollback.record.field) }}」从
        <code>{{ pendingRollback.record.to }}</code> 回滚到
        <code>{{ pendingRollback.record.from || '(空)' }}</code> ?
        建档记录的回滚会删除整个条目。
      </template>
    </ConfirmDialog>
  </section>
</template>

<style scoped>
/* —— 计数药丸:与设置页版本号同款观感 —— */
.bbi-count {
  border: 0;
  padding: 7px 12px;
  border-radius: var(--bbi-radius-pill);
  background: var(--bbi-surface-2);
  color: var(--bbi-ink-soft);
  font-family: var(--bbi-font-mono);
  font-size: 13px;
  font-weight: 600;
  line-height: 1;
}

/* —— 分区 —— */
.bbi-char-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 20px;
}
.bbi-char-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

/* —— 折叠开关(参照柏宝书「计划/悬念」)——
 * 标题行整体可点:左箭头 + 标题 + 计数标。无框透明,折叠是辅助操作,标题仍是主体。 */
.bbi-fold-head {
  flex: 1 1 auto;
  min-width: 0;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
}
.bbi-fold-head.is-static {
  cursor: default;
}
/* 折叠箭头:展开朝下,收拢转 -90° 朝右。描边继承 currentColor(muted),hover 整行点亮强调色。 */
.bbi-fold-caret {
  flex: 0 0 auto;
  color: var(--bbi-ink-muted);
  transition: transform 0.2s var(--bbi-ease), color 0.15s;
}
.bbi-fold-caret.is-collapsed {
  transform: rotate(-90deg);
}
.bbi-fold-head:hover:not(.is-static) .bbi-fold-caret,
.bbi-fold-head:focus-visible .bbi-fold-caret {
  color: var(--bbi-accent);
}

/* 可收展容器:grid 1fr↔0fr,高度随内容自适应,无需写死 max-height */
.bbi-fold-wrap {
  display: grid;
  grid-template-rows: 1fr;
  transition: grid-template-rows 0.24s var(--bbi-ease);
}
.bbi-fold-wrap.is-collapsed {
  grid-template-rows: 0fr;
}
.bbi-fold-inner {
  min-height: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

/* 区头右侧小「+」:透明底,hover 才点亮,不喷宾夺主 */
.bbi-add-mini {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  padding: 0;
  border: 0;
  border-radius: var(--bbi-radius-sm);
  background: transparent;
  color: var(--bbi-ink-muted);
  cursor: pointer;
  transition: color 0.15s, background 0.15s;
}
.bbi-add-mini:hover {
  color: var(--bbi-accent);
  background: var(--bbi-surface-2);
}
.bbi-char-empty {
  margin: 0;
  padding: 14px 16px;
  border: 1px dashed var(--bbi-line);
  border-radius: var(--bbi-radius);
  color: var(--bbi-ink-muted);
  font-size: 12.5px;
}

/* —— 角色卡片网格 —— */
.bbi-char-grid {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 10px;
}
.bbi-char-card {
  min-width: 0;
}
.bbi-char-card-btn {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 14px;
  border: 1px solid var(--bbi-line);
  border-radius: var(--bbi-radius);
  background: var(--bbi-surface);
  color: var(--bbi-ink);
  font-family: var(--bbi-font-sans);
  cursor: pointer;
  text-align: left;
  transition:
    border-color var(--bbi-dur) var(--bbi-ease),
    box-shadow var(--bbi-dur) var(--bbi-ease),
    transform var(--bbi-dur) var(--bbi-ease);
}
.bbi-char-card-btn:hover {
  border-color: var(--bbi-accent);
  box-shadow: 0 8px 20px -12px var(--bbi-overlay);
  transform: translateY(-1px);
}
.bbi-char-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-width: 0;
}
.bbi-char-name {
  font-size: 15px;
  font-weight: 600;
  word-break: break-word;
  min-width: 0;
}
.bbi-char-pills {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 6px;
}

/* —— 徽标药丸:全局=实心强调;柏宝书/AI=强调浅底;手动=弱化;覆盖=警示色 —— */
.bbi-char-pill {
  font-size: 11px;
  font-weight: 600;
  padding: 2px 9px;
  border-radius: var(--bbi-radius-pill);
  color: var(--bbi-ink-muted);
  background: var(--bbi-surface-2);
  border: 1px solid var(--bbi-line);
  white-space: nowrap;
}
.bbi-char-pill.is-global {
  color: var(--bbi-accent-ink);
  background: var(--bbi-accent);
  border-color: transparent;
}
.bbi-char-pill.is-chat {
  color: var(--bbi-ink-soft);
}
.bbi-char-pill.is-book,
.bbi-char-pill.is-ai {
  color: var(--bbi-accent);
  background: var(--bbi-accent-soft);
  border-color: transparent;
}
.bbi-char-pill.is-override {
  color: var(--bbi-warning);
  background: var(--bbi-warning-soft);
  border-color: transparent;
}

/* —— 字段 chips:两行封顶,超出裁切 —— */
.bbi-char-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  max-height: 52px;
  overflow: hidden;
}
.bbi-chip {
  font-family: var(--bbi-font-mono);
  font-size: 11px;
  padding: 3px 9px;
  border-radius: var(--bbi-radius-pill);
  background: var(--bbi-surface-2);
  color: var(--bbi-ink-soft);
  border: 1px solid var(--bbi-line);
  white-space: nowrap;
}
.bbi-char-history-badge {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-family: var(--bbi-font-mono);
  font-size: 11px;
  color: var(--bbi-ink-muted);
}

/* —— 弹窗加宽,容纳两列字段表单 —— */
.bbi-visual-field > label {
  flex: 0 0 4em;
  white-space: nowrap;
}

.bbi-visual-field > span {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 4px;
}

.bbi-char-modal {
  max-width: 600px;
}

.bbi-wardrobe-list { display:grid; gap:8px; min-width:0; }
.bbi-garment-head { justify-content: space-between; }
.bbi-garment-detail { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.bbi-garment-detail > input { flex: 1; min-width: 12em; }

.bbi-wardrobe-refresh > input { flex: 0 0 5em; min-width: 0; }
.bbi-garment-summary { display: block; }
.bbi-garment-summary > span { display: block; margin-inline-start: .75em; }

/* —— 字段表单:两列网格,固定着装独占一行 —— */
.bbi-char-form {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px 12px;
}
.bbi-char-form-row {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.bbi-char-form-row.is-wide {
  grid-column: 1 / -1;
}
.bbi-char-form-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--bbi-ink-soft);
}

/* —— 弹窗内历史面板 —— */
.bbi-char-history {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.bbi-char-history-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  align-self: flex-start;
  border: 0;
  background: none;
  padding: 2px 6px;
  color: var(--bbi-ink-muted);
  font-size: 12px;
  font-family: var(--bbi-font-sans);
  cursor: pointer;
  border-radius: var(--bbi-radius-sm);
}
.bbi-char-history-toggle:hover {
  color: var(--bbi-accent);
  background: var(--bbi-surface-2);
}
.bbi-char-history-caret {
  display: inline-flex;
  transition: transform var(--bbi-dur) var(--bbi-ease);
}
.bbi-char-history-caret.is-open {
  transform: rotate(180deg);
}
.bbi-char-history-list {
  list-style: none;
  margin: 0;
  padding: 10px 12px;
  border: 1px solid var(--bbi-line);
  border-radius: var(--bbi-radius-sm);
  background: var(--bbi-surface-2);
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-height: 240px;
  overflow-y: auto;
}
.bbi-char-history-item {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}
.bbi-char-history-main {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.bbi-char-history-field {
  font-size: 11px;
  font-weight: 600;
  color: var(--bbi-accent);
}
.bbi-char-history-change {
  font-family: var(--bbi-font-mono);
  font-size: 12px;
  color: var(--bbi-ink);
  word-break: break-word;
}
.bbi-char-history-reason {
  font-size: 12px;
  color: var(--bbi-ink-muted);
}
.bbi-char-history-meta {
  font-size: 11px;
  color: var(--bbi-ink-muted);
}

/* —— 最终 tag 预览 —— */
.bbi-char-preview {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  border: 1px solid var(--bbi-line);
  border-radius: var(--bbi-radius-sm);
  background: var(--bbi-surface-2);
}
.bbi-char-preview-tag {
  flex: 1 1 auto;
  min-width: 0;
  font-family: var(--bbi-font-mono);
  font-size: 12px;
  color: var(--bbi-ink);
  word-break: break-word;
}
.bbi-icon-mini {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border: 1px solid var(--bbi-line-strong);
  border-radius: var(--bbi-radius-sm);
  background: var(--bbi-surface);
  color: var(--bbi-ink-soft);
  cursor: pointer;
  font-size: 14px;
}
.bbi-icon-mini:hover {
  color: var(--bbi-accent);
  border-color: var(--bbi-accent);
}

.bbi-modal-foot {
  flex-wrap: wrap;
}
.bbi-modal-foot-spacer {
  flex: 1 1 auto;
}
.bbi-btn-danger {
  color: var(--bbi-danger);
  border-color: var(--bbi-line-strong);
}
.bbi-btn-danger:hover {
  color: var(--bbi-danger);
  border-color: var(--bbi-danger);
  background: var(--bbi-danger-soft);
}

@media (max-width: 640px) {
  .bbi-char-grid {
    grid-template-columns: 1fr;
  }
  .bbi-char-form {
    grid-template-columns: 1fr;
  }
  .bbi-char-name {
    font-size: 14px;
  }
}
</style>
