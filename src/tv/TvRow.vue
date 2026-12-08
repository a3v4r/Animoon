<template>
  <!-- data-nav-block: при переходе в ряд страница прокручивается так, чтобы был виден и заголовок -->
  <section class="tv-row" data-nav-block>
    <h2 class="row-title">{{ title }}<span v-if="subtitle" class="row-sub">{{ subtitle }}</span></h2>
    <div class="tv-track" data-nav="row">
      <slot />
    </div>
  </section>
</template>

<script setup lang="ts">
defineProps<{ title: string, subtitle?: string }>()
</script>

<style lang="scss" scoped>
@use './u' as *;

.tv-row + .tv-row {
  margin-top: u(14);
}

.row-title {
  display: flex;
  align-items: baseline;
  gap: u(12);
  font-size: u(18);
  font-weight: 700;
}

.row-sub {
  color: var(--text-3);
  font-size: u(14);
  font-weight: 500;
}
</style>
