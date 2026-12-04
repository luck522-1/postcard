<script setup>
import {ref,onBeforeUnmount} from 'vue'
import {onBeforeRouteLeave} from 'vue-router'
import {isAndroid,backupUri,shareFiles} from '#platform'
import {exportBackups,importBackup} from '../services/backup'
import {giftState,changeGift} from '../db/gift'
defineProps({reminder:Boolean})
const emit=defineEmits(['changed'])
const busy=ref(false),message=ref(''),confirm=ref(false),pending=ref(null)
let queue, count, snapshot
function release(){if(pending.value) URL.revokeObjectURL(pending.value.url);pending.value=null}
onBeforeUnmount(()=>{release();void queue?.return()})
onBeforeRouteLeave(()=>!busy.value)
async function next(){
 release()
 const {value,done}=await queue.next()
 if(done){queue=null;confirm.value=count>0;message.value=count?'每一份都存好了吗？':'先收藏一张喜欢的明信片吧。';return}
 count++
 pending.value={url:URL.createObjectURL(value.blob),name:value.name}
 message.value='这是第 '+count+' 份，先存好，再继续。'
}
async function backup(){
 if(busy.value)return
 busy.value=true
 try{
  if(!queue){snapshot=(await giftState()).additions;queue=exportBackups();count=0}
  if(isAndroid){
   const files=[]
   message.value='正在把回忆一份份装好…'
   for await(const part of queue) files.push(await backupUri(part.name,part.blob))
   queue=null
   if(!files.length){message.value='先收藏一张喜欢的明信片吧。';return}
   await shareFiles(files)
   confirm.value=true
   message.value='选好去处后，记得看看每一份都存好了。'
  }else await next()
 }catch{await queue?.return();queue=null;message.value='这次还没有备份好。看看手机空间，再点一次试试。'}
 finally{busy.value=false}
}
async function saved(){
 try{await changeGift({lastBackup:Date.now(),backedCount:snapshot});confirm.value=false;message.value='收好了，备份时间也记下了。';emit('changed')}
 catch{message.value='没能记下时间，再点一次试试。'}
}
async function restore(e){
 const files=[...e.target.files];e.target.value=''
 if(!files.length||busy.value)return
 busy.value=true
 let added=0,skipped=0,failed=0
 try{for(const file of files){try{const result=await importBackup(file);added+=result.added;skipped+=result.skipped}catch{failed++}}
 message.value='找回 '+added+' 张，已有或最近删除的 '+skipped+' 张。'+(failed?'有 '+failed+' 份没能打开，请重新选择当时保存的备份。':'')
 emit('changed')
 }finally{busy.value=false}
}
</script>
<template><section class="gift-section" :class="{'gift-reminder':reminder}"><p v-if="reminder">最近的回忆，给它们留一份备份吧。</p><template v-else><h2>备份回忆</h2><p>每个合集会单独装好。换手机时，把存好的每一份都选回来就行。</p></template>
<div class="backup-actions"><template v-if="confirm"><button class="action primary-action" @click="saved">已经存好了</button><button class="action" @click="confirm=false;message=''">还没存好</button></template>
<template v-else><a v-if="pending" class="action" :href="pending.url" :download="pending.name">保存这一份</a><button class="action primary-action" :disabled="busy" @click="backup">{{ pending?'继续下一份':'备份回忆' }}</button>
<label v-if="!reminder && !pending" class="action picker">恢复回忆<input type="file" accept=".zip,application/zip" multiple :disabled="busy" @change="restore"></label></template></div><p role="status">{{ message }}</p></section></template>