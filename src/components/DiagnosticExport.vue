<script setup lang="ts">
import { computed,ref,watch } from 'vue';
import ModalMask from './ModalMask.vue';
import { getContext,isAiStoryMessage } from '@/st/context';
import { profile,profiles,redact } from '@/autoTag/trace';
import { settings } from '@/state/settings';
import { readVisualArchive,visualStory } from '@/autoTag/visualArchive';
import { stripPlanning } from '@/autoTag/clean';
import { parseImageTags,parseImageTagContent } from '@/st/imageTagRegex';
import { readStore,latestEntry,promptHash } from '@/floor/storage';
import { copyText } from '@/st/clipboard';
import { PLUGIN_VERSION } from '@/version';

const ctx=getContext(),chat=ctx?.getCurrentChatId()??'';
const live=profile(ctx?.name2||'当前角色',chat);
const groups=profiles(),selected=ref(live.key),group=computed(()=>groups.find(g=>g.key===selected.value)!);
const isLive=computed(()=>group.value.key===live.key);
const includeStory=ref(false),includeTags=ref(false),includeLooks=ref(false),includeReply=ref(false);
const picked=ref<number[]>([]),preview=ref('');
const floors=computed(()=>[...new Set([...group.value.events.map(e=>e.floor),...(isLive.value?ctx?.chat.flatMap((m,i)=>isAiStoryMessage(m)?[i]:[])??[]:[])])].sort((a,b)=>b-a));
function recent(n:number){picked.value=floors.value.slice(0,n);preview.value=''}
recent(3);
watch([selected,picked,includeStory,includeLooks,includeTags,includeReply],()=>{preview.value=""},{deep:true});
function build(){
  const {card,chat,events}=group.value;
  const {streamGen,streamAnalysisBatchSize,streamAnalysisConcurrency,contextMessages,minImages,maxImages,supplementImages,wardrobeMode}=settings.autoTag;
  const tags=settings.excludes.customStripTags;
  const rows=[...picked.value].sort((a,b)=>a-b).map(floor=>{
    const m=isLive.value&&ctx?.getCurrentChatId()===chat&&(ctx.name2||'当前角色')===card?ctx.chat[floor]:undefined;
    const trace=events.filter(e=>e.floor===floor).map(({reply,...rest})=>includeReply.value?{...rest,reply}:rest);
    if(!m||!ctx)return {floor,trace};
    const images=parseImageTags(m.mes).map((raw,index)=>{
      const c=parseImageTagContent(raw);
      const saved=!!latestEntry(readStore(m),m.swipe_id??0,promptHash(raw),index,c.slotId);
      return {number:index+1,status:saved?'有存档':c.tag.trim()&&!c.pending?'有提示词无匹配图片':'待分析',
        ...(includeTags.value?{prompt:c}:{})};
    });
    const archive=(end:number)=>readVisualArchive(ctx.chat,end,tags,undefined,{includePending:false}).changes;
    return {floor,swipe:m.swipe_id??0,images,trace,
      ...(includeStory.value?{story:stripPlanning(visualStory(m.mes,tags))}:{}),
      ...(includeLooks.value?{before:archive(floor),after:archive(floor+1)}:{})};
  });
  return JSON.stringify({format:'bbi-diagnostic-1',exported:new Date().toISOString(),version:PLUGIN_VERSION,
    card:redact(card),chat:redact(chat),currentSettings:{wardrobeMode,streamGen,streamAnalysisBatchSize,streamAnalysisConcurrency,contextMessages,minImages,maxImages,supplementImages},
    rows},(_,v)=>typeof v==='string'?redact(v):v,2);
}
function download(){
  const url=URL.createObjectURL(new Blob([build()],{type:'application/json'}));
  const link=document.createElement('a');link.href=url;
  link.download='柏宝绘诊断-'+group.value.card.replace(/[^\w\u4e00-\u9fa5-]/g,'_')+'-'+Date.now()+'.json';
  link.click();setTimeout(()=>URL.revokeObjectURL(url),60000);
}
defineEmits(['close']);
</script>
<template>
  <ModalMask :open="true" @close="$emit('close')">
    <section class="bbi-modal diagnostic" role="dialog" aria-label="导出诊断">
      <header class="bbi-modal-head"><strong>诊断记录</strong><button type="button" class="bbi-btn" @click="$emit('close')">关闭</button></header>
      <select class="bbi-input" aria-label="角色卡和聊天" v-model="selected" @change="recent(3)">
        <option v-for="g in groups" :key="g.key" :value="g.key">{{ g.card }} · {{ g.chat }} {{ g.key===live.key?'（当前）':'' }}</option>
      </select>
      <p>默认导出版本、卡名、聊天名、当前生图设置和所选楼层的任务耗时与结果。记录仅在本次运行中保留，最多 12 个聊天，每个最近 150 条。</p>
      <p v-if="!isLive">其他聊天仅有运行记录。打开对应聊天后，可导出图片状态、正文和档案。</p>
      <div class="actions"><button class="bbi-btn" @click="recent(3)">最近三楼</button><button class="bbi-btn" @click="recent(floors.length)">全选</button><button class="bbi-btn" @click="recent(0)">清空</button></div>
      <div class="floors"><label v-for="f in floors" :key="f"><input type="checkbox" v-model="picked" :value="f">{{ f }} 楼 · {{ group.events.filter(e=>e.floor===f).length }} 条记录</label></div>
      <p v-if="!floors.length">暂无记录，请先打开聊天。</p>
      <strong>可选内容，可能包含私人剧情，请预览后分享</strong>
      <label v-if="isLive"><input type="checkbox" v-model="includeLooks">楼前与楼后人物档案（排查穿搭）</label>
      <label v-if="isLive"><input type="checkbox" v-model="includeTags">图片提示词（含人物栏和负面词）</label>
      <label v-if="isLive"><input type="checkbox" v-model="includeStory">AI 正文</label>
      <label><input type="checkbox" v-model="includeReply">副 AI 返回文本（最近约 40 万字符，单条最多 2.4 万）</label>
      <textarea v-if="preview" class="bbi-input" readonly rows="6" :value="preview" @focus="($event.target as HTMLTextAreaElement).select()"/>
      <div class="actions"><button class="bbi-btn" :disabled="!picked.length" @click="preview=build()">预览</button>
      <button class="bbi-btn" :disabled="!picked.length" @click="preview=build();copyText(preview,'诊断记录已复制')">复制</button>
      <button class="bbi-btn bbi-btn-primary" :disabled="!picked.length" @click="download">导出 JSON</button></div>
    </section>
  </ModalMask>
</template>
<style scoped>
.diagnostic{display:grid;gap:12px;max-width:min(95vw,590px);max-height:85dvh;overflow:auto;overflow-wrap:anywhere}
.diagnostic>*{min-width:0}.diagnostic label,.actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.diagnostic input[type=checkbox]{width:16px;height:16px;flex:none;margin:0}
.floors{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));max-height:145px;overflow:auto;gap:8px}
.diagnostic p{margin:0;color:var(--bbi-ink-soft);font-size:13px}
</style>
