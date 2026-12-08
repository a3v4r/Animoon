<template>
  <!-- класс rail: utils/tv.ts так находит боковое меню (влево из контента — сюда, вправо — обратно) -->
  <nav class="rail tv-menu" aria-label="Разделы">
    <img class="mark" :src="markUrl" alt="" draggable="false">
    <div class="items" data-nav="list">
      <router-link
        v-for="item in items"
        :key="item.name"
        class="item"
        :class="{ 'rail-item--active': item.name === activeName }"
        :to="{ name: item.name }"
        :aria-current="item.name === activeName ? 'page' : undefined"
      >
        <v-icon class="icon" :icon="item.name === activeName ? item.activeIcon : item.icon" />
        <span class="label">{{ item.title }}</span>
      </router-link>
    </div>
  </nav>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
// ?no-inline: иначе Vite встроит SVG как data:, а CSP img-src его не пустит
import markUrl from '@/assets/brand/mark.svg?no-inline'
import { SECTIONS, SETTINGS_SECTION, type Section } from '@/router/sections'

const SEARCH: Section = { name: 'search', title: 'Поиск', icon: 'mdi-magnify', activeIcon: 'mdi-magnify', keywords: [] }

// «Вместе» на телевизоре нет: комнаты и чат рассчитаны на клавиатуру
const items = [SEARCH, ...SECTIONS.filter(s => s.name !== 'together'), SETTINGS_SECTION]

const route = useRoute()
// со страницы релиза подсвечиваем главную: туда ведёт «Назад» по умолчанию
const activeName = computed(() => (items.some(i => i.name === route.name) ? String(route.name) : 'releases'))
</script>

<style lang="scss" scoped>
@use './u' as *;

.tv-menu {
  position: fixed;
  top: 0;
  bottom: 0;
  left: 0;
  z-index: 20;
  width: u(72);
  display: flex;
  flex-direction: column;
  align-items: stretch;
  padding: u(20) u(12);
  background: var(--bg);
  transition: width 0.15s ease;
}

/* фокус в меню — разворачиваем поверх контента с подписями */
.tv-menu:focus-within {
  width: u(232);
  background: linear-gradient(90deg, rgba(11, 12, 16, 0.98) 70%, rgba(11, 12, 16, 0.9));
  box-shadow: u(24) 0 u(48) rgba(0, 0, 0, 0.6);
}

.mark {
  width: u(32);
  height: u(32);
  margin: 0 auto u(28) u(4);
  align-self: flex-start;
}

.items {
  display: flex;
  flex-direction: column;
  gap: u(6);
}

.item {
  display: flex;
  align-items: center;
  gap: u(14);
  height: u(44);
  padding: 0 u(12);
  border-radius: u(12);
  color: var(--text-3);
  text-decoration: none;
  white-space: nowrap;
  overflow: hidden;
}

.icon {
  flex: none;
  font-size: u(22);
}

.label {
  font-size: u(16);
  font-weight: 600;
  opacity: 0;
}

.tv-menu:focus-within .label {
  opacity: 1;
}

.rail-item--active {
  color: var(--accent);
}

.item:focus {
  outline: none !important;
  background: var(--text);
  color: var(--bg);
}
</style>
