<script setup>
defineProps({ title: String, description: String })
</script>
<template>
  <section><header><h1>{{ title }}</h1><p>{{ description }}</p></header></section>
</template>
