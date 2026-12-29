import { onStopWork,trackWork,workEpoch } from '@/state/workControl';
import { cancelWardrobeTasks,enqueueFloorWardrobe,waitPreviousWardrobe } from './floorWardrobe';
import { clearAllGen } from '@/floor/genState';
import { clearAutoGenerateFlags } from '@/floor/autoGenerate';
import { reactive } from 'vue';
import { startMarkedFloorGeneration } from '@/floor/generateSlot';
import { handleMessageImagePrompts } from '@/autoTag/messagePrompts';
import { slotKey } from '@/floor/genState';
import { awaitTagPlan, runTagPlan } from '@/floor/tagPlanState';
import { wardrobeHistory, withCurrentHair, archivedOutfits, archivedWear, isAppearanceFieldLocked, mergeVisualChanges, readVisualArchive, saveVisualArchive, visualArchiveNote, visualLockNote, visualPointsForImages, visualStory, wardrobeChanges, wardrobeReferences } from '@/autoTag/visualArchive';
import { cancelStreamSlot } from '@/autoTag/streamState';
import { selectionNote } from './sceneRules';
import { finalizeComicPlan } from '@/comic/plan';
import { fitComicPage, protectedCaptions } from './comicCapacity';
import { comicReasoningKey, comicReasoningOverride } from '@/api/comicReasoning';
import { planChangeOps } from '@/autoTag/changeOps';
import { beginStreamSession, feedStreamText, finishStreamInput, markStreamHostFinished, streamRecoveryTarget, reconcileStreamFloor, cancelStreamSessions, stopCurrentStream, invalidateStreamOwners } from '@/autoTag/streamRunner';
import { StreamInput } from '@/autoTag/streamInput';
import { remindStoryRequest } from './markerInjection';
import { recordStreamDiagnostic } from '@/autoTag/diagnostics';
import { captureRenderProfile } from '@/autoTag/renderProfile';
import { requestCompletion, requestViaMainApi } from '@/api/client';
import { readBookMemory } from '@/autoTag/bookMemory';
import {
  applyPositionedCharRefs,
  resolveCharAnchors,
  type PositionedCharOp,
} from '@/autoTag/charAnchors';
import { prepareTargetText } from '@/autoTag/clean';
import {
  assignFocusImages,
  buildFocusTaskNote,
  buildWholeTaskNote,
  focusStripTags,
  groupFocusSegments,
  injectFocusedTags,
  type FocusInjection,
  type FocusSelection,
} from '@/autoTag/focusPlan';
import { beginGeneration, clearGeneration, consumeGeneration } from '@/autoTag/generationGate';
import { autoTagProfile, buildAutoTagMessages, captureAutoTagEnvironment } from '@/autoTag/prompt';
import { rebaseImagePositions, type RebaseReport } from '@/autoTag/rebase';
import { buildSlotTaskNote } from '@/autoTag/slotPlan';
import {
  BBI_CHAR_EXTRA_KEY,
  CHAR_TAG_FIELDS,
  charTagsBeforeFloor,
  createCharTagNewOp,
  createCharTagSetOp,
  emptyCharFields,
  lockedCharTagNames,
  makeCharTagFloorDelta,
  readCharTagFloorDelta,
  recomputeCharTags,
  type CharTagAutoOp,
  type CharTagField,
} from '@/state/charTags';
import { injectImageTags, parseImagePlan, type ImagePlan } from '@/autoTag/protocol';
import { checkImagePlanGrounding } from '@/autoTag/grounding';
import {
  clearAutoGenerateForFloor,
  consumeAutoGenerate,
  markForAutoGenerate,
} from '@/floor/autoGenerate';
import { remapCollapsedSeqs } from '@/floor/collapseState';
import { hasActiveGenInSwipe } from '@/floor/genState';
import { BBI_IMAGE_EXTRA_KEY, readStore, remapSlotSeqs } from '@/floor/storage';
import {
  applyMessageText, isSameMessage,
  ensureFloorRendered,
  type ApplyMessageResult,
  type MessageExtraUpdate,
} from '@/st/messageEdit';
import { getContext, isAiStoryMessage, type STMessage } from '@/st/context';
import {
  hasImageTagTrace,
  IMAGE_TAG_FIND_REGEX,
  parseImageTagContent,
  parseImageTags,
  replaceImageTagAt,
  serializeImageTag,
  stripImageTags,
} from '@/st/imageTagRegex';
import { getTagGenChannel, isCurrentChatExcluded, settings } from '@/state/settings';

const processed = new Set<string>();
const floorModes=new WeakMap<STMessage,'classic'|'floor'>();
const running = new Map<string, AbortController>();
// Serialize writes to one floor. Keep individual cancellation tickets for queued cards.
const waitingSlots = reactive(new Set<string>());
export function waitingForSlot(chat:string,floor:number,seq:number){
  return waitingSlots.has([chat,floor,seq].join('\u0000'));
}
const slotQueues = new Map<string,Map<number, {cancelled:boolean; task:Promise<void>}>>();
let bound = false;
let cancelBoundInput: (() => void) | undefined;
const scheduled = new Set<ReturnType<typeof setTimeout>>();
const DIAGNOSTIC_PREFIX = '[BBI][AutoTagDebug]';

function diagnostic(event: string, payload: unknown = null): void {
  recordStreamDiagnostic(event, payload);
  const seen = new WeakSet<object>();
  let detail: string;
  try {
    const json = JSON.stringify(payload, (_key, value: unknown) => {
      if (value instanceof Error) return { name: value.name, message: value.message, stack: value.stack };
      if (typeof value === 'bigint') return String(value);
      if (typeof value === 'function') return `[Function ${value.name || 'anonymous'}]`;
      if (value && typeof value === 'object') {
        if (seen.has(value)) return '[Circular]';
        seen.add(value);
      }
      return value;
    });
    detail = json ?? String(payload);
  } catch (error) {
    detail = JSON.stringify({ stringifyError: error instanceof Error ? error.message : String(error) });
  }
  console.info(`${DIAGNOSTIC_PREFIX} ${event} ${detail}`);
}

/**
 * 放弃本次运行并交代原因:诊断日志照旧记全量,**手动路径必须同时给 toast**。
 *
 * 手动点击是显式意图,静默 return 在用户那里就等于「按钮点了没反应」——查不出、
 * 也没法反馈。自动路径保持安静(每层楼都弹一次没人受得了),它的去向看诊断日志。
 */
function abort(
  floor: number,
  reason: string,
  manual: boolean | undefined,
  hint: string,
  payload: Record<string, unknown> = {},
): void {
  diagnostic('runForFloor:skip', { floor, reason, ...payload });
  if (manual) toastr.warning(hint, '柏宝绘');
}

function activeSwipeId(message: STMessage): number | null {
  if (!Array.isArray(message.swipes)) return null;
  return typeof message.swipe_id === 'number' ? message.swipe_id : 0;
}

