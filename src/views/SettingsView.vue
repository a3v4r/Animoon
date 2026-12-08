<template>
  <div class="settings">
    <page-header title="Настройки" />

    <div class="body">
      <section class="group" aria-labelledby="set-account">
        <h2 id="set-account" class="group-title">Аккаунт</h2>
        <div class="panel">
          <div v-if="account.isAuthorized" class="row">
            <v-avatar size="44" color="surface-variant">
              <v-img v-if="avatar" :src="avatar" alt="" />
              <v-icon v-else icon="mdi-account" size="24" />
            </v-avatar>
            <div class="row-text">
              <div class="row-title ell">{{ account.profile?.nickname || account.profile?.login || 'Пользователь' }}</div>
              <div v-if="account.profile?.email" class="row-sub ell">{{ account.profile.email }}</div>
            </div>
            <v-btn :loading="loggingOut" variant="tonal" prepend-icon="mdi-logout" @click="logout">Выйти</v-btn>
          </div>
          <form v-if="account.isAuthorized" class="row row--wrap" @submit.prevent="acceptCode">
            <div class="row-text">
              <div id="otp-label" class="row-title">Вход на телевизоре</div>
              <div class="row-sub" role="status">{{ otpStatus || 'Введите код, который Animoon показывает на экране входа ТВ.' }}</div>
            </div>
            <v-text-field
              v-model="otpCode"
              class="otp-field"
              aria-labelledby="otp-label"
              density="compact"
              variant="outlined"
              rounded="lg"
              inputmode="numeric"
              maxlength="6"
              placeholder="000000"
              hide-details
            />
            <v-btn :disabled="otpCode.replace(/\D/g, '').length !== 6" :loading="otpLoading" variant="tonal" type="submit">Подтвердить</v-btn>
          </form>
          <div v-else class="row">
            <div class="row-text">
              <div class="row-title">Вы не вошли</div>
              <div class="row-sub">Вход нужен для избранного и синхронизации истории просмотра.</div>
            </div>
            <v-btn color="secondary" :to="{ name: 'login' }">Войти</v-btn>
          </div>
        </div>
      </section>

      <section class="group" aria-labelledby="set-ui">
        <h2 id="set-ui" class="group-title">Интерфейс</h2>
        <div class="panel">
          <div class="row row--stack">
            <div class="theme-head">
              <div id="theme-label" class="row-text">
                <div class="row-title">Тема</div>
                <div class="row-sub">Цвета и живой фон.</div>
              </div>
              <button
                class="ui-btn motion"
                :class="{ 'motion--on': settings.themeMotion }"
                :aria-pressed="settings.themeMotion"
                title="Фон откликается на мышь, касания и прокрутку"
                @click="settings.themeMotion = !settings.themeMotion"
              >
                <v-icon icon="mdi-cursor-default-click-outline" size="18" />
                Интерактивный фон
              </button>
            </div>
            <div class="themes" role="group" aria-labelledby="theme-label">
              <button
                v-for="t in THEMES"
                :key="t.id"
                class="ui-btn theme"
                :class="{ 'theme--on': settings.theme === t.id }"
                :aria-pressed="settings.theme === t.id"
                :style="{ '--t-bg': t.bg, '--t-accent': t.accent, '--t-text': t.light ? t.light.text : '#f5f6f8' }"
                @click="settings.theme = t.id"
              >
                <theme-backdrop :theme="t.id" preview />
                <v-icon v-if="settings.theme === t.id" class="theme-check" icon="mdi-check-circle" size="20" />
                <span class="theme-name"><span class="theme-dot" aria-hidden="true" />{{ t.title }}</span>
              </button>
            </div>
          </div>
          <div v-if="isDesktopApp" class="row row--wrap">
            <div id="scale-label" class="row-text">
              <div class="row-title">Масштаб</div>
              <div class="row-sub">
                «Авто» увеличивает интерфейс на большом окне.
                Сейчас {{ Math.round(effectiveScale * 100) }}%<template v-if="scaleLimited">: больше не помещается в окно</template>.
              </div>
            </div>
            <div class="segmented" role="group" aria-labelledby="scale-label">
              <button
                v-for="s in scales"
                :key="s.value"
                class="ui-btn seg"
                :class="{ 'seg--on': settings.uiScale === s.value }"
                :aria-pressed="settings.uiScale === s.value"
                @click="settings.uiScale = s.value"
              >
                {{ s.title }}
              </button>
            </div>
          </div>
        </div>
      </section>

      <section class="group" aria-labelledby="set-player">
        <h2 id="set-player" class="group-title">Плеер</h2>
        <div class="panel">
          <div class="row row--wrap">
            <div id="quality-label" class="row-text">
              <div class="row-title">Качество по умолчанию</div>
              <div class="row-sub">Если у серии его нет, включится лучшее из доступных.</div>
            </div>
            <div class="segmented" role="group" aria-labelledby="quality-label">
              <button
                v-for="q in qualities"
                :key="q.value"
                class="ui-btn seg"
                :class="{ 'seg--on': player.quality === q.value }"
                :aria-pressed="player.quality === q.value"
                @click="player.quality = q.value"
              >
                {{ q.title }}
              </button>
            </div>
          </div>
          <div class="row row--wrap">
            <div id="hold-label" class="row-text">
              <div class="row-title">Ускорение при удержании</div>
              <div class="row-sub">Зажмите видео — оно ускорится, отпустите — скорость вернётся.</div>
            </div>
            <div class="segmented" role="group" aria-labelledby="hold-label">
              <button
                v-for="r in holdRates"
                :key="r.value"
                class="ui-btn seg"
                :class="{ 'seg--on': settings.holdRate === r.value }"
                :aria-pressed="settings.holdRate === r.value"
                @click="settings.holdRate = r.value"
              >
                {{ r.title }}
              </button>
            </div>
          </div>
          <div v-for="item in playerSwitches" :key="item.key" class="row">
            <label :for="`set-${item.key}`" class="row-text">
              <span class="row-title">{{ item.title }}</span>
              <span class="row-sub">{{ item.text }}</span>
            </label>
            <toggle-switch :id="`set-${item.key}`" v-model="settings[item.key]" />
          </div>
        </div>
      </section>

      <section class="group" aria-labelledby="set-notify">
        <h2 id="set-notify" class="group-title">Уведомления</h2>
        <div class="panel">
          <div class="row">
            <label for="set-notifications" class="row-text">
              <span class="row-title">Новые серии из избранного</span>
              <span class="row-sub">Проверка раз в 10 минут; если окно не активно — системное уведомление.</span>
            </label>
            <toggle-switch id="set-notifications" v-model="settings.notifications" />
          </div>
        </div>
      </section>

      <section v-if="updater.supported" class="group" aria-labelledby="set-update">
        <h2 id="set-update" class="group-title">Обновления</h2>
        <div class="panel">
          <div class="row">
            <div class="row-text">
              <div class="row-title">{{ updateTitle }}</div>
              <div class="row-sub">{{ updateText }}</div>
            </div>
            <v-btn
              v-if="updater.status === 'available' || updater.busy"
              color="secondary"
              :loading="updater.status === 'downloading' || updater.status === 'installing'"
              @click="updater.status === 'ready' ? updater.finish() : updater.install()"
            >
              {{ updater.status === 'ready' ? 'Установить' : updater.installError ? 'Повторить' : 'Обновить' }}
            </v-btn>
            <v-btn v-else variant="tonal" :loading="updater.status === 'checking'" @click="updater.checkNow()">
              Проверить
            </v-btn>
          </div>
        </div>
      </section>

      <footer class="about">
        <span class="font-display about-name">Animoon</span>
        <span v-if="version">{{ version }}</span>
        <span>·</span>
        <span>неофициальный клиент AniLiberty, не связан с командой проекта</span>
        <span>·</span>
        <span>данные и видео — {{ mirrorHost }}</span>
        <template v-if="engine">
          <span>·</span>
          <span>WebView {{ engine }}</span>
        </template>
      </footer>
    </div>
  </div>
