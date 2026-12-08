<template>
  <div class="tv-page settings">
    <h1 class="tv-title">Настройки</h1>

    <section class="block">
      <h2 class="block-title">Аккаунт</h2>
      <div class="row">
        <div class="row-text">
          <template v-if="account.isAuthorized">Вы вошли как <b>{{ account.profile?.nickname || account.profile?.login || '…' }}</b></template>
          <template v-else>Вход нужен для избранного и синхронизации просмотра с телефоном и компьютером</template>
        </div>
        <div data-nav="row">
          <button v-if="account.isAuthorized" class="ui-btn tv-btn" type="button" @click="logout" @blur="confirmLogout = false">
            {{ confirmLogout ? 'Нажмите ещё раз, чтобы выйти' : 'Выйти' }}
          </button>
          <router-link v-else class="ui-btn tv-btn tv-btn--primary" :to="{ name: 'login' }">Войти по коду</router-link>
        </div>
      </div>
    </section>

    <section class="block">
      <h2 class="block-title">Просмотр</h2>
      <div class="row">
        <div class="row-text">Качество по умолчанию</div>
        <div class="seg" data-nav="row">
          <button
            v-for="q in QUALITIES"
            :key="q.value"
            class="ui-btn tv-chip"
            :class="{ 'tv-chip--on': player.quality === q.value }"
            type="button"
            :aria-pressed="player.quality === q.value"
            :data-tv-autofocus="(player.quality === q.value) || undefined"
            @click="player.quality = q.value"
          >
            {{ q.label }}
          </button>
        </div>
      </div>
      <div class="toggles" data-nav="list">
        <button
          v-for="t in TOGGLES"
          :key="t.key"
          class="ui-btn toggle"
          type="button"
          role="switch"
          :aria-checked="settings[t.key]"
          @click="settings[t.key] = !settings[t.key]"
        >
          <span class="toggle-text">
            <span class="toggle-title">{{ t.title }}</span>
            <span class="toggle-sub">{{ t.sub }}</span>
          </span>
          <span class="switch" :class="{ 'switch--on': settings[t.key] }">{{ settings[t.key] ? 'Вкл' : 'Выкл' }}</span>
        </button>
      </div>
    </section>

    <section class="block">
      <h2 class="block-title">Оформление</h2>
      <div class="row">
        <div class="row-text">Тема</div>
        <div class="seg" data-nav="row">
          <button
            v-for="t in THEMES"
            :key="t.id"
            class="ui-btn tv-chip theme-chip"
            :class="{ 'tv-chip--on': settings.theme === t.id }"
            type="button"
            :aria-pressed="settings.theme === t.id"
            :style="{ '--t-accent': t.accent, '--t-bg': t.bg }"
            @click="settings.theme = t.id"
          >
            <span class="theme-dot" aria-hidden="true" />
            {{ t.title }}
          </button>
        </div>
      </div>
    </section>

    <section v-if="updater.supported" class="block">
      <h2 class="block-title">Обновления</h2>
      <div class="row">
        <div class="row-text" :class="{ 'row-text--error': updater.installError || updater.status === 'error' }">{{ updateLine }}</div>
        <div data-nav="row">
          <button v-if="updater.status === 'available'" class="ui-btn tv-btn tv-btn--primary" type="button" @click="updater.install">
            Обновить до {{ updater.version }}
          </button>
          <button v-else-if="updater.status === 'ready'" class="ui-btn tv-btn tv-btn--primary" type="button" @click="updater.finish">
            Установить
          </button>
          <button v-else-if="!updater.busy" class="ui-btn tv-btn" type="button" @click="updater.checkNow()">
            {{ updater.status === 'checking' ? 'Проверяю…' : 'Проверить' }}
          </button>
        </div>
      </div>
    </section>

    <section class="block about">
      <h2 class="block-title">О приложении</h2>
      <div>Animoon {{ version }} — неофициальный клиент AniLiberty</div>
      <div v-if="engine">WebView {{ engine }}</div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { getVersion } from '@tauri-apps/api/app'
import { useUpdateText } from '@/composables/useUpdateText'
import { useAccountStore } from '@/stores/account'
import { type QualityMode, usePlayerStore } from '@/stores/player'
import { type Settings, useSettingsStore } from '@/stores/settings'
import { useUpdaterStore } from '@/stores/updater'
import { THEMES } from '@/utils/themes'
import { isTauri } from '@/utils/window'

