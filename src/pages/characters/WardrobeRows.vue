<script setup lang="ts">
import { computed } from 'vue';
import BbiTextarea from '@/components/BbiTextarea.vue';
import VocabularyInput from '@/components/VocabularyInput.vue';
import { GARMENT_CATEGORIES, garmentCategory, garmentState, type GarmentCategory, type GarmentWear } from '@/comic/wardrobe';

type Row = { id:string; phrase:string; category:GarmentCategory; wear:GarmentWear };
const props=defineProps<{items:Row[];locked:boolean}>();
const emit=defineEmits<{add:[slot:GarmentCategory];remove:[id:string];change:[]}>();
const groups=computed(()=>GARMENT_CATEGORIES.map(slot=>({
  slot, rows:props.items.filter(item=>item.category===slot)
})));
function editState(wear:GarmentWear,value:string){
  delete wear.fit;
  delete wear.condition;
  wear.state=value.replace(/[\r\n]+/g,' ')||null;
  emit('change');
}
</script>

<template>
  <section v-for="{slot,rows} in groups" :key="slot" class="wardrobe-group">
    <header>
      <strong>{{ slot }} <small v-if="rows.length">{{ rows.length }}件</small></strong>
      <button v-if="!locked" type="button" class="bbi-btn bbi-btn-sm" :aria-label="'添加'+slot" @click="emit('add',slot)">＋ 添加</button>
    </header>
    <div v-for="item in rows" :key="item.id" class="piece" :class="{off:item.wear.off}">
      <div class="toolbar">
        <select v-model="item.category" class="bbi-input" aria-label="衣物部位" :disabled="locked||item.wear.locked" @change="emit('change')">
          <option v-for="name in GARMENT_CATEGORIES" :key="name">{{ name }}</option>
        </select>
        <button type="button" class="bbi-btn status" :aria-pressed="!!item.wear.off"
          :title="item.wear.off?'点击穿回':'点击脱下'" @click="item.wear.off=!item.wear.off;emit('change')">
          {{ item.wear.off?'○ 已脱下':'● 穿着中' }}
        </button>
        <button type="button" class="bbi-btn pin" :aria-pressed="!!(locked||item.wear.locked)"
          :disabled="locked||(!item.wear.locked&&!item.phrase.trim())"
          :aria-label="locked?'整套已锁定':item.wear.locked?'解锁款式':'锁定款式'" :title="locked?'整套已锁定':item.wear.locked?'解锁款式':'锁定款式'"
          @click="item.wear.locked=!item.wear.locked;emit('change')">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <rect x="4" y="10" width="16" height="12" rx="3"/><path :d="locked||item.wear.locked?'M7 10V7a5 5 0 0 1 10 0v3':'M7 10V7a5 5 0 0 1 10 0'"/><path d="M12 14v4"/>
          </svg>
        </button>
        <button type="button" class="bbi-btn" :disabled="locked||item.wear.locked" @click="emit('remove',item.id)">移除</button>
      </div>
      <VocabularyInput multiline v-model="item.phrase" :label="slot+'款式'" placeholder="衣物款式，可用中文"
        :prefer="slot==='待归类'?undefined:tag=>garmentCategory(tag)===slot"
        :disabled="locked||item.wear.locked" @update:model-value="emit('change')" />
      <BbiTextarea :model-value="garmentState(item.wear)" maxlength="240" aria-label="穿搭状态"
        :placeholder="item.wear.off?'衣物状况，如袖口破损':'穿搭状态，正常时留空'" @update:model-value="editState(item.wear,$event)" />
    </div>
  </section>
</template>

<style scoped>
.wardrobe-group,.piece{min-width:0}
.wardrobe-group header{display:flex;align-items:center;justify-content:space-between;background:color-mix(in srgb,var(--bbi-accent) 9%,var(--bbi-surface));border-inline-start:4px solid var(--bbi-accent);border-radius:5px;padding:4px 7px 4px 10px;min-height:32px}
small{font-size:12px;font-weight:400;color:var(--bbi-ink-muted);margin-left:4px}
.piece{display:grid;grid-template-columns:minmax(0,1fr);gap:5px;padding:9px 4px}
.piece+.piece{border-top:2px solid var(--bbi-line-strong)}
.off{background:color-mix(in srgb,var(--bbi-ink-muted) 7%,transparent)}
.toolbar{display:grid;grid-template-columns:minmax(0,1fr) auto 34px auto;gap:5px;align-items:center}
.toolbar .bbi-btn,.toolbar select{box-sizing:border-box;min-width:0;min-height:34px;padding:3px 6px;font-size:13px;white-space:nowrap}
.toolbar select{width:100%;padding-right:16px}
.toolbar .pin{display:grid;place-items:center}
.pin[aria-pressed=true]{color:var(--bbi-accent);border-color:currentColor}
.toolbar .status{color:var(--bbi-ink-muted)}
.status[aria-pressed=false]{color:#18754e;background:#e4f6ec;border-color:#99d2b6}
.piece :deep(textarea){padding:6px 8px;min-width:0}
@media(max-width:390px){.toolbar{gap:3px}.toolbar .bbi-btn,.toolbar select{padding-inline:3px;font-size:12px}}
</style>
