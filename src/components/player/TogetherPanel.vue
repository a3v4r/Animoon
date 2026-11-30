<template>
  <div class="together">
    <template v-if="!watch.active">
      <b class="head">Смотреть вместе</b>
      <p class="hint">Видео у каждого грузится своё, а пауза, перемотка и серии общие.</p>
      <v-btn block color="secondary" prepend-icon="mdi-plus" @click="watch.create()">Создать комнату</v-btn>
      <div class="or">или войдите по коду</div>
      <form class="join" @submit.prevent="join">
        <input
          v-model="code"
          aria-label="Код комнаты"
          autocapitalize="characters"
          autocomplete="off"
          class="code-input allow-select"
          maxlength="7"
          placeholder="K7Q2MX"
          spellcheck="false"
        >
        <v-btn :disabled="code.trim().length < 6" type="submit" variant="tonal">Войти</v-btn>
      </form>
    </template>

    <template v-else>
      <div class="room-row">
        <div>
          <div class="label">Комната</div>
          <div class="room allow-select">{{ watch.room }}</div>
        </div>
        <button class="ui-btn copy" :title="copied ? 'Скопировано' : 'Скопировать код'" aria-label="Скопировать код" @click="copy">
          <v-icon :icon="copied ? 'mdi-check' : 'mdi-content-copy'" size="18" />
        </button>
      </div>
      <p class="hint" role="status">{{ statusText }}</p>
      <v-btn block prepend-icon="mdi-logout" variant="tonal" @click="watch.leave()">Выйти из комнаты</v-btn>
    </template>

    <p v-if="watch.error" class="error">{{ watch.error }}</p>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { pluralize } from '@/utils/plural'
import { useWatchTogetherStore } from '@/stores/watchTogether'

const watch = useWatchTogetherStore()
const code = ref('')
const copied = ref(false)

const statusText = computed(() => {
  if (watch.status === 'connecting') return 'Подключаемся…'
  if (watch.status === 'reconnecting') return 'Связь пропала, переподключаемся…'
  if (watch.others === 0) return 'Отправьте код другу, и он сможет присоединиться.'
  return `С вами ${watch.others} ${pluralize(watch.others, ['зритель', 'зрителя', 'зрителей'])}.`
})

function join (): void {
  if (watch.join(code.value)) code.value = ''
}

async function copy (): Promise<void> {
  if (!watch.room) return
  try {
    await navigator.clipboard.writeText(watch.room)
    copied.value = true
    window.setTimeout(() => { copied.value = false }, 1500)
  } catch {
  }
}
</script>

<style scoped>
.together {
  width: 300px;
  max-width: calc(100vw - 24px);
  padding: 16px;
  border-radius: 14px;
  background: rgba(14, 16, 22, 0.94);
  backdrop-filter: blur(20px);
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.12), 0 16px 48px rgba(0, 0, 0, 0.5);
}

.head {
  display: block;
  font-size: 15px;
  font-weight: 600;
}

.hint {
  margin: 6px 0 14px;
  font-size: 13px;
  line-height: 18px;
  color: var(--text-2);
}

.or {
  margin: 14px 0 8px;
  font-size: 12px;
  color: var(--text-3);
  text-align: center;
}

.join {
  display: flex;
  gap: 8px;
}

.code-input {
  flex: 1;
  min-width: 0;
  height: 36px;
  padding: 0 12px;
  border: 1px solid var(--glass-line);
  border-radius: 10px;
  outline: none;
  background: rgba(255, 255, 255, 0.06);
  color: var(--text);
  font: inherit;
  font-size: 15px;
  font-weight: 600;
  letter-spacing: 0.12em;
  text-transform: uppercase;
}

.code-input:focus {
  border-color: rgba(92, 225, 230, 0.55);
}

.room-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.label {
  font-size: 12px;
  color: var(--text-3);
}

.room {
  font-family: var(--font-display);
  font-size: 26px;
  font-weight: 700;
  letter-spacing: 0.1em;
}

.copy {
  width: 36px;
  height: 36px;
  display: grid;
  place-items: center;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.08);
  color: var(--text);
}

.copy:focus-visible {
  outline: 2px solid var(--accent);
}

.error {
  margin: 10px 0 0;
  font-size: 13px;
  color: #ff8a80;
}
</style>