</template>

<script setup lang="ts">
import { getVersion } from '@tauri-apps/api/app'
import { computed, onMounted, ref } from 'vue'
import * as accountApi from '@/api/account'
import { ApiError, mediaUrl, mirror } from '@/api/http'
import PageHeader from '@/components/ui/PageHeader.vue'
import ThemeBackdrop from '@/components/shell/ThemeBackdrop.vue'
import ToggleSwitch from '@/components/ui/ToggleSwitch.vue'
import { useAccountStore } from '@/stores/account'
import { type QualityMode, usePlayerStore } from '@/stores/player'
import { useProgressStore } from '@/stores/progress'
import { effectiveScale } from '@/composables/useUiScale'
import { type UiScale, useSettingsStore } from '@/stores/settings'
import { useUpdaterStore } from '@/stores/updater'
import { THEMES } from '@/utils/themes'
import { isDesktopApp, isMobile, isTauri } from '@/utils/window'

const account = useAccountStore()
const player = usePlayerStore()
const progress = useProgressStore()
const { settings } = useSettingsStore()

const scales: { title: string, value: UiScale }[] = [
  { title: 'Авто', value: 'auto' },
  { title: '100%', value: 1 },
  { title: '125%', value: 1.25 },
  { title: '150%', value: 1.5 },
  { title: '175%', value: 1.75 }
]
const scaleLimited = computed(() => settings.uiScale !== 'auto' && effectiveScale.value < settings.uiScale)

const updater = useUpdaterStore()
const updateTitle = computed(() => updater.status === 'available' || updater.busy
  ? `Доступна версия ${updater.version}`
  : `Установлена версия ${version.value || '—'}`)
const updateText = computed(() => {
  if (updater.installError && (updater.status === 'available' || updater.status === 'ready')) {
    return `Не удалось обновиться: ${updater.installError}.`
  }
  if (updater.android && updater.needsPermission && updater.status === 'ready') {
    return 'Разрешите Animoon устанавливать приложения и вернитесь сюда.'
  }
  switch (updater.status) {
    case 'checking': return 'Проверяем…'
    case 'none': return 'Это последняя версия.'
    case 'available': return updater.android
      ? 'Скачается, затем Android попросит подтвердить установку.'
      : 'Скачается и установится, приложение перезапустится.'
    case 'downloading': return 'Скачивается…'
    case 'ready': return 'Скачана. Установится после выхода из плеера или по кнопке.'
    case 'installing': return 'Устанавливается, приложение сейчас перезапустится.'
    case 'error': return `Не удалось проверить: ${updater.checkError}.`
    default: return 'Проверяется само раз в 6 часов.'
  }
})

const qualities: { title: string, value: QualityMode }[] = [
  { title: 'Авто', value: 'auto' },
  { title: '1080p', value: '1080' },
  { title: '720p', value: '720' },
  { title: '480p', value: '480' }
]

const holdRates = [
  { title: 'Выкл', value: 0 },
  { title: '1.5×', value: 1.5 },
  { title: '2×', value: 2 },
  { title: '3×', value: 3 }
]

const playerSwitches = [
  { key: 'resume', title: 'Продолжать с места остановки', text: 'Серия откроется там, где вы закончили.' },
  { key: 'autoNext', title: 'Следующая серия автоматически', text: 'После конца серии — отсчёт 8 секунд, его можно отменить.' },
  { key: 'autoSkipOpening', title: 'Пропускать опенинг', text: 'Если у серии отмечен опенинг.' },
  { key: 'autoSkipEnding', title: 'Пропускать эндинг', text: 'Сразу включается следующая серия. Если после эндинга есть сцена, перемотает к ней.' }
] as const

const version = ref('')
// на Android и ТВ движок встроенный и бывает старым: версия помогает понять, что сломалось
const engine = isMobile ? (/Chrome\/([\d.]+)/.exec(navigator.userAgent)?.[1] ?? '') : ''
const loggingOut = ref(false)

const mirrorHost = computed(() => mirror().replace(/^https?:\/\//, ''))

const avatar = computed(() => {
  const image = account.profile?.avatar
  return image ? mediaUrl(image.optimized?.thumbnail ?? image.thumbnail) : ''
})

const otpCode = ref('')
const otpLoading = ref(false)
const otpStatus = ref('')

/** Подтвердить код с экрана ТВ: телевизор сам заберёт вход (LoginView, вход по коду) */
async function acceptCode (): Promise<void> {
  const code = otpCode.value.replace(/\D/g, '')
  if (code.length !== 6 || otpLoading.value) return
  otpLoading.value = true
  try {
    await accountApi.otpAccept(code)
    otpStatus.value = 'Готово: телевизор войдёт через несколько секунд.'
    otpCode.value = ''
  } catch (e) {
    // 401 с пустым телом API отдаёт и на уже подтверждённый код
    otpStatus.value = e instanceof ApiError && e.status === 404
      ? 'Код не найден или истёк, обновите его на ТВ.'
      : e instanceof ApiError && e.status === 401
        ? 'Код уже подтверждён — телевизор войдёт сам. Если не вошёл, обновите код на ТВ и введите новый.'
        : (e instanceof Error ? e.message : String(e))
  } finally {
    otpLoading.value = false
  }
}

async function logout (): Promise<void> {
  loggingOut.value = true
  try {
    // сначала тайм-коды из очереди, пока токен ещё действует
    await progress.flush()
    await account.logout()
  } finally {
    loggingOut.value = false
  }
}

onMounted(async () => {
  if (isTauri) version.value = await getVersion()
})
</script>

<style scoped>
.settings {
  padding-bottom: 40px;
}

.body {
  max-width: 760px;
  padding: 0 var(--page-x);
}

.group {
  margin-top: 28px;
}

.group-title {
  margin: 0 0 10px;
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--text-3);
}

.panel {
  border-radius: 14px;
  background: var(--surface);
  box-shadow: inset 0 0 0 1px var(--line);
}

.row {
  display: flex;
  align-items: center;
  gap: 16px;
  min-height: 64px;
  padding: 12px 20px;
}

.otp-field {
  flex: 0 0 140px;
}

.row--wrap {
  flex-wrap: wrap;
}

.row + .row {
  border-top: 1px solid var(--line);
}

.row-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

label.row-text {
  cursor: pointer;
}

.row-title {
  font-size: 15px;
  font-weight: 500;
}

.row-sub {
  font-size: 13px;
  color: var(--text-3);
}

.segmented {
  flex: none;
  display: flex;
  padding: 2px;
  border-radius: 10px;
  background: var(--surface-2);
  box-shadow: inset 0 0 0 1px var(--line);
}

.seg {
  height: 32px;
  padding: 0 12px;
  border-radius: 8px;
  font-size: 13px;
  font-weight: 600;
  color: var(--text-3);
}

.seg:hover {
  color: var(--text);
}

.seg--on {
  background: rgba(var(--fg-rgb), 0.12);
  color: var(--text);
}

.seg:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.row--stack {
  flex-direction: column;
  align-items: stretch;
  gap: 14px;
}

.theme-head {
  display: flex;
  align-items: center;
  gap: 16px;
}

/* интерактивность фона — пилюля рядом с заголовком */
.motion {
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
  height: 34px;
  padding: 0 14px 0 12px;
  border-radius: 999px;
  background: rgba(var(--fg-rgb), 0.06);
  font-size: 13px;
  font-weight: 600;
  color: var(--text-3);
  transition: background-color 0.15s, color 0.15s;
}

.motion:hover {
  color: var(--text);
}

.motion--on {
  background: var(--accent-soft);
  box-shadow: inset 0 0 0 1px rgba(var(--accent-rgb), 0.45);
  color: var(--accent);
}

.motion--on:hover {
  color: var(--accent);
}

.motion:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

/* плитки тем: в каждой живой фон темы в миниатюре */
.themes {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
}

.theme {
  position: relative;
  aspect-ratio: 16 / 10;
  overflow: hidden;
  border-radius: 12px;
  background: var(--t-bg);
  box-shadow: inset 0 0 0 1px rgba(var(--fg-rgb), 0.12);
  transition: box-shadow 0.15s, transform 0.15s;
}

.theme:hover {
  transform: translateY(-2px);
}

.theme--on {
  box-shadow: 0 0 0 2px var(--accent);
}

.theme:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 3px;
}

.theme-name {
  position: absolute;
  left: 10px;
  bottom: 8px;
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 600;
  color: var(--t-text);
  pointer-events: none;
}

.theme-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--t-accent);
}

.theme-check {
  position: absolute;
  top: 8px;
  right: 8px;
  color: var(--t-accent);
  pointer-events: none;
}

@media (max-width: 560px) {
  .themes {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .theme-head {
    flex-wrap: wrap;
  }
}

.about {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 6px;
  margin-top: 32px;
  font-size: 13px;
  color: var(--text-3);
}

.about-name {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-2);
}

@media (max-width: 760px) {
  .row {
    padding: 12px 16px;
  }

  .row--wrap .row-text {
    flex-basis: 100%;
  }
}
</style>
