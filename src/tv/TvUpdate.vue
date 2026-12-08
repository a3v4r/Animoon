<template>
  <div
    v-if="open"
    class="update"
    data-nav-modal
    role="dialog"
    aria-modal="true"
    aria-labelledby="tv-update-title"
    @keydown.esc.stop="hide"
  >
    <div class="box">
      <h2 id="tv-update-title" class="title font-display">{{ title }}</h2>
      <p class="sub" :class="{ 'sub--error': updater.installError }">{{ sub }}</p>
      <div v-if="updater.status === 'downloading'" class="bar" :class="{ 'bar--wait': updater.progress == null }">
        <span :style="{ width: updater.progress != null ? `${updater.progress * 100}%` : undefined }" />
      </div>
      <div ref="actionsEl" class="actions" data-nav="row">
        <template v-if="updater.status === 'available'">
          <button class="ui-btn tv-btn tv-btn--primary" type="button" @click="updater.install">
            {{ updater.installError ? 'Повторить' : 'Обновить' }}
          </button>
          <button class="ui-btn tv-btn" type="button" @click="later">Позже</button>
        </template>
        <template v-else-if="updater.status === 'ready'">
          <button class="ui-btn tv-btn tv-btn--primary" type="button" @click="updater.finish">Установить</button>
          <button class="ui-btn tv-btn" type="button" @click="hide">Скрыть</button>
        </template>
        <!-- пока качается, окно можно убрать: установщик откроется сам -->
        <button v-else class="ui-btn tv-btn" type="button" @click="hide">Скрыть</button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useUpdateText } from '@/composables/useUpdateText'
import { useUpdaterStore } from '@/stores/updater'

/**
 * Обновление на ТВ: окно поверх экрана, управляется пультом. Нашлась версия — предлагаем обновить,
 * дальше прогресс скачивания и системный установщик Android. В плеере не показываем.
 */
const updater = useUpdaterStore()
const { title, sub } = useUpdateText()
const route = useRoute()

const hidden = ref(false)
const actionsEl = ref<HTMLElement | null>(null)
let focusBefore: HTMLElement | null = null

const open = computed(() => updater.showBanner && !hidden.value && route.meta.fullscreenLayout !== true)

function hide (): void {
  hidden.value = true
}

function later (): void {
  updater.dismiss()
}

// ошибка или новая версия — окно снова нужно
watch(() => [updater.installError, updater.version], () => { hidden.value = false })

// кнопки меняются вместе со статусом: фокус на первую, иначе он останется на исчезнувшей
watch([open, () => updater.status], async ([isOpen], [wasOpen]) => {
  if (isOpen && !wasOpen) focusBefore = document.activeElement instanceof HTMLElement ? document.activeElement : null
  if (!isOpen) {
    if (wasOpen) focusBefore?.focus()
    return
  }
  await nextTick()
  if (!actionsEl.value?.contains(document.activeElement)) actionsEl.value?.querySelector('button')?.focus()
})
</script>

<style lang="scss" scoped>
@use './u' as *;

.update {
  position: fixed;
  inset: 0;
  z-index: 3000;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(5, 6, 9, 0.82);
}

.box {
  width: u(440);
  padding: u(28) u(32);
  border-radius: u(16);
  background: var(--surface);
  box-shadow: inset 0 0 0 1px var(--line-2);
}

.title {
  margin-bottom: u(8);
  font-size: u(22);
  font-weight: 600;
}

.sub {
  margin-bottom: u(20);
  color: var(--text-2);
  font-size: u(15);
  line-height: 1.45;
}

.sub--error {
  color: var(--warm);
}

.bar {
  height: u(6);
  margin: u(-8) 0 u(20);
  overflow: hidden;
  border-radius: u(3);
  background: rgba(var(--fg-rgb), 0.12);

  span {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: var(--accent);
    transition: width 0.3s;
  }
}

/* пока размер файла неизвестен — бегущая полоска */
.bar--wait span {
  width: 30%;
  animation: wait 1.2s ease-in-out infinite;
}

@keyframes wait {
  from { transform: translateX(-100%); }
  to { transform: translateX(340%); }
}

.actions {
  display: flex;
  gap: u(12);
}
</style>
