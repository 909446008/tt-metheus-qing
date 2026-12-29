<script setup lang="ts">
import { stopWork, workCount } from '@/state/workControl';
</script>
<template>
  <button v-if="workCount" class="bbi-stop-work" type="button" aria-label="停止全部柏宝绘生成任务"
    title="停止全部提示词分析、穿搭维护和图片生成" @click.stop="stopWork"><span aria-hidden="true"></span><slot/></button>
</template>
<style scoped>
.bbi-stop-work{display:inline-flex;align-items:center;justify-content:center;gap:5px;min-width:36px;min-height:36px;flex-shrink:0;border:1px solid #c64d40;border-radius:18px;background:var(--bbi-surface,#fff);color:#c64d40;cursor:pointer;padding:5px;font-size:12px;pointer-events:auto}
span{position:relative;width:21px;height:21px;display:grid;place-items:center}
span:before{content:'';width:9px;height:9px;background:currentColor;border-radius:2px}
span:after{content:'';position:absolute;inset:0;border-radius:50%;border:2px solid currentColor;border-right-color:transparent;animation:bbi-running 1s linear infinite}
@keyframes bbi-running{to{transform:rotate(360deg)}}
@media(prefers-reduced-motion:reduce){span:after{animation:none}}
</style>
