<script setup>
defineProps({ name: { type: String, required: true } })
</script>
<template>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <g v-if="name === 'collections'"><rect x="3" y="8" width="18" height="13" rx="2"/><path d="M5 5h14M7 2h10"/></g>
    <g v-else-if="name === 'all'"><rect v-for="([x,y], i) in [[3,3],[14,3],[3,14],[14,14]]" :key="i" :x="x" :y="y" width="7" height="7" rx="1"/></g>
    <path v-else-if="name === 'add'" d="M12 5v14M5 12h14"/>
    <g v-else-if="name === 'settings'"><path d="M4 7h6m5 0h5M4 17h10m5 0h1"/><circle cx="12.5" cy="7" r="2.5"/><circle cx="16.5" cy="17" r="2.5"/></g>
    <path v-else-if="name === 'back'" d="m15 5-7 7 7 7"/>
    <g v-else-if="name === 'more'"><circle v-for="x in [6,12,18]" :key="x" :cx="x" cy="12" r="1"/></g>
    <path v-else-if="name === 'share'" d="M12 15V3m-4 4 4-4 4 4m2 3h1v11H5V10h1"/>
    <path v-else-if="name === 'flip'" d="M3 8h16m-5-5 5 5-5 5m7 3H5m5-5-5 5 5 5"/>
    <path v-else-if="name === 'edit'" d="m4 16-1 5 5-1L21 7l-4-4L4 16Zm11-11 4 4"/>
    <path v-else-if="name === 'heart'" d="M12 20S3.5 15 3.5 9.6a4.6 4.6 0 0 1 8.5-2.4 4.6 4.6 0 0 1 8.5 2.4C20.5 15 12 20 12 20Z"/>
    <g v-else-if="name === 'envelope'"><rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="m3 7 9 7 9-7m-8.8 8s-3.7-1.9-3.7-4a2 2 0 0 1 3.7-1 2 2 0 0 1 3.6 1c0 2.1-3.6 4-3.6 4Z"/></g>
    <g v-else><rect x="2" y="5" width="20" height="14" rx="1.5"/><path d="M12 8v8m3-3h4m-4 3h3M4.5 15l2-3 3 3"/><rect x="16" y="7" width="3" height="3"/></g>
  </svg>
</template>
