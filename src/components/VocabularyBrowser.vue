<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { browseTagVocabulary, chatu8VocabularyStatus, importTagVocabulary, loadOfficialChatu8Vocabulary, loadTagVocabulary, vocabularySources, type VocabularySource } from '@/state/tagVocabulary';

defineProps<{ selectable?: boolean }>();
const emit = defineEmits<{ pick: [name: string] }>();
const query = ref('');
const source = ref<VocabularySource>('all');
const prefix = ref(false);
const busy = ref(false);
const page = ref(0);
const pageSize = 24;
const results = computed(() => browseTagVocabulary(source.value, query.value, prefix.value));
const pages = computed(() => Math.max(1, Math.ceil(results.value.length / pageSize)));
const current = computed(() => Math.min(page.value, pages.value - 1));
const visible = computed(() => results.value.slice(current.value * pageSize, (current.value + 1) * pageSize));
watch([query, source, prefix], () => { page.value = 0; });
onMounted(() => {
  void loadTagVocabulary();
  void loadOfficialChatu8Vocabulary();
});

async function importFile(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file || busy.value) return;
  busy.value = true;
  try {
    const count = await importTagVocabulary(JSON.parse(await file.text()));
    toastr.success(`新增 ${count} 条自定义词`, '柏宝绘');
  } catch (error) {
    toastr.warning(error instanceof Error ? error.message : '词库读取失败', '柏宝绘');
  } finally { busy.value = false; }
}
</script>

<template>
  <div class="bbi-vocabulary-browser">
    <div class="bbi-vocabulary-controls">
      <input v-model="query" class="bbi-input" placeholder="按中文译名或英文标签筛选" aria-label="筛选词条" />
      <select v-model="source" class="bbi-input" aria-label="词库来源">
        <option v-for="item in vocabularySources" :key="item.id" :value="item.id">{{ item.label }}</option>
      </select>
    </div>
    <label v-if="query.trim()" class="bbi-switch-row">仅匹配开头<input v-model="prefix" type="checkbox" /></label>
    <p v-if="chatu8VocabularyStatus.phase === 'loading'" class="bbi-field-hint" role="status">
      智绘姬原库正在下载（{{ chatu8VocabularyStatus.packs }}/{{ chatu8VocabularyStatus.total }}）。
    </p>
    <p v-else-if="chatu8VocabularyStatus.phase === 'ready'" class="bbi-field-hint">
      智绘姬原词库已加载 {{ chatu8VocabularyStatus.rows.toLocaleString() }} 条。
    </p>
    <div v-else-if="chatu8VocabularyStatus.phase === 'failed'" class="bbi-vocabulary-controls" role="status">
      <span class="bbi-field-hint">智绘姬原库已下载 {{ chatu8VocabularyStatus.packs }}/{{ chatu8VocabularyStatus.total }} 份。</span>
      <button type="button" class="bbi-btn bbi-btn-sm" @click="loadOfficialChatu8Vocabulary(true)">继续下载原词库</button>
    </div>
    <ul v-if="visible.length" class="bbi-vocabulary-entries" aria-label="词库条目">
      <li v-for="tag in visible" :key="tag.name">
        <button v-if="selectable" type="button" class="bbi-btn bbi-btn-sm" @click="emit('pick', tag.name)">{{ tag.name.replace(/_/g, ' ') }}</button>
        <strong v-else>{{ tag.name.replace(/_/g, ' ') }}</strong>
        <span v-if="tag.aliases.length" class="bbi-field-hint">{{ tag.aliases.join(' · ') }}</span>
      </li>
    </ul>
    <p v-else class="bbi-field-hint">{{ query.trim() ? '没有符合条件的词条。' : '这个来源还没有可浏览的词条。' }}</p>
    <div v-if="results.length" class="bbi-vocabulary-controls">
      <button type="button" class="bbi-btn bbi-btn-sm" :disabled="current === 0" @click="page = current - 1">上一页</button>
      <span class="bbi-field-hint">第 {{ current + 1 }} / {{ pages }} 页，共 {{ results.length.toLocaleString() }} 条</span>
      <button type="button" class="bbi-btn bbi-btn-sm" :disabled="current + 1 >= pages" @click="page = current + 1">下一页</button>
    </div>
    <label class="bbi-field-hint">导入自定义词 <input type="file" accept=".json" :disabled="busy" @change="importFile" /></label>
  </div>
</template>

<style scoped>
.bbi-vocabulary-browser { display: grid; gap: 8px; }
.bbi-vocabulary-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.bbi-vocabulary-controls > input { flex: 1 1 14em; }
.bbi-vocabulary-controls > select { flex: 0 1 auto; }
.bbi-vocabulary-entries { margin: 0; padding: 0; list-style: none; }
.bbi-vocabulary-entries > li { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; padding-block: 6px; border-bottom: 1px solid var(--bbi-border, #8884); overflow-wrap: anywhere; }
.bbi-vocabulary-entries .bbi-btn { white-space: normal; text-align: start; }
</style>
