<script setup lang="ts">
import BbiTextarea from './BbiTextarea.vue';
import { computed, nextTick, ref } from 'vue';
import { fieldVocabularyCandidates, loadOfficialChatu8Vocabulary, loadTagVocabulary, type VocabularyPreference } from '@/state/tagVocabulary';

const model = defineModel<string>({ default: '' });
const props = defineProps<{
  multiline?: boolean;
  id?: string;
  label?: string;
  placeholder?: string;
  disabled?: boolean;
  prefer?: VocabularyPreference;
}>();
const emit = defineEmits<{ focus: [] }>();
const single = ref<HTMLInputElement>();
const multi = ref<InstanceType<typeof BbiTextarea>>();
const input = computed(()=>single.value??multi.value?.element);
const open = ref(false);
const cursor = ref(0);
const match = computed(() => open.value && !props.disabled
  ? fieldVocabularyCandidates(model.value, cursor.value, props.prefer) : undefined);

function suggest(event: Event) {
  if ((event as InputEvent).isComposing || !input.value) return;
  cursor.value = input.value.selectionStart ?? input.value.value.length;
  open.value = true;
  if (/[a-z\p{Script=Han}]/iu.test(input.value.value)) {
    void loadTagVocabulary();
    void loadOfficialChatu8Vocabulary();
  }
}

function dismiss(event: FocusEvent) {
  if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) open.value = false;
}

async function pick(name: string) {
  const current = match.value;
  if (!current || props.disabled) return;
  const label = name.replace(/_/g, ' ');
  model.value = model.value.slice(0, current.start) + label + model.value.slice(current.end);
  open.value = false;
  await nextTick();
  input.value?.focus();
  input.value?.setSelectionRange(current.start + label.length, current.start + label.length);
  open.value = false;
}
</script>

<template>
  <div class="bbi-vocabulary-input" @focusout="dismiss">
    <BbiTextarea v-if="multiline" ref="multi" v-model="model" :id="id" :aria-label="label"
      :placeholder="placeholder" :disabled="disabled" autocomplete="off"
      @focus="emit('focus'); suggest($event)" @input="suggest" @compositionend="suggest"
      @click="suggest" @keyup.left="suggest" @keyup.right="suggest"
      @keydown.esc.stop="open = false" />
    <input v-else ref="single" :id="id" v-model="model" class="bbi-input" type="text" :aria-label="label"
      :placeholder="placeholder" :disabled="disabled" autocomplete="off"
      @focus="emit('focus'); suggest($event)" @input="suggest" @compositionend="suggest"
      @click="suggest" @keyup.left="suggest" @keyup.right="suggest"
      @keydown.esc.stop="open = false" />
    <ul v-if="match?.tags.length" class="bbi-vocabulary-results" aria-label="标签候选">
      <li v-for="tag in match.tags" :key="tag.name">
        <button type="button" class="bbi-btn bbi-btn-sm" @mousedown.prevent @click="pick(tag.name)">
          {{ tag.name.replace(/_/g, ' ') }}{{ tag.translation ? ' · ' + tag.translation : '' }}
        </button>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.bbi-vocabulary-input { min-width: 0; }
.bbi-input { width: 100%; }
.bbi-vocabulary-results { display: flex; flex-wrap: wrap; gap: 4px; padding: 0; margin: 6px 0 0; list-style: none; }
.bbi-vocabulary-results > li { max-width: 100%; }
.bbi-vocabulary-results .bbi-btn { white-space: normal; overflow-wrap: anywhere; text-align: start; }
</style>
