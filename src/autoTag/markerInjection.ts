import { getContext, type STEventSource } from '@/st/context';
import { settings, isCurrentChatExcluded } from '@/state/settings';
import { STREAM_SCENE_SUBJECT_RULE, SCENE_PRIORITY, selectionNote } from './sceneRules';

const KEY = 'bbi_stream_marker_rule';
let warned = false;
let eligibleGeneration = false;
let generationRule = '';
let generationCountRule = '';
let messageGenerationRule = '';
let generationReminder = '';
const REMINDER = '【柏宝绘·正文提醒】';
const COUNT_HEADER = '【本次配图数量约束（柏宝绘）】';
const bound = new WeakSet<STEventSource>();
const enabled = () => Boolean(settings.enabled && settings.autoTag.enabled && !isCurrentChatExcluded());
const active = () => enabled() && (settings.autoTag.promptSource === 'message' || settings.autoTag.streamGen);
export function markerCountRuleText(min: number, max: number): string {
  const count = min === max ? '必须恰好 ' + max + ' 个标记' : min === 0
    ? '最多 ' + max + ' 个标记，没有值得绘制的事件可以不放标记'
    : '共 ' + min + '~' + max + ' 个标记，至少 ' + min + ' 个，最多 ' + max + ' 个';
  return [COUNT_HEADER,
    '本楼' + count + '，按漫画页计，不按画格计。数量和选图以本规则为准。',
    '规划剧情时按各段重要性分配张数，给后续重点留足名额，不输出计划。全楼从01连续编号，随剧情调整，收尾前核对，禁止末尾堆图。',
    '角色首次亮相或换装若有衣着描写，先写清穿搭再放对应标记。',
    SCENE_PRIORITY, STREAM_SCENE_SUBJECT_RULE, selectionNote(settings.autoTag.sceneSelectionRules),
  ].filter(Boolean).join('\n');
}
export function markerRuleText(min: number, max: number): string {
  return ['【正文配图标记规则】',
    '只在正式正文对应段落后单独一行写 [img: 01 中文画面意图]，30字内写清主体及可见动作或状态，不写英文tag。',
    markerCountRuleText(min, max),
  ].join('\n');
}
export function messagePromptRuleText(min: number, max: number): string {
  return `【正文生图标签规则｜柏宝绘】
生成正式剧情正文时，只在确有值得绘制的视觉瞬间时，于对应段落后另起一行输出完整标签。格式依次为开标签 <bbi_image>、基于当前画面的英文自然语言 caption 或英文视觉关键词、必填的 <size>portrait</size> 或 <size>landscape</size>、闭标签 </bbi_image>。提示词必须是能直接用于生图的具体画面内容；构图、光线和审美按正文与既有设定决定，不预设固定画风。
每个独立画面最多输出一个标签；只输出完整闭合的 <bbi_image>…</bbi_image>，不输出 [img:]、JSON、代码围栏、额外说明或“提示词如下”等文字。上下文里的既有标签只作连续性参考，不要照抄或重复已经有标签的画面。没有值得绘制的画面时输出零个标签，不为凑数编造内容。
本次最多 ${max} 个新标签；${min > 0 ? `有足够清晰且互不重复的视觉事件时，以 ${min}～${max} 个为目标，` : ''}标签只放视觉提示词和 size 字段。不要解释或复述本规则。`;
}
export function syncMarkerInjection(): void {
  const ctx = getContext();
  if (ctx?.setExtensionPrompt) {
    try {
      const content = !active() || !eligibleGeneration ? ''
        : settings.autoTag.promptSource === 'message' ? messageGenerationRule : generationRule;
      ctx.setExtensionPrompt(KEY, content, 1, 1, false, 0, () => eligibleGeneration && active());
    } catch (error) { console.warn('[BBI][AutoTagDebug] marker-inject:register-failed', String(error)); }
  } else if (active() && !ctx?.eventTypes.GENERATE_AFTER_DATA && !warned) {
    warned = true; toastr.info('当前客户端未提供标记注入接口，请更新客户端以使用自动注入', '柏宝绘');
  }
}

function messageText(message: Record<string, unknown>): string {
  if (typeof message.content === 'string') return message.content;
  if (!Array.isArray(message.content)) return '';
  return message.content.map(part => part && typeof part === 'object' && typeof part.text === 'string' ? part.text : '').join('\n');
}

// Presets may move the entire system prompt into tool descriptions after assembly.
// Only touch the transport's parsed copy, never the chat or the preset's message array.
export function remindStoryRequest(body: { messages?: unknown }, raw: string): boolean {
  if (!generationReminder || !eligibleGeneration || !active() || !raw.includes(COUNT_HEADER) || !Array.isArray(body.messages)) return false;
  for (let i = body.messages.length - 1; i >= 0; i--) {
    const message = body.messages[i];
    if (message?.role === 'tool' || message?.tool_calls?.length) return false;
    if (message?.role !== 'user') continue;
    if (messageText(message).includes(REMINDER)) return false;
    const suffix = '\n\n' + generationReminder;
    if (typeof message.content === 'string') message.content += suffix;
    else if (Array.isArray(message.content) && message.content.some((part: { type?: string }) => part?.type === 'text')) {
      message.content.push({ type: 'text', text: generationReminder });
    } else return false;
    return true;
  }
  return false;
}