function textHash(text: string): string {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

interface RunOptions {
  /** 手动触发(楼层按钮):绕过 autoTag.enabled 与 processed 去重;空结果也给出反馈。 */
  manual?: boolean;
  /** 重新生成:先把已有 tag 从正文剔除再分析/注入;旧图片保留在卡片历史里。 */
  replace?: boolean;
  /**
   * 单槽位提示词重写(卡片「AI 重写提示词」):只替换该 seq 的 tag,其余 tag 与图片一字不动。
   * **画面不变**——写回按 seq 原位替换,模型返回的 position 压根不参与写回,措辞口径见
   * slotPlan.buildSlotTaskNote。分析基底同样剔除全部旧 tag,但强制输出恰好 1 张,
   * 且忽略本次 AI 的 changes(首次全量分析已为整楼建过档)。
   */
  slot?: { seq: number; card?: SlotCardOwner; firstPerson?: boolean };
  /**
   * 选段生成(楼层按钮的选段弹窗):只为用户选中的段落写 tag,相邻段落一组画一张。
   * **保留本楼旧 tag**,新 tag 增量插入,旧图随序号平移(见 autoTag/focusPlan.ts 文件头)。
   * 选段补图仅修改插图，不写角色或造型档案。
   */
  focus?: FocusSelection;
  /**
   * 整楼生成时用户写的画面要求(选段弹窗没选段落、但填了要求)。只在整楼模式生效:
   * 单槽重写与选段各有自己的任务备注。数量与位置规则不变,仍由 AI 自选画面。
   */
  note?: string;
}

interface SlotCardOwner { chatId: string; swipeId: number; rawTag: string }

/** 放弃写入的用户可读原因。文本变化已不在其中——那是正常情况,会 rebase 后照常写入。 */
const ABANDON_REASON: Partial<Record<ApplyMessageResult, string>> = {
  'chat-changed': '已切换聊天，本次没有写入生图 tag',
  'floor-changed': '该楼层已被删除或替换，本次没有写入生图 tag',
  'swipe-changed': '已切换 swipe，本次没有写入生图 tag',
  'build-failed': '楼层正文已被大幅改写或已存在生图 tag，本次没有写入',
  unavailable: '当前聊天不可写入，本次没有写入生图 tag',
};

/** 重定位结果的一行摘要;全部原位命中时返回空串(无需记日志)。 */
function describeRebase(report: RebaseReport): string {
  if (!report.remapped && !report.drifted) return '';
  const parts = [`原位 ${report.anchored}`];
  if (report.remapped) parts.push(`跟随改写句 ${report.remapped}`);
  if (report.drifted) parts.push(`顺延到上一段 ${report.drifted}`);
  return parts.join(' · ');
}

/** 把 AI 报告的 changes 转成当前楼层操作;真正写回在正文 CAS 成功时一次完成。 */


async function runForFloor(floor: number, opts: RunOptions = {}): Promise<void> {
  const context = getContext();
  diagnostic('runForFloor:enter', {
    floor,
    manual: Boolean(opts.manual),
    replace: Boolean(opts.replace),
    slotSeq: opts.slot?.seq ?? null,
    focusLines: opts.focus?.lines.length ?? null,
    note: Boolean(opts.note?.trim()),
    chatId: context?.getCurrentChatId?.() ?? '',
    extensionEnabled: settings.enabled,
    autoTagEnabled: settings.autoTag.enabled,
  });
  if (!context) {
    abort(floor, 'missing-context', opts.manual, 'SillyTavern 还没就绪，请稍后重试');
    return;
  }
  if (!settings.enabled) {
    abort(floor, 'extension-disabled', opts.manual, '柏宝绘已停用，请先在插件设置里开启');
    return;
  }
  if (!opts.manual && !settings.autoTag.enabled) {
    diagnostic('runForFloor:skip', { floor, reason: 'auto-tag-disabled' });
    return;
  }
  // 排除角色闸门(与柏宝书同名单):该角色名所在聊天的自动 tag 全流程停用,
  // 手动按钮也在 actionButton 层撤掉,这里做兜底(手动触发时给反馈)。
  if (isCurrentChatExcluded()) {
    abort(floor, 'chat-excluded', opts.manual, '该角色已被排除，不生成生图 tag');
    return;
  }
  // Message-backed mode consumes complete <bbi_image> prompts already written by
  // the main model. Keep it ahead of the existing-tag guard, cleaning and API path.
  if (settings.autoTag.promptSource === 'message') {
    if (opts.slot) {
      if (opts.manual) toastr.info('正文提示词模式沿用主模型写入的标签；请在图片卡片编辑提示词，这里不会重写或删除正文。');
      return;
    }
    await handleMessageImagePrompts(floor, Boolean(opts.manual), startMarkedFloorGeneration);
    return;
  }
  const message = context.chat[floor];
  const messageDiagnostic = message
    ? {
        isUser: message.is_user,
        isSystem: message.is_system,
        textLength: typeof message.mes === 'string' ? message.mes.length : -1,
        extraType: message.extra?.type ?? null,
      }
    : null;
  // 与楼层按钮同一个谓词(st/context.ts):被 /hide 隐藏的普通楼算剧情楼,照样能跑
  if (!isAiStoryMessage(message)) {
    abort(floor, 'not-ai-story-message', opts.manual, '这一楼不是可插图的剧情楼层（用户楼 / ST 系统楼）', {
      message: messageDiagnostic,
    });
    return;
  }
  const rawSource = message.mes;
  const slot = opts.slot;
  // 单槽重写的目标:开跑时快照第 seq 条 tag 的原文,写回前用它确认 seq 指的还是同一条
  // (同提示词编辑弹窗的纪律)。正文这会儿已经没这条 tag = 期间被删/换 swipe,直接放弃。
  const slotMatch = slot ? [...rawSource.matchAll(new RegExp(IMAGE_TAG_FIND_REGEX))][slot.seq] : undefined;
  const slotRawTag = slotMatch?.[0];
  if (slot?.card && (context.getCurrentChatId() !== slot.card.chatId ||
    (message.swipe_id ?? 0) !== slot.card.swipeId || slotRawTag !== slot.card.rawTag)) {
    abort(floor,'slot-owner-changed',opts.manual,'这张图已变化，请在当前卡片上重试。');
    return;
  }
  if (slot && slotRawTag === undefined) {
    abort(
      floor,
      'slot-missing',
      true,
      `第 ${slot.seq + 1} 张图片的提示词已不存在（可能已换 swipe 或被编辑），本次没有重写`,
    );
    return;
  }
  const focus = opts.focus;
  // 选段的行号是对着弹窗打开那一刻的正文算的;正文变过就不可信了,让用户重选,不猜
  if (focus?.snapshot !== undefined && focus.snapshot !== rawSource) {
    abort(floor, 'focus-stale', true, '选段之后本楼正文有变动，请重新打开选段窗口再选');
    return;
  }
  // 探测口径与按钮层同源(imageTagRegex.hasImageTagTrace):两侧漂移过一次——
  // 按钮只认开标签、这里认开也认闭,只剩 `</bbi_image>` 的楼就卡成「点了没反应」。
  // 单槽重写以「本楼已有 tag」为前提,选段保留旧 tag 增量插入,都不受此闸门拦截。
  if (hasImageTagTrace(rawSource) && !opts.replace && !slot && !focus) {
    abort(
      floor,
      'already-has-image-tag',
      opts.manual,
      '本楼已有生图 tag，没有确认重新生成，本次未改动',
    );
    if (!opts.manual) console.debug(`[柏宝绘] 第 ${floor} 楼已经含有 bbi_image tag，跳过自动分析`);
    return;
  }
  // replace / slot:分析都基于剔除旧 tag 后的正文。写回时 replace 让旧 tag 随之消失,
  // slot 按 seq 原位替换——别的 tag 在写回基底里原样保留。
  // focus 不剔除:旧 tag 在段落口径里整块遮掉(focusStripTags),sourceLine 仍是原文物理行。
  const source = opts.replace || slot ? stripImageTags(rawSource) : rawSource;
  if (!source.trim()) {
    abort(floor, 'empty-source', opts.manual, '本楼正文是空的（或只剩生图 tag），没有可分析的内容');
    return;
  }
  const targetStripTags = focus
    ? focusStripTags(settings.excludes.customStripTags)
    : settings.excludes.customStripTags;
  const preparedTarget = prepareTargetText(source, targetStripTags);
  if (!preparedTarget.segments.length) {
    abort(
      floor,
      'no-target-segments',
      opts.manual,
      '本楼正文清洗后没剩下叙事内容（可能被「剔除标签」名单或思维链/注释规则全删了），没有可分析的段落',
      { sourceLength: source.length },
    );
    return;
  }
  const focusGroups = focus
    ? groupFocusSegments(preparedTarget.segments, focus.lines, focus.notes)
    : null;
  if (focus && !focusGroups?.length) {
    abort(
      floor,
      'focus-invalid',
      true,
      focusGroups ? '没有选中任何段落' : '选中的段落在本楼正文里已找不到，请重新打开选段窗口再选',
    );
    return;
  }

  const chatId = context.getCurrentChatId?.() ?? '';
  if (!chatId) {
    abort(floor, 'missing-chat-id', opts.manual, '当前没有打开的聊天，本次没有生成生图 tag');
    return;
  }
  const swipeId = activeSwipeId(message);
  const identity = `${chatId}\u0000${floor}\u0000${swipeId ?? 'none'}\u0000${textHash(source)}`;
  // 手动是显式意图:即使同一正文自动流程已处理过(比如结论是无需插图)也照跑,
  // 但仍写入 processed,防止自动流程随后对同一正文重复请求。
  if (!opts.manual && processed.has(identity)) {
    diagnostic('runForFloor:skip', { floor, reason: 'already-processed', chatId, swipeId, identity });
    return;
  }
  processed.add(identity);
  diagnostic('runForFloor:start', {
    floor,
    chatId,
    swipeId,
    identity,
    sourceLength: source.length,
    segmentCount: preparedTarget.segments.length,
  });

  const runKey = `${chatId}\u0000${floor}`;
  running.get(runKey)?.abort();
  const controller = new AbortController();
  running.set(runKey, controller);
  const endWork=trackWork(controller);
  // 选段写回的注入结果(新槽位 seq + 旧槽位平移表)与放弃原因。对象壳同 parsed:
  // buildNext 闭包里赋值,直接 let 会被 TS 收窄成 null。
  const focusState: { injection: FocusInjection | null; failure: string } = {
    injection: null,
    failure: '',
  };
  // 选段撤标记只撤自己挂的那几枚(新槽位),同楼旧槽位的待消费标记不动
  const releaseFocusMarks = () => {
    for (const seq of focusState.injection?.newSeqs ?? []) {
      consumeAutoGenerate(chatId, floor, message.swipe_id ?? 0, seq);
    }
  };

  try {
    // 单槽重写:库文本要包含本楼已落档的增量(首次全量分析建的档),否则 AI 会把
    // 已建档角色当新人重写。charTagsBeforeFloor(floor + 1) 正好含本楼(swipe 匹配时生效)。
    const entriesBefore = slot ? charTagsBeforeFloor(floor + 1) : charTagsBeforeFloor(floor);
    // 锁定名(全局库 ⊖ 本聊天基线):AI 的 changes 对这些名字一律无效,库文本里带 [locked] 标记
    const lockedNames = lockedCharTagNames();
    // 纯本地渲染:建档由主请求在同一次输出里完成(changes 的 field="new")
    // 单槽重写:协议强制「恰好 1 张」,并把该槽位当前提示词与其余槽位摘要带给模型
    // (锚住同一个画面、别抢别人的画面)。min/max 要同时覆盖 build 的规则文案与下面的
    // parse 校验,只改一处会自相矛盾。选段同理:恰好每组一张。
    // Snapshot prompt-facing options before awaiting host context.
    const promptBase = {
      ...settings.autoTag,
      prompts: { ...settings.autoTag.prompts },
    };
    const promptOptions = slot
      ? { ...promptBase, minImages: 1, maxImages: 1 }
      : focusGroups
        ? { ...promptBase, minImages: focusGroups.length, maxImages: focusGroups.length }
        : { ...promptBase, wardrobeMode: opts.manual ? promptBase.wardrobeMode : floorModes.get(message) ?? promptBase.wardrobeMode };
    // 协议形态开跑时快照一次:写协议、验收与收尾同一份,用户中途拨开关也不会前后不一
    const profile = autoTagProfile();
    const environment = captureAutoTagEnvironment(profile);
    // Queued rewrites use the view selected at click time, not the old image's view.
    if (slot?.firstPerson !== undefined) environment.nai.firstPerson = slot.firstPerson;
    const renderProfile = captureRenderProfile(environment.nai, environment.backend);
    const tags = settings.excludes.customStripTags;
    const fast = renderProfile.mode !== 'illustration' && environment.nai.comicAnalysisMode === 'fast';
    const useLocks = !slot || !!slot.card;
    const priorTask=waitPreviousWardrobe(chatId,floor);
    if (priorTask)await priorTask;
    controller.signal.throwIfAborted();
    const visual = fast || useLocks && renderProfile.mode !== 'illustration'
      ? readVisualArchive(context.chat, floor, tags, slotMatch ? visualStory(rawSource.slice(0, slotMatch.index), tags).length : undefined,
        { includeLocks: useLocks, includePending: false })
      : undefined;
    const archive = visual;
    const activeLocks = slot?.card && renderProfile.mode !== 'illustration'
      ? readVisualArchive(context.chat,context.chat.length,tags,undefined,{includePending:false}) : visual;
    const outfitLocks = useLocks ? activeLocks?.outfitLocks ?? {} : {};
    const appearanceLocks = useLocks ? activeLocks?.appearanceLocks ?? {} : {};
    const anchors = resolveCharAnchors(fast ? withCurrentHair(entriesBefore,archive?.changes,appearanceLocks) : entriesBefore, lockedNames, renderProfile.mode !== 'illustration', fast, environment.backend !== 'nai' || profile.nl);
    const slotSource = fast && slotMatch ? rawSource.slice(0,slotMatch.index + slotMatch[0].length) : rawSource;
    const wardrobeRef = archive && wardrobeReferences(archive.changes, anchors.entries, slotSource, renderProfile.firstPerson ? context.name1 : undefined);
    const note = [slot ? buildSlotTaskNote(slotSource, slot.seq, undefined, fast, renderProfile.mode === 'comic-v2' ? !!renderProfile.firstPerson : undefined) : focusGroups ? buildFocusTaskNote(focusGroups,false) : buildWholeTaskNote(opts.note ?? '',false),
      fast && !slot && !focusGroups && archive && wardrobeHistory(context.chat,floor,tags,promptOptions.contextMessages,source,anchors.entries,archive.changes,archive.pending),
      !slot && !focusGroups && selectionNote(promptOptions.sceneSelectionRules),
      archive ? visualArchiveNote(fast ? { ...archive, scene: promptOptions.wardrobeMode==='floor' ? archive.scene : undefined, changes: mergeVisualChanges(archive.changes, wardrobeRef) } : { facts:'', pending:'', changes: wardrobeRef! },fast) : '',
      visualLockNote(outfitLocks,appearanceLocks,fast && !slot?.card)].filter(Boolean).join('\n\n');
    const messages = await buildAutoTagMessages(
      context,
      floor,
      promptOptions,
      fast ? null : readBookMemory(floor, context.chat[floor]?.mes ?? '', context.name1),
      preparedTarget,
      anchors.text,
      note,
      profile,
      environment,
      'select-scenes',
      focusGroups?.length ?? 0,
    );
    const channel = getTagGenChannel();
    const comicMode = environment.nai.comicAnalysisMode === 'simple' ? 'simple' : 'standard';
    const reasoningMode = renderProfile.mode !== 'illustration'
      ? environment.nai.comicReasoningByModel?.[comicReasoningKey(channel, comicMode)] ?? 'follow'
      : 'follow';
    // 失败重试:请求异常与「返回无法解析/校验不通过」都视为可重试的异常(后者常见于模型没遵守协议);
    // 中止信号立即收手,不消耗重试。parseImagePlan 对坏输出抛错,「无画面」则是正常返回空数组。
    // 解析/校验放进 validate 回调:不过则请求历史如实记为失败(而非「HTTP 拿到文本」的绿色成功),
    // 错误原样抛回这里走重试——显示与行为同口径。
    const retries = Math.max(0, Math.floor(Number(settings.autoTag.retryCount) || 0));
    let plan: ImagePlan | null = null;
    let lastError = '';
    let rejectedGroundingError = '';
    /**
     * 因**对应性校验**失败而被拒的那一版(JSON 本身合法)。
     *
     * 重试耗尽时拿它兜底:校验是质量守卫,不是可用性闸门——把它当成硬失败,
     * 用户就会一次也拿不到图(初版把省略号摘抄判成幻觉时就出现过这种全灭)。
     * 协议类失败(缺 images、位置不存在、JSON 解析不了)不兜底:那是真的没法用。
     */
    let rejectedByGrounding: ImagePlan | null = null;
    for (let attempt = 0; attempt <= retries && !plan; attempt++) {
      if (controller.signal.aborted) {
        processed.delete(identity);
        return;
      }
      try {
        // parsed 用对象壳装着:validate 闭包写入,await 之后读取——请求成功 + 验收通过才非空。
        // (直接 let 会被 TS 收窄成 null:闭包内的赋值控制流分析看不见。)
        const parsed: { plan: ImagePlan | null } = { plan: null };
        const validate = (raw: string) => {
          if (controller.signal.aborted || settings.autoTag.promptSource !== promptOptions.promptSource) {
            throw new DOMException('提示词来源已切换，取消旧分析结果', 'AbortError');
          }
          const candidate = parseImagePlan(
            raw,
            preparedTarget.segments,
            focusGroups ? 0 : promptOptions.minImages,
            focusGroups ? Number.MAX_SAFE_INTEGER : promptOptions.maxImages,
            undefined,
            renderProfile.mode === 'illustration' ? undefined : { fastLook: fast, wardrobeMode: promptOptions.wardrobeMode, firstPerson: renderProfile.firstPerson },
            environment.backend === 'webui' && environment.apiFlavor === 'metheus',
          );
          if (focusGroups) candidate.images = assignFocusImages(candidate.images, focusGroups, false);
          // 单槽重写忽略本次 changes,不校验建档 nl —— 校验它会为一份会被丢弃的
          // changes 白白消耗重试次数。NAI 关了自然语言时协议不要 nl,也就不验。
          if (
            !slot &&
            profile.naiCharPrompts &&
            profile.nl &&
            candidate.changes.some(change => change.field === 'new' && !change.nl?.trim())
          ) {
            throw new Error('NAI 4.5/V5 建档必须附带 nl 外貌描述');
          }
          // 画面是否真的出自正文:只挡「有依据却对不上/找不到」,依据缺失放过。
          // 放在这里而不是解析里,是因为它要读 preparedTarget.segments,且失败应走重试。
          if (!slot) {
            const grounding = checkImagePlanGrounding(candidate, preparedTarget.segments, promptOptions.grounding);
            if (grounding.ok === false) {
              // 留住这一版:若重试也救不回来,它是唯一能出图的东西(见下方兜底)
              rejectedByGrounding = candidate;
              rejectedGroundingError = grounding.message;
              throw new Error(grounding.message);
            }
          }
          parsed.plan = candidate;
          rejectedByGrounding = null;
          rejectedGroundingError = '';
        };
        // 有重试时给 source 带上第几次,历史里两条记录一眼看出是重试关系
        const source = slot
          ? `重写提示词(第 ${floor} 楼 · 第 ${slot.seq + 1} 张${retries > 0 ? ` · 第 ${attempt + 1} 次` : ''})`
          : focusGroups
            ? `选段 tag(第 ${floor} 楼 · ${focusGroups.length} 组${retries > 0 ? ` · 第 ${attempt + 1} 次` : ''})`
          : retries > 0
            ? `自动 tag(第 ${floor} 楼 · 第 ${attempt + 1} 次)`
            : `自动 tag(第 ${floor} 楼)`;
        // 重试不是「再问一遍」:上一轮为什么被判失败必须告诉模型,否则它会原样再错一次。
        // 只在重试轮追加(首轮没有可说的),且作为独立 user 消息附在原文之后 ——
        // 修改 system 契约会让两轮的口径不一致,历史里也更难对比。
        const attemptMessages = attempt === 0 || !lastError
          ? messages
          : [...messages, { role: 'user' as const, content: `【上一轮的问题】\n${lastError}\n\n请针对上面的问题重写。不要重复同样的错误;正确的做法以系统消息里的规则为准。` }];
        if (channel) {
          const reasoningOverride=comicReasoningOverride(channel,reasoningMode);
          await requestCompletion(channel, attemptMessages, {
            signal: controller.signal,
            source,
            trace:[context.name2,chatId,floor],
            validate,
            ...(reasoningOverride?{reasoningOverride}:{}),
          });
        } else {
          await requestViaMainApi(attemptMessages, {
            signal: controller.signal,
            source,
            trace:[context.name2,chatId,floor],
            validate,
          });
        }
        if (controller.signal.aborted) {
          processed.delete(identity);
          return;
        }
        plan = parsed.plan;
      } catch (error) {
        if (controller.signal.aborted) {
          processed.delete(identity);
          return;
        }
        lastError = error instanceof Error ? error.message : String(error);
        console.warn(`[柏宝绘] 第 ${floor} 楼第 ${attempt + 1}/${retries + 1} 次生成 tag 失败`, error);
      }
    }
    if (controller.signal.aborted || settings.autoTag.promptSource !== promptOptions.promptSource) {
      processed.delete(identity);
      return;
    }
    if (!plan && rejectedByGrounding) {
      // 重试耗尽,但有一版 JSON 合法、只是没通过对应性校验:照样出图,附一条警告。
      // 宁可能有一次画面不够贴切,也不让用户一张图都拿不到 —— 判断失误的代价该由
      // 插件承担(提示+可回退),不该由用户承担(空白)。
      plan = rejectedByGrounding;
      diagnostic('grounding:fallback', { floor, reason: rejectedGroundingError.slice(0, 200) });
      // 单参调用:项目里 toastr 的类型声明只有 1 个形参,双参会多一个 TS2554
      // (既有 40 个基线错误里多数就是这类)。新代码不再扩大该噪音。
      toastr.warning(
        `柏宝绘：画面依据未通过校验，已放行最近一份 JSON 有效方案\n${rejectedGroundingError}${retries > 0 ? `（已重试 ${retries} 次）` : ''}\n继续出图流程。${promptOptions.grounding === 'strict' ? '如要减少校验重试，可在设置改为宽松或关闭。' : '如要停止正文依据校验，可在设置将严格度改为关闭。'}`,
      );
    }
    if (!plan) {
      // 重试耗尽:允许同一正文在后续重新渲染后再试
      processed.delete(identity);
      if (archive && !slot) {
        await saveVisualArchive(floor, chatId, message, swipeId, tags, archive.basis, []).catch(error =>
          diagnostic('runForFloor:visual-archive-error', String(error)));
      }
      toastr.error(
        `${lastError}${retries > 0 ? `(已自动重试 ${retries} 次)` : ''}`,
        '柏宝绘自动 tag 失败',
      );
      return;
    }

    for (const image of plan.images) image.renderProfile = renderProfile;
    if (slot && slotRawTag) {
      const old = parseImageTagContent(slotRawTag);
      for (const image of plan.images) { image.slotId = old.slotId; }
    }
    // 单槽重写不落 changes:首次全量分析已为整楼建过档,这里再应用一次只会产生
    // 重复的建档/变更记录;库文本已含本楼增量(见上面 entriesBefore),AI 照抄即可。
    const planOps = slot || focusGroups ? [] : planChangeOps(plan);
    // 锁定角色(全局库)不接受 AI changes:丢弃,不写入楼层、不参与 @替换。
    // 重放侧 applyCharTagOps 也会按锁定名再拦一次(旧消息里可能已存这类 ops)。
    const effectiveOps = planOps.filter(({op}) => !lockedNames.has(op.name) &&
      (op.kind !== 'set' || !isAppearanceFieldLocked(appearanceLocks,op.name,op.field)));
    const floorOps = effectiveOps.map(item => item.op);
    const previousDelta = readCharTagFloorDelta(message);

    // @占位符按正文位置替换：变化前图片用旧档，变化位置及之后用新档。
    const unknownNames = new Set<string>();
    for (const image of plan.images) {
      // 协议只要 tag 时,模型照写的 nl 一律丢掉(ComfyUI 关自然语言同一口径):
      // 留着它就会照常发送,开关等于没关。渠道锁了方向则统一改记锁定值——出图本就按锁走,
      // 这里只是让 tag 里记的方向与实际画幅一致。
      if (!profile.nl) {
        image.nl = '';
        for (const character of image.characters) character.nl = '';
      }
      if (profile.lockedSize) image.size = profile.lockedSize;
      const tagRes = applyPositionedCharRefs(
        image.tag,
        anchors.entries,
        effectiveOps,
        image.sourceLine,
        'tag',
        lockedNames,
      );
      if (tagRes.text) image.tag = tagRes.text;
      if (image.nl) {
        const nlRes = applyPositionedCharRefs(
          image.nl,
          anchors.entries,
          effectiveOps,
          image.sourceLine,
          'nl',
          lockedNames,
        );
        image.nl = nlRes.text;
        for (const n of nlRes.unknown) unknownNames.add(n);
      }
      for (const character of image.characters) {
        const charTag = applyPositionedCharRefs(
          character.tag,
          anchors.entries,
          effectiveOps,
          image.sourceLine,
          'tag',
          lockedNames,
        );
        character.tag = charTag.text;
        for (const n of charTag.unknown) unknownNames.add(n);
        if (character.nl) {
          const charNl = applyPositionedCharRefs(
            character.nl,
            anchors.entries,
            effectiveOps,
            image.sourceLine,
            'nl',
            lockedNames,
          );
          character.nl = charNl.text;
          for (const n of charNl.unknown) unknownNames.add(n);
        }
      }
      for (const n of tagRes.unknown) unknownNames.add(n);
    }
    if (renderProfile.mode !== 'illustration') {
      finalizeComicPlan(plan, anchors.entries, undefined, lockedNames, archivedOutfits(archive?.changes), !slot && !focusGroups, true, outfitLocks, !slot && renderProfile.mode === 'comic-v2', archive && archivedWear(archive.changes),appearanceLocks);
      if (fast && environment.backend==='nai' && renderProfile.mode==='comic-v2') {
        const locked=protectedCaptions(lockedNames,outfitLocks,appearanceLocks,archive && archivedWear(archive.changes));
        for(const image of plan.images) {
          await fitComicPage(image,environment.nai,{channel,signal:controller.signal,trace:[context.name2,chatId,floor],locked});
          controller.signal.throwIfAborted();
        }
      }
      if (!fast) {
        for (const image of plan.images) if (image.visualState) image.visualState.changes = wardrobeChanges(image.visualState.changes);
        if (plan.visualState) plan.visualState.changes = wardrobeChanges(plan.visualState.changes);
      }
    }
    if (unknownNames.size) {
      // 模型认为这是角色、却没给它建档 —— 该角色在图里将完全没有外貌。
      // 这是漏建档唯一的确定性信号,藏进控制台等于没有,必须让用户看见。
      const names = [...unknownNames].join('、');
      console.warn('[柏宝绘] AI 引用了库里没有的角色占位符,已剥除:', names);
      toastr.warning(`角色「${names}」没有建档，本次画面中缺少其外貌`, '柏宝绘');
    }

    // 单槽重写没给出新提示词:保留原提示词与原图,不替换(空 images 不是错误)。
    if (slot && !plan.images.length) {
      toastr.info('模型没有给出新的提示词，本张保持原样', '柏宝绘');
      return;
    }
    // 没有图片、没有角色变化、也没有旧楼层变化要清理时,保持原来的无写入早退。
    if (!plan.images.length && !floorOps.length && !previousDelta) {
      if (archive && !slot) {
        const points=visualPointsForImages(source,tags,[],true,plan.visualState);
        await saveVisualArchive(floor,chatId,message,swipeId,tags,archive.basis,points);
      }
      if (opts.manual) toastr.info('模型认为本楼没有值得插图的画面', '柏宝绘');
      else console.debug(`[柏宝绘] 第 ${floor} 楼无需插图`);
      return;
    }

    // 先标记本次明确请求的槽位；保存成功即入队，不等待卡片显示。写回失败则撤销。
    // 单槽重写是用户在卡片上的显式意图(同提示词编辑弹窗的「应用并重新生成」),
    // 不受 autoTag.autoGenerate 开关约束,一律 force 出图。
    // 选段的新槽位 seq 要等 buildNext 按落盘那一刻的正文算出来,标记在那里挂(见下)。
    const markSwipeId = message.swipe_id ?? 0;
    const marked =
      plan.images.length > 0 && (settings.autoTag.autoGenerate || !!slot) && !focusGroups;
    if (marked) {
      if (slot) {
        markForAutoGenerate(chatId, floor, markSwipeId, slot.seq, 'force');
      } else {
        for (let seq = 0; seq < plan.images.length; seq++) {
          markForAutoGenerate(chatId, floor, markSwipeId, seq);
        }
      }
    }
    // 正文在 buildNext 里基于「落盘那一刻的真实正文」现算:分析期间别的插件对正文的修改
    // (翻译/润色/追加状态栏/改写句子)全部保留,tag 按叙事行重新定位后照常注入。
    let rebaseNote = '';
    // 选段写回的注入结果(新槽位 seq + 旧槽位平移表)与放弃原因见 focusState(在 try 外声明,
    // catch 里也要靠它撤标记)。
    const charDelta: MessageExtraUpdate = {
      key: BBI_CHAR_EXTRA_KEY,
      value: makeCharTagFloorDelta(floorOps, swipeId ?? 0),
    };
    const result = await applyMessageText(
      floor,
      currentText => {
        // 单槽重写:只替换第 seq 条 tag,正文与其它 tag 一字不动,也不需要位置重定位。
        // 模型返回的 position 在这里刻意不参与——画面钉死在原位,它只负责重写内容。
        // 开跑时快照的原文对不上 = 期间被用户/别的流程改过,放弃覆盖(同提示词编辑弹窗)。
        if (slot) {
          if (parseImageTags(currentText)[slot.seq] !== slotRawTag) return null;
          return replaceImageTagAt(currentText, slot.seq, serializeImageTag(plan.images[0]));
        }
        // 选段:保留旧 tag,在当前正文上增量插入。分析期间正文被改过照样按叙事行重定位
        // (旧 tag 同样遮掉,口径与开跑时一致)。
        if (focusGroups) {
          const rebased = rebaseImagePositions(
            currentText,
            preparedTarget.segments,
            plan.images,
            targetStripTags,
          );
          if (!rebased) return null;
          const injected = injectFocusedTags(currentText, rebased.images);
          if (!injected) return null;
          // 要平移旧槽位时,在途出图认的还是旧 seq,出完会记到别的 tag 头上:让它们先跑完
          const shifted = injected.seqMap.some((next, seq) => next !== seq);
          if (shifted && hasActiveGenInSwipe(chatId, floor, markSwipeId)) {
            focusState.failure =
              '本楼有图片正在生成，插入新 tag 会打乱它们的序号；等这些图出完再选段生成';
            return null;
          }
          rebaseNote = describeRebase(rebased.report);
          focusState.injection = injected;
          // buildNext 同步执行,落盘与触发重水合都在它之后,标记挂在这里来得及
          if (settings.autoTag.autoGenerate) {
            for (const seq of injected.newSeqs) markForAutoGenerate(chatId, floor, markSwipeId, seq);
          }
          return injected.text;
        }
        // replace 路径同样以当前正文为基底剔除旧 tag,不能用旧快照
        const base = opts.replace ? stripImageTags(currentText) : currentText;
        if (!plan.images.length) return base;
        // 请求期间用户/别的插件已经贴过 tag:再注入就是重复,交回 build-failed 走放弃分支
        if (!opts.replace && hasImageTagTrace(currentText)) return null;
        const rebased = rebaseImagePositions(
          base,
          preparedTarget.segments,
          plan.images,
          settings.excludes.customStripTags,
        );
        if (!rebased) return null;
        rebaseNote = describeRebase(rebased.report);
        return injectImageTags(base, rebased.images);
      },
      chatId,
      swipeId,
      message,
      // 单槽不写法:本楼角色增量与其它槽位图片都不归它管,不传 extraUpdate 即保持原样。
      // 选段把旧图的 slotSeq 跟着平移——与正文同一次写回,不留半态。
      slot
        ? undefined
        : focusGroups
          ? currentMessage => {
              const updates: MessageExtraUpdate[] = [];
              const store = readStore(currentMessage);
              const injection = focusState.injection;
              if (store && injection) {
                const next = remapSlotSeqs(store, markSwipeId, injection.seqMap, injection.newSeqs.length);
                if (next !== store) updates.push({ key: BBI_IMAGE_EXTRA_KEY, value: next });
              }
              return updates;
            }
          : charDelta,
      { afterSave: () => {
        if (slot?.card) cancelStreamSlot(plan.images[0]?.slotId);
        if (marked || focusState.injection && settings.autoTag.autoGenerate) startMarkedFloorGeneration(chatId, floor, markSwipeId);
      } },
    );
    if (result === 'saved') {
      if (slot) {
        toastr.success(`已重写第 ${slot.seq + 1} 张的提示词，正在按新提示词出图`, '柏宝绘');
        return;
      }
      if (archive && !focusGroups) {
        const points = visualPointsForImages(source, tags, plan.images, true, plan.visualState);
        await saveVisualArchive(floor, chatId, message, swipeId, tags, archive.basis, points).catch(error => {
          console.warn('[柏宝绘] 当前造型记录保存失败', error);
        });
      }
      const injection = focusState.injection;
      if (injection) {
        // key 口径同 floor/registry.ts(chatId|messageId|swipeId|seq)
        remapCollapsedSeqs(`${chatId}|${floor}|${markSwipeId}|`, injection.seqMap, injection.newSeqs.length);
      }
      recomputeCharTags();
      if (plan.images.length) void ensureFloorRendered(context, message, floor, chatId);
      if (rebaseNote) console.info(`[柏宝绘] 第 ${floor} 楼 tag 位置重定位:${rebaseNote}`);
      if (focusGroups) {
        toastr.success(
          `已为第 ${floor} 楼选中的 ${focusGroups.length} 组段落插入 ${plan.images.length} ${renderProfile.mode !== 'illustration' ? '页漫画分镜' : '个生图 tag'}`,
          '柏宝绘',
        );
      } else if (plan.images.length) {
        toastr.success(
          renderProfile.mode !== 'illustration'
            ? `已在第 ${floor} 楼插入 ${plan.images.length} 页漫画分镜`
            : `已在第 ${floor} 楼插入 ${plan.images.length} 个生图 tag`,
          '柏宝绘',
        );
      } else if (opts.manual) {
        toastr.info('模型认为本楼没有值得插图的画面', '柏宝绘');
      } else {
        console.debug(`[柏宝绘] 第 ${floor} 楼无需插图`);
      }
      return;
    }
    // 撤销标记只撤自己那一枚:clearAutoGenerateForFloor 会连累同楼其它槽位的待消费标记。
    if (marked) {
      if (slot) consumeAutoGenerate(chatId, floor, markSwipeId, slot.seq);
      else clearAutoGenerateForFloor(chatId, floor);
    }
    releaseFocusMarks();
    console.info(`[柏宝绘] 第 ${floor} 楼放弃写入生图 tag：${result}`);
    // 单槽重写的放弃原因与全量不同:正文其它部分改没改不重要,关键是这一条 tag 被改过
    if (slot && result === 'build-failed') {
      toastr.warning('这张图的提示词在生成期间已被改动，本次没有覆盖它', '柏宝绘');
    } else if (focusGroups && result === 'build-failed') {
      toastr.warning(
        focusState.failure || '本楼正文在生成期间被大幅改写，选中的段落已对不上，本次没有写入',
        '柏宝绘',
      );
    } else {
      toastr.warning(ABANDON_REASON[result] ?? '本次没有写入生图 tag', '柏宝绘');
    }
  } catch (error) {
    // 请求失败或被切换聊天取消时允许同一正文在后续重新渲染后重试。
    processed.delete(identity);
    // 异常发生在挂标记之后时(如保存失败回滚),撤销本楼标记,不留残留。
    // 单槽/选段只撤自己挂的:clearAutoGenerateForFloor 会连累同楼其它槽位的待消费标记。
    if (slot) consumeAutoGenerate(chatId, floor, swipeId ?? 0, slot.seq);
    else if (focus) releaseFocusMarks();
    else clearAutoGenerateForFloor(chatId, floor);
    if (controller.signal.aborted) return;
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[柏宝绘] 第 ${floor} 楼自动生成 tag 失败`, error);
    toastr.error(message, '柏宝绘自动 tag 失败');
  } finally {
    endWork();
    if (running.get(runKey) === controller) running.delete(runKey);
  }
}

function cancelAll(): void {
  diagnostic('cancelAll', { scheduled: scheduled.size, running: running.size });
  clearGeneration();
  for (const timer of scheduled) clearTimeout(timer);
  scheduled.clear();
  for (const controller of running.values()) controller.abort();
  running.clear();
  for (const queue of slotQueues.values()) for (const ticket of queue.values()) ticket.cancelled=true;
  slotQueues.clear();waitingSlots.clear();
}

/** Cancel model-backed tag work when the prompt source changes. */
export function cancelAutoTagWork(): void {
  cancelBoundInput?.();
  cancelAll();
  cancelStreamSessions();
}

function scheduleForGeneratedFloor(floor: number, chatId: string): void {
  diagnostic('schedule', { floor, chatId });
  const timer = setTimeout(() => {
    scheduled.delete(timer);
    const currentChatId = getContext()?.getCurrentChatId?.() ?? '';
    diagnostic('schedule:fire', { floor, chatId, currentChatId, sameChat: currentChatId === chatId });
    if (currentChatId !== chatId) return;
    void runForFloor(floor);
  }, 0);
  scheduled.add(timer);
}

/**
 * 楼层按钮的手动入口。replace=true 用于「已有 tag 重新生成」:
 * 剔除旧 tag → 分析 → 写回新 tag(旧 tag 随写回消失,旧图留在卡片历史)。
 */
export async function requestFloorTags(
  floor: number,
  opts: { replace?: boolean; note?: string } = {},
): Promise<void> {
  await runForFloor(floor, { manual: true, replace: opts.replace, note: opts.note });
}

/**
 * 选段生成的手动入口(楼层按钮 → 选段弹窗):只为选中的段落写 tag,相邻段落合成一张,
 * 不相邻的各画一张;本楼旧 tag 与旧图全部保留。lines 是 focusPlan.prepareFocusTarget
 * 口径的 sourceLine(原文物理行号)。
 */
export async function requestFocusedFloorTags(floor: number, selection: FocusSelection): Promise<void> {
  await runForFloor(floor, { manual: true, focus: selection });
}

/**
 * 「AI 重写提示词」的手动入口:只重写并替换第 seq 条 tag(0-based)。
 *
 * 入口在提示词编辑弹窗里(floor/promptEditor.ts)——手改与 AI 改是同一件事的两种手段。
 * 调用方把本函数交给 floor/tagPlanState.ts 的 runTagPlan 托管:请求的生命周期归那个
 * store,**关掉弹窗不中断重写**。
 *
 * 画的仍是原来那个瞬间:写回按 seq 原位替换,模型返回的 position 不参与,措辞口径见
 * slotPlan.buildSlotTaskNote(把该槽位当前提示词喂回去当锚点)。
 * 分析基底剔除全部旧 tag(AI 不该把 tag 当正文),强制输出 1 张;本楼其它 tag 与图片
 * 一字不动,旧图留在该槽位历史里。本次 AI 输出的 changes 一律忽略(首次全量分析时已建档)。
 */
export async function requestSlotTag(floor: number, seq: number, card?: SlotCardOwner): Promise<void> {
  const ctx=getContext(), message=ctx?.chat[floor];
  if (!ctx || !message) return;
  const firstPerson = !!settings.nai.firstPerson;
  const chatId=ctx.getCurrentChatId(), swipe=message.swipe_id??0, original=parseImageTags(message.mes)[seq];
  const key=chatId+'\u0000'+floor;
  const queue=slotQueues.get(key) ?? new Map<number,{cancelled:boolean; task:Promise<void>}>();
  const existing=queue.get(seq);
  if(existing)return existing.task;
  slotQueues.set(key,queue);
  const previous=[...queue.values()].at(-1);
  const ticket={cancelled:false,task:Promise.resolve()};
  queue.set(seq,ticket);
  ticket.task=(async()=>{
    if(previous){
      const waitKey=key+'\u0000'+seq;
      waitingSlots.add(waitKey);
      await previous.task.catch(()=>undefined);
      if(slotQueues.get(key)===queue)waitingSlots.delete(waitKey);
    }
    const live=getContext(), current=live?.chat[floor];
    if(ticket.cancelled || !current || live?.getCurrentChatId()!==chatId || !isSameMessage(current,message) ||
      (current.swipe_id??0)!==swipe || parseImageTags(current.mes)[seq]!==original) return;
    await runForFloor(floor, { manual: true, slot: { seq, card, firstPerson } });
  })().finally(()=>{
    queue.delete(seq);
    if(!queue.size && slotQueues.get(key)===queue)slotQueues.delete(key);
  });
  return ticket.task;
}

export function requestCardSlotTag(floor: number, seq: number, owner: SlotCardOwner): Promise<void> {
  const key=slotKey(owner.chatId,floor,owner.swipeId,seq,parseImageTagContent(owner.rawTag).slotId);
  return awaitTagPlan(key)??runTagPlan(key,()=>requestSlotTag(floor,seq,owner));
}

export function cancelFloorTags(floor: number, seq?:number): void {
  const key=(getContext()?.getCurrentChatId?.() ?? '')+'\u0000'+floor;
  const queue=slotQueues.get(key);
  if(queue){
    for(const [id,ticket] of queue)if(seq===undefined||seq===id)ticket.cancelled=true;
    if(seq!==undefined && queue.keys().next().value!==seq)return;
  }
  running.get(key)?.abort();
}

/** Only pair automatic tagging with the final render of a real ST generation. */
export function bindAutoTagging(): void {
  if (bound) {
    diagnostic('bind:skip', { reason: 'already-bound' });
    return;
  }
  const context = getContext();
  const events = context?.eventTypes;
  if (!context?.eventSource || !events?.GENERATION_STARTED || !events.CHARACTER_MESSAGE_RENDERED) {
    diagnostic('bind:skip', {
      reason: 'missing-events',
      hasContext: Boolean(context),
      hasEventSource: Boolean(context?.eventSource),
      generationStarted: events?.GENERATION_STARTED ?? null,
      characterRendered: events?.CHARACTER_MESSAGE_RENDERED ?? null,
    });
    return;
  }
  bound = true;
  let lastChatId = context.getCurrentChatId();
  let input: StreamInput | undefined;
  let inputGeneration = 0;
  let turnMode=settings.autoTag.wardrobeMode;
  const cancelInput = () => { inputGeneration++; input?.stop(); };
  cancelBoundInput = cancelInput;
  onStopWork(()=>{
    cancelInput();cancelAll();cancelStreamSessions();cancelWardrobeTasks();
    clearAutoGenerateFlags();clearAllGen();
  });
  const finalize = (floor: number, type: unknown, source: string) => {
    const chatId = getContext()?.getCurrentChatId?.() ?? '';
    if (!Number.isInteger(floor) || floor < 0 || !consumeGeneration(chatId, type)) return;
    input?.stop();
    const epoch=workEpoch();
    const message=getContext()?.chat[floor];
    if(message&&turnMode)floorModes.set(message,turnMode);
    if(turnMode==='floor'&&settings.enabled&&settings.autoTag.enabled&&settings.defaultBackend==='nai'&&
       settings.nai.comicMode&&settings.nai.comicAnalysisMode==='fast'&&!isCurrentChatExcluded())
      void enqueueFloorWardrobe(chatId,floor);
    diagnostic('stream:finalize', { chatId, floor, type, source });
    if (settings.autoTag.promptSource !== 'message' && settings.autoTag.streamGen) {
      void reconcileStreamFloor(floor, chatId).then(handled => { if (epoch===workEpoch()&&!handled) scheduleForGeneratedFloor(floor, chatId); })
        .catch(error => { diagnostic('stream:reconcile-failed', String(error)); toastr.warning('流式配图落位失败，正文保持可读，请查看配图日志', '柏宝绘'); });
    } else scheduleForGeneratedFloor(floor, chatId);
  };
  const recover = () => {
    const target = streamRecoveryTarget();
    if (target) finalize(target.floor, target.type, 'completed-story-recovery');
  };
  if (typeof window !== 'undefined' && typeof window.fetch === 'function') {
    input = new StreamInput({ target: window, diagnostic });
    input.install();
    const resume = () => {
      const processor = getContext()?.streamingProcessor;
      diagnostic('stream:visibility', { hidden: document.visibilityState === 'hidden', hasProcessor: !!processor, processorFinished: !!processor?.isFinished });
      if (document.visibilityState !== 'hidden') input?.recover();
    };
    window.addEventListener('focus', resume);
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('pageshow', resume);
    const pagehide = (event: PageTransitionEvent) => {
      if (event.persisted) return;
      input?.dispose();
      window.removeEventListener('focus', resume);
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('pageshow', resume);
      window.removeEventListener('pagehide', pagehide);
    };
    window.addEventListener('pagehide', pagehide);
  }

  diagnostic('bind', {
    generationStarted: events.GENERATION_STARTED,
    characterRendered: events.CHARACTER_MESSAGE_RENDERED,
    generationEnded: events.GENERATION_ENDED ?? null,
    generationStopped: events.GENERATION_STOPPED ?? null,
    chatChanged: events.CHAT_CHANGED,
  });
  context.eventSource.on(
    events.GENERATION_STARTED,
    (type: unknown, options: unknown, dryRun: unknown) => {
      const chatId = getContext()?.getCurrentChatId?.() ?? '';
      const eligible = Boolean(
        chatId && !dryRun && typeof type === 'string' && type !== 'quiet' && type !== 'impersonate',
      );
      diagnostic('GENERATION_STARTED', { chatId, type, dryRun, eligible, options });
      beginGeneration(chatId, type, dryRun);
      if (eligible && settings.autoTag.promptSource !== 'message') {
        turnMode=settings.autoTag.wardrobeMode;
        beginStreamSession(chatId, typeof type === 'string' ? type : 'normal');
        const generation = ++inputGeneration;
        input?.begin({ chatId, type: String(type), remind: remindStoryRequest,
          valid: () => Boolean(generation === inputGeneration && settings.enabled && settings.autoTag.enabled && settings.autoTag.promptSource !== 'message' && settings.autoTag.streamGen && !isCurrentChatExcluded() && getContext()?.getCurrentChatId() === chatId),
          text: feedStreamText, done: finishStreamInput, hostDone: markStreamHostFinished, recover });
      }
    },
  );
  context.eventSource.on(events.STREAM_TOKEN_RECEIVED || 'stream_token_received', (text: unknown) => {
    if (settings.autoTag.promptSource === 'message') return;
    if (typeof text === 'string') { if (input) input.hostText(text); else feedStreamText(text); }
  });
  context.eventSource.on(events.CHARACTER_MESSAGE_RENDERED, (messageId: unknown, type: unknown) => {
    const floor = typeof messageId === 'number' ? messageId : Number(messageId);
    finalize(floor, type, 'message-rendered');
  });
  if (events.GENERATION_ENDED) {
    context.eventSource.on(events.GENERATION_ENDED, (...args: unknown[]) => {
      diagnostic('GENERATION_ENDED', { args, action: 'finish-input-independently-of-render' });
      const processor = getContext()?.streamingProcessor;
      if (processor && !processor.isFinished) return;
      if (input) input.hostDone(); else { markStreamHostFinished(); finishStreamInput(); recover(); }
    });
  }
  if (events.GENERATION_STOPPED) {
    context.eventSource.on(events.GENERATION_STOPPED, (...args: unknown[]) => {
      diagnostic('GENERATION_STOPPED', { args });
      clearGeneration();
      inputGeneration++; input?.stop();
      stopCurrentStream();
    });
  }
  // TT/other extensions can replace fetch after bootstrap. Reattach at the
  // final request-preparation event without reading or changing its payload.
  if (events.CHAT_COMPLETION_SETTINGS_READY) context.eventSource.on(events.CHAT_COMPLETION_SETTINGS_READY, () => input?.install());
  context.eventSource.on(events.MESSAGE_DELETED, () => invalidateStreamOwners());
  context.eventSource.on(events.MESSAGE_SWIPED, () => invalidateStreamOwners());
  context.eventSource.on(events.CHAT_CHANGED, (...args: unknown[]) => {
    diagnostic('CHAT_CHANGED', { args, currentChatId: getContext()?.getCurrentChatId?.() ?? '' });
    const chatId = getContext()?.getCurrentChatId();
    if (chatId !== lastChatId) { inputGeneration++; input?.stop(); cancelAll(); cancelWardrobeTasks(); cancelStreamSessions(chatId); }
    lastChatId = chatId;
  });
}
