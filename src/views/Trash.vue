<script setup>
import {ref,onMounted,onUnmounted} from 'vue'
import {day,trashItems,restoreItem} from '../db/gift'
const rows=ref([]),message=ref(''),now=ref(Date.now()),busy=ref(false)
let timer
async function refresh(){ try {now.value=Date.now();rows.value=await trashItems()} catch {message.value='暂时打不开，回到设置再试一次吧。'} }
onMounted(()=>{refresh();timer=setInterval(refresh,60000)})
onUnmounted(()=>clearInterval(timer))
async function recover(item){
  busy.value=true
  try {message.value=await restoreItem(item.key)?'已经放回收藏册了。':'这份回忆已经过了七天，可以试试从备份找回。';await refresh()}
  catch {message.value='刚才没能放回去，再点一次试试。'} finally {busy.value=false}
}
</script>
<template><section><RouterLink class="action" to="/settings">返回设置</RouterLink><h1>最近删除</h1><p>七天内，都可以把它们找回来。</p><p v-if="!rows.length">这里还没有待找回的回忆。</p><article class="gift-section" v-for="item in rows" :key="item.key"><h2>{{ item.row.title || item.row.name }}</h2><p>{{ item.kind==='card'?'明信片':'合集' }} · 还可保留 {{ Math.max(1,Math.ceil((item.deletedAt+7*day-now)/day)) }} 天</p><button class="action primary-action" :disabled="busy" @click="recover(item)">放回收藏册</button></article><p role="status">{{ message }}</p></section></template>
