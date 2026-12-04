<script setup>
import {onMounted,ref} from 'vue'
import gift from '../../gift.json'
import {deviceInfo} from '#platform'
const data=ref({}),message=ref(''),manual=ref('')
onMounted(async()=>{try{data.value=await deviceInfo()}catch{message.value='暂时读不到手机信息，重新打开试试。'}})
async function copy(){
 const d=data.value
 const lines=['设备型号：'+(d.model||'暂时读不到'),'安卓版本：'+(d.android||'暂时读不到'),'网页显示组件版本：'+(d.web||'暂时读不到'),'应用版本：'+(d.version||'暂时读不到')].join('\n')
 try {await navigator.clipboard.writeText(lines);message.value='复制好了。'}catch{manual.value=lines;message.value='请长按下方文字，选中并复制。'}
}
</script>
<template><section class="gift-section"><RouterLink class="action" to="/settings">返回设置</RouterLink><h1>关于</h1><h2>{{ gift.appName }}</h2><p>版本 {{ data.version || '暂时读不到' }}</p><p>照片和手记都留在这里，只有你选择分享备份时才会送出去。</p><button class="action" @click="copy">复制诊断信息</button><p>只有手机型号和版本信息，里面没有照片和手记。</p><pre v-if="manual">{{ manual }}</pre><p role="status">{{ message }}</p></section></template>