/** Generate emits this after assembly; generateRaw tag requests do not. */
export function ensureMarkerInRequest(data: unknown, dryRun: unknown): boolean {
  if (!eligibleGeneration || dryRun || !active() || !data || typeof data !== 'object') return false;
  const request = data as { prompt?: unknown; messages?: unknown };
  // TauriTavern/SillyTavern Generate emits { prompt: ChatMsg[] }, before sendOpenAIRequest builds { messages }.
  const messages = Array.isArray(request.prompt) ? request.prompt : request.messages;
  if (!Array.isArray(messages)) return false; // Text completion retains its native extension prompt path.
  if (settings.autoTag.promptSource === 'message') {
    if (!messageGenerationRule) return false;
    const present = messages.some(message => message && typeof message === 'object' &&
      ['system', 'developer'].includes(message.role) && messageText(message).includes(messageGenerationRule));
    if (present) return true;
    let at = messages.length;
    while (at > 0 && messages[at - 1]?.role === 'assistant') at--;
    messages.splice(at, 0, { role: 'system', content: messageGenerationRule });
    console.info('[BBI][AutoTagDebug] marker-inject:verified', JSON.stringify({ path: 'message-image-prompts', messages: messages.length }));
    return true;
  }
  const rulePresent = messages.some(message => message && typeof message === 'object' &&
    ['system', 'developer'].includes(message.role) && /【正文配图标记/.test(messageText(message)) && /\[img:/.test(messageText(message)));
  if (rulePresent) {
    // Reuse the world's drawing rules, but don't let their old count or word density
    // silently replace this generation's frozen plugin range. Never edits the book.
    const countPresent = messages.some(message => message && typeof message === 'object' &&
      ['system', 'developer'].includes(message.role) && messageText(message).includes(generationCountRule));
    if (countPresent) {
      console.info('[BBI][AutoTagDebug] marker-inject:verified', JSON.stringify({ path: 'existing-rule', messages: messages.length }));
      return true;
    }
  }
  // Keep all existing messages and their order, including assistant prefills.
  let at = messages.length;
  while (at > 0 && messages[at - 1]?.role === 'assistant') at--;
  messages.splice(at, 0, { role: 'system', content: rulePresent ? generationCountRule : generationRule });
  console.info('[BBI][AutoTagDebug] marker-inject:verified', JSON.stringify({ path: rulePresent ? 'count-override' : 'final-request', messages: messages.length }));
  return true;
}

export function bindMarkerInjection(): void {
  const ctx = getContext();
  if (!ctx?.eventSource || bound.has(ctx.eventSource)) return;
  bound.add(ctx.eventSource);
  ctx.eventSource.on(ctx.eventTypes.GENERATION_STARTED, (type: unknown, _options: unknown, dryRun: unknown) => {
    eligibleGeneration = !dryRun && typeof type === 'string' && type !== 'quiet' && type !== 'impersonate';
    const { minImages: min, maxImages: max } = settings.autoTag;
    const isMessageSource = settings.autoTag.promptSource === 'message';
    generationReminder = eligibleGeneration && !isMessageSource && settings.autoTag.streamGen && max > 0
      ? `${REMINDER}正式正文按剧情轻重配图，重点互动可连续多图。段后独立一行 [img: 01 中文画面意图]，连续编号，整楼合计${min === max ? '恰好' + max : min + '~' + max}个，含已写标记。保持原输出格式。`
      : '';
    generationRule = eligibleGeneration && !isMessageSource && settings.autoTag.streamGen
      ? markerRuleText(min, max) : '';
    generationCountRule = eligibleGeneration && !isMessageSource && settings.autoTag.streamGen
      ? markerCountRuleText(min, max) : '';
    messageGenerationRule = eligibleGeneration && isMessageSource
      ? messagePromptRuleText(min, max) : '';
    syncMarkerInjection(); // Restore rules cleared by the host since plugin startup.
  });
  ctx.eventSource.on(ctx.eventTypes.GENERATE_AFTER_DATA || 'generate_after_data', ensureMarkerInRequest);
  for (const event of [ctx.eventTypes.GENERATION_ENDED, ctx.eventTypes.GENERATION_STOPPED, ctx.eventTypes.CHAT_CHANGED]) {
    if (event) ctx.eventSource.on(event, () => {
      eligibleGeneration = false; generationRule = ''; generationCountRule = ''; messageGenerationRule = ''; generationReminder = ''; syncMarkerInjection();
    });
  }
}