type ToggleKey = 'autoNext' | 'resume' | 'autoSkipOpening' | 'autoSkipEnding'

const QUALITIES: { value: QualityMode, label: string }[] = [
  { value: 'auto', label: 'Авто' },
  { value: '480', label: '480p' },
  { value: '720', label: '720p' },
  { value: '1080', label: '1080p' }
]

const TOGGLES: { key: ToggleKey & keyof Settings, title: string, sub: string }[] = [
  { key: 'autoNext', title: 'Следующая серия сама', sub: 'После конца серии через несколько секунд включается следующая' },
  { key: 'resume', title: 'Продолжать с места', sub: 'Серия начинается там, где вы остановились' },
  { key: 'autoSkipOpening', title: 'Пропускать опенинг', sub: 'Если у серии отмечено начало и конец опенинга' },
  { key: 'autoSkipEnding', title: 'Пропускать эндинг', sub: 'Сразу к следующей серии или к сцене после титров' }
]

const account = useAccountStore()
const player = usePlayerStore()
const { settings } = useSettingsStore()
const updater = useUpdaterStore()
const updateText = useUpdateText()

const updateLine = computed(() => {
  if (updater.status === 'available' || updater.busy) return `${updateText.title.value}. ${updateText.sub.value}`
  if (updater.status === 'error') return `Не удалось проверить: ${updater.checkError}`
  if (updater.status === 'none') return `Установлена последняя версия ${version.value}`
  return `Установлена версия ${version.value}`
})

const version = ref('')
const engine = /Chrome\/([\d.]+)/.exec(navigator.userAgent)?.[1] ?? ''

// выход в два нажатия: на пульте легко промахнуться
const confirmLogout = ref(false)
async function logout (): Promise<void> {
  if (!confirmLogout.value) {
    confirmLogout.value = true
    return
  }
  confirmLogout.value = false
  try {
    await account.logout()
  } catch {
  }
}

onMounted(async () => {
  if (isTauri) version.value = await getVersion().catch(() => '')
})
</script>

<style lang="scss" scoped>
@use '../u' as *;

.settings {
  max-width: u(720);
}

.block + .block {
  margin-top: u(28);
}

.theme-chip {
  display: inline-flex;
  align-items: center;
  gap: u(8);
}

.theme-dot {
  width: u(14);
  height: u(14);
  border-radius: 50%;
  background: var(--t-accent);
  box-shadow: 0 0 0 u(3) var(--t-bg), 0 0 0 u(4) rgba(255, 255, 255, 0.2);
}

.block-title {
  margin-bottom: u(10);
  color: var(--text-3);
  font-size: u(13);
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: u(20);
  min-height: u(56);
  font-size: u(16);
}

.row-text {
  color: var(--text-2);
}

.row-text--error {
  color: var(--warm);
}

.seg {
  display: flex;
  gap: u(8);
}

.toggles {
  display: flex;
  flex-direction: column;
  gap: u(6);
  margin-top: u(8);
}

.toggle {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: u(16);
  padding: u(10) u(16);
  border-radius: u(12);
  background: var(--surface);
  text-align: left;
}

.toggle-text {
  display: flex;
  flex-direction: column;
  gap: u(2);
}

.toggle-title {
  font-size: u(16);
  font-weight: 600;
}

.toggle-sub {
  color: var(--text-3);
  font-size: u(13);
}

.switch {
  flex: none;
  min-width: u(56);
  padding: u(4) u(10);
  border-radius: u(14);
  background: var(--surface-2);
  color: var(--text-3);
  font-size: u(13);
  font-weight: 700;
  text-align: center;
}

.switch--on {
  background: var(--accent-soft);
  color: var(--accent);
}

.toggle:focus {
  outline: none !important;
  background: var(--text);
  color: var(--bg);

  .toggle-sub {
    color: rgba(var(--bg-rgb), 0.7);
  }

  .switch {
    background: rgba(var(--bg-rgb), 0.1);
    color: rgba(var(--bg-rgb), 0.7);
  }

  .switch--on {
    background: var(--accent-ink);
    color: var(--accent);
  }
}

.about {
  color: var(--text-2);
  font-size: u(14);
  line-height: 1.7;
}
</style>
