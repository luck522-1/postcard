<script setup>
import {ref,onMounted} from 'vue'
import {deviceInfo} from '#platform'
import {listCards,database} from '../db/postcards'
import {giftState} from '../db/gift'
import BackupPanel from '../components/BackupPanel.vue'
const stats=ref(null),free=ref(null),last=ref(0),error=ref('')
function size(n){return new Intl.NumberFormat('zh-CN',{maximumFractionDigits:1}).format(n/(n>=1073741824?1073741824:1048576))+(n>=1073741824?' GB':' MB')}
async function refresh(){
 try{
  const [cards,db,state]=await Promise.all([listCards(),database(),giftState()])
  const removed=(await db.getAll('trash')).filter(x=>x.kind==='card').map(x=>x.row)
  const all=cards.concat(removed)
  let bytes=all.reduce((sum,c)=>sum+c.size,0)
  const tx=db.transaction('thumbs');let cursor=await tx.store.openCursor()
  while(cursor){bytes+=cursor.value.size;cursor=await cursor.continue()}
  stats.value={count:cards.length,bytes};last.value=state.lastBackup
  error.value=''
 }catch{error.value='暂时读不到收藏数量，重新打开设置试试。'}
 try{free.value=(await deviceInfo()).free??null}catch{free.value=null}
}
onMounted(refresh)
</script>
<template><section><header><h1>设置</h1></header><div class="storage-settings"><section><h2>你的收藏</h2><p v-if="stats">已收藏 {{ stats.count }} 张 · 照片约占 {{ size(stats.bytes) }}（含最近删除）</p><p>{{ free===null?'手机剩余空间可以在系统设置里查看。':'手机还剩 '+size(free) }}</p><p role="alert">{{ error }}</p></section>
<section><p>上次备份时间：{{ last?new Date(last).toLocaleString('zh-CN'):'还没有备份过' }}</p><BackupPanel @changed="refresh"/></section>
<section class="gift-section"><RouterLink class="action" to="/trash">最近删除</RouterLink><RouterLink class="action" to="/letter">再读一次那封信</RouterLink><RouterLink class="action" to="/about">关于</RouterLink></section>
<p>照片和手记只留在这台设备，备份由你自己保管。</p></div></section></template>