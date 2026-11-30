<template>
  <div class="login-page">
    <div class="login">
      <img class="mark" :src="markUrl" alt="" draggable="false">
      <h1 class="title font-display">Вход в AniLiberty</h1>
      <p class="lead">Избранное и история просмотра синхронизируются с аккаунтом на сайте.</p>

      <div class="modes" role="group" aria-label="Способ входа">
        <button class="ui-btn mode" :class="{ 'mode--on': !byCode }" :aria-pressed="!byCode" type="button" @click="byCode = false">
          Логин и пароль
        </button>
        <button class="ui-btn mode" :class="{ 'mode--on': byCode }" :aria-pressed="byCode" :data-tv-autofocus="byCode || undefined" type="button" @click="byCode = true">
          Код с телефона
        </button>
      </div>

      <div v-if="byCode" class="otp">
        <div class="otp-code font-display allow-select" aria-live="polite">{{ otpCode ? formatCode(otpCode) : '······' }}</div>
        <p class="otp-hint">
          В Animoon на телефоне или компьютере, где вы уже вошли, откройте
          <b>Настройки → Аккаунт → Вход на телевизоре</b> и введите этот код.
        </p>
        <p class="otp-time" role="status">{{ otpStatus }}</p>
        <div v-if="error" class="error allow-select" role="alert">
          <v-icon icon="mdi-alert-circle-outline" size="18" />
          {{ error }}
        </div>
      </div>

      <v-form v-else class="form" @submit.prevent="submit">
        <v-text-field
          v-model="login"
          autocomplete="username"
          :autofocus="!isTv"
          label="Логин или почта"
          variant="outlined"
          rounded="lg"
          color="secondary"
          hide-details="auto"
        />
        <v-text-field
          v-model="password"
          :type="showPassword ? 'text' : 'password'"
          autocomplete="current-password"
          label="Пароль"
          variant="outlined"
          rounded="lg"
          color="secondary"
          hide-details="auto"
        >
          <!-- своя кнопка: у append-иконки Vuetify кривая подпись и нет aria-pressed -->
          <template #append-inner>
            <button
              type="button"
              class="ui-btn pw-toggle"
              aria-label="Показать пароль"
              :aria-pressed="showPassword"
              @mousedown.prevent
              @click="showPassword = !showPassword"
            >
              <v-icon :icon="showPassword ? 'mdi-eye-off' : 'mdi-eye'" size="20" />
            </button>
          </template>
        </v-text-field>
        <div v-if="error" class="error allow-select" role="alert">
          <v-icon icon="mdi-alert-circle-outline" size="18" />
          {{ error }}
        </div>
        <v-btn :disabled="!login.trim() || !password" :loading="loading" block color="secondary" size="large" type="submit">
          Войти
        </v-btn>
      </v-form>

      <div class="foot">
        Нет аккаунта?
        <button class="ui-btn link" type="button" @click="openExternal(`${mirror()}/auth/registration`)">
          Зарегистрироваться на сайте
          <v-icon icon="mdi-open-in-new" size="14" />
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import * as accountApi from '@/api/account'
import { mirror } from '@/api/http'
// ?no-inline: иначе Vite встроит SVG как data:, а CSP img-src его не пустит
import markUrl from '@/assets/brand/mark.svg?no-inline'
import { useAccountStore } from '@/stores/account'
import { useEpisodeIndexStore } from '@/stores/episodeIndex'
import { useProgressStore } from '@/stores/progress'
import { isTv } from '@/utils/tv'
import { openExternal } from '@/utils/window'

const router = useRouter()
const account = useAccountStore()
const progress = useProgressStore()
const episodeIndex = useEpisodeIndexStore()

const login = ref('')
const password = ref('')
const showPassword = ref(false)
const loading = ref(false)
const error = ref('')
// пароль пультом вводить мучительно: на ТВ сразу вход по коду
const byCode = ref(isTv)

function done (): void {
  void progress.sync().then(() => episodeIndex.resolveUnknown())
  void router.replace({ name: 'favorites' })
}

async function submit (): Promise<void> {
  // :loading не блокирует отправку по Enter
  if (loading.value || !login.value.trim() || !password.value) return
  loading.value = true
  error.value = ''
  try {
    await account.login(login.value.trim(), password.value)
    password.value = ''
    done()
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    loading.value = false
  }
}

const DEVICE_KEY = 'account.device'
const POLL_MS = 3000

function deviceId (): string {
  let id = localStorage.getItem(DEVICE_KEY)
  if (!id) {
    id = typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('')
    localStorage.setItem(DEVICE_KEY, id)
  }
  return id
}

function formatCode (code: string): string {
  return `${code.slice(0, 3)} ${code.slice(3)}`
}

const otpCode = ref('')
const otpLeft = ref(0)
let otpExpires = 0
let pollTimer: number | undefined
let tickTimer: number | undefined
let polling = false

const otpStatus = computed(() => {
  if (!otpCode.value) return 'Получаем код…'
  const minutes = Math.floor(otpLeft.value / 60)
  const seconds = String(otpLeft.value % 60).padStart(2, '0')
  return `Код действует ещё ${minutes}:${seconds}, потом обновится сам.`
})

async function newCode (): Promise<void> {
  try {
    const { code, remaining } = await accountApi.otpGet(deviceId())
    otpCode.value = code
    otpExpires = Date.now() + remaining * 1000
    error.value = ''
  } catch (e) {
    otpCode.value = ''
    otpExpires = Date.now() + 10_000
    error.value = e instanceof Error ? e.message : String(e)
  }
}

/** Пока код не подтверждён, API отвечает ошибкой — это нормально, спрашиваем снова */
async function poll (): Promise<void> {
  if (polling || !otpCode.value || !byCode.value) return
  polling = true
  try {
    const token = await accountApi.otpLogin(otpCode.value, deviceId())
    stopCode()
    await account.loginWithToken(token)
    done()
  } catch {
  } finally {
    polling = false
  }
}

function tick (): void {
  otpLeft.value = Math.max(0, Math.round((otpExpires - Date.now()) / 1000))
  if (otpExpires && Date.now() > otpExpires - 3000) {
    otpExpires = 0
    void newCode()
  }
}

function startCode (): void {
  stopCode()
  void newCode().then(tick)
  pollTimer = window.setInterval(() => { void poll() }, POLL_MS)
  tickTimer = window.setInterval(tick, 1000)
}

function stopCode (): void {
  window.clearInterval(pollTimer)
  window.clearInterval(tickTimer)
}

watch(byCode, value => {
  error.value = ''
  if (value) startCode()
  else stopCode()
}, { immediate: true })

onBeforeUnmount(stopCode)
</script>

<style scoped>
.login-page {
  min-height: calc(100vh - var(--bar-height));
  display: grid;
  place-items: center;
  padding: 32px 16px;
  background: radial-gradient(800px 400px at 50% 0%, rgba(92, 225, 230, 0.08), transparent 70%);
}

.login {
  width: 100%;
  max-width: 400px;
  padding: 32px;
  border-radius: 20px;
  background: var(--surface);
  box-shadow: inset 0 0 0 1px var(--line), 0 24px 60px rgba(0, 0, 0, 0.45);
}

.mark {
  width: 64px;
  height: 64px;
}

.title {
  margin: 20px 0 0;
  font-size: 22px;
  font-weight: 700;
  line-height: 30px;
}

.lead {
  margin: 6px 0 0;
  font-size: 14px;
  color: var(--text-3);
}

.modes {
  display: flex;
  gap: 4px;
  margin-top: 20px;
  padding: 4px;
  border-radius: 12px;
  background: var(--surface-2, rgba(255, 255, 255, 0.04));
  box-shadow: inset 0 0 0 1px var(--line);
}

.mode {
  flex: 1;
  height: 36px;
  border-radius: 9px;
  color: var(--text-2);
  font-size: 14px;
  font-weight: 500;
}

.mode--on {
  background: var(--accent-soft);
  color: var(--accent);
}

.mode:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.otp {
  margin-top: 24px;
  text-align: center;
}

.otp-code {
  font-size: 40px;
  font-weight: 700;
  letter-spacing: 4px;
  line-height: 48px;
  color: var(--text);
}

.otp-hint {
  margin: 16px 0 0;
  font-size: 14px;
  color: var(--text-2);
}

.otp-time {
  margin: 10px 0 0;
  font-size: 13px;
  color: var(--text-3);
}

.otp .error {
  margin-top: 12px;
  text-align: left;
}

.form {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-top: 24px;
}

.error {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  padding: 10px 12px;
  border-radius: 10px;
  background: rgba(255, 82, 82, 0.1);
  color: #ff8a80;
  font-size: 14px;
}

.foot {
  margin-top: 20px;
  font-size: 14px;
  color: var(--text-3);
}

.pw-toggle {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  margin-right: -4px;
  border-radius: 8px;
  color: var(--text-2);
}

.pw-toggle:hover {
  color: var(--text);
}

.pw-toggle:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 0;
}

.link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--accent);
  font-weight: 500;
}

.link:hover {
  text-decoration: underline;
}

.link:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
  border-radius: 4px;
}
</style>
