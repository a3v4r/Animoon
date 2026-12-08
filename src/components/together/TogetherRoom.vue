<template>
  <div class="room-box" :class="{ 'room-box--compact': compact, 'room-box--room': together.active }">
    <template v-if="!together.active">
      <p class="hint">
        Видео у каждого грузится своё. Лидер комнаты управляет паузой, перемоткой и сериями, остальные смотрят вместе с ним.
      </p>
      <label class="field">
        <span class="label">Ваше имя</span>
        <input
          v-model="nameInput"
          class="text-input allow-select"
          maxlength="32"
          :placeholder="together.displayName"
          spellcheck="false"
          @change="together.rename(nameInput)"
        >
      </label>
      <v-btn block color="secondary" prepend-icon="mdi-plus" @click="create">Создать комнату</v-btn>
      <div class="or">или войдите по коду</div>
      <form class="join" @submit.prevent="join">
        <input
          v-model="code"
          aria-label="Код комнаты"
          autocapitalize="characters"
          autocomplete="off"
          class="text-input code-input allow-select"
          maxlength="7"
          placeholder="K7Q2MX"
          spellcheck="false"
        >
        <v-btn :disabled="code.trim().length < 6" type="submit" variant="tonal">Войти</v-btn>
      </form>
    </template>

    <template v-else>
      <!-- в альбомной ориентации телефона — левая колонка с прокруткой, чат справа -->
      <div class="room-info">
        <div class="room-row">
          <div class="room-code">
            <span class="label">Комната</span>
            <span class="code allow-select">{{ together.room }}</span>
          </div>
          <button class="ui-btn icon-btn" :title="copied === 'code' ? 'Скопировано' : 'Скопировать код'" aria-label="Скопировать код" @click="copy('code')">
            <v-icon :icon="copied === 'code' ? 'mdi-check' : 'mdi-content-copy'" size="18" />
          </button>
          <button
            v-if="together.inviteLink"
            class="ui-btn icon-btn"
            :title="copied === 'link' ? 'Ссылка скопирована' : 'Скопировать ссылку-приглашение'"
            aria-label="Скопировать ссылку-приглашение"
            @click="copy('link')"
          >
            <v-icon :icon="copied === 'link' ? 'mdi-check' : 'mdi-link-variant'" size="18" />
          </button>
          <button class="ui-btn icon-btn" title="Выйти из комнаты" aria-label="Выйти из комнаты" @click="together.leave()">
            <v-icon icon="mdi-logout" size="18" />
          </button>
        </div>
        <p class="hint" role="status">{{ statusText }}</p>

        <ul class="members" aria-label="Участники">
          <li v-for="member in together.members" :key="member.client" class="member">
            <v-icon
              class="member-icon"
              :class="{ 'member-icon--leader': member.client === together.leader }"
              :icon="member.client === together.leader ? 'mdi-crown' : 'mdi-account-outline'"
              size="18"
            />
            <span class="member-name ell">{{ member.name }}</span>
            <span v-if="member.client === together.me" class="member-tag">вы</span>
            <button
              v-if="together.isLeader && member.client !== together.leader"
              class="ui-btn perm-btn"
              :class="{ 'perm-btn--on': together.pauseAll || together.pausers.includes(member.client) }"
              :disabled="together.pauseAll"
              :aria-pressed="together.pauseAll || together.pausers.includes(member.client)"
              :title="together.pausers.includes(member.client) ? `Запретить паузу: ${member.name}` : `Разрешить паузу: ${member.name}`"
              @click="together.setPausePermission(member.client, !together.pausers.includes(member.client))"
            >
              <v-icon icon="mdi-play-pause" size="16" /> Пауза
            </button>
            <v-icon
              v-else-if="member.client !== together.leader && (together.pauseAll || together.pausers.includes(member.client))"
              class="member-perm"
              icon="mdi-play-pause"
              size="16"
              title="Может ставить паузу"
            />
            <button
              v-if="together.isLeader && member.client !== together.me"
              class="ui-btn lead-btn"
              :class="{ 'lead-btn--confirm': confirmLead === member.client }"
              :title="`Сделать лидером: ${member.name}`"
              @click="transferLead(member.client)"
              @blur="confirmLead = confirmLead === member.client ? null : confirmLead"
            >
              <v-icon icon="mdi-crown-outline" size="16" /> {{ confirmLead === member.client ? 'Точно?' : 'Лидер' }}
            </button>
          </li>
        </ul>
        <div v-if="together.isLeader && together.peers > 1" class="pause-all">
          <toggle-switch :model-value="together.pauseAll" @update:model-value="together.setPauseAll($event)">
            Пауза у всех
          </toggle-switch>
        </div>

        <button class="ui-btn invite-toggle" :aria-expanded="showFriends" @click="showFriends = !showFriends">
          <v-icon :icon="showFriends ? 'mdi-chevron-up' : 'mdi-account-plus-outline'" size="18" />
          Позвать друзей
          <span v-if="together.onlineFriends.length" class="online-count">{{ together.onlineFriends.length }} в сети</span>
        </button>
        <friends-list v-if="showFriends" class="invite-list" compact />
      </div>

      <div class="chat">
        <div ref="listEl" class="chat-list" aria-label="Чат" aria-live="polite" role="log">
          <p v-if="!together.chat.length" class="chat-empty">Сообщений пока нет</p>
          <div
            v-for="message in together.chat"
            :key="message.id"
            class="message"
            :class="{ 'message--mine': message.client === together.me }"
          >
            <span class="message-name">{{ message.name }}</span>
            <span class="message-text allow-select">{{ message.text }}</span>
          </div>
        </div>
        <form class="chat-form" @submit.prevent="sendChat">
          <input
            v-model="draft"
            aria-label="Сообщение"
            class="text-input allow-select"
            maxlength="500"
            placeholder="Сообщение"
          >
          <button class="ui-btn send-btn" :disabled="!draft.trim()" type="submit" title="Отправить" aria-label="Отправить">
            <v-icon icon="mdi-send" size="18" />
          </button>
        </form>
      </div>
    </template>

    <p v-if="together.error" class="error">{{ together.error }}</p>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import FriendsList from '@/components/together/FriendsList.vue'
import ToggleSwitch from '@/components/ui/ToggleSwitch.vue'
import { pluralize } from '@/utils/plural'
import { useWatchTogetherStore } from '@/stores/watchTogether'

defineProps<{ compact?: boolean }>()

const together = useWatchTogetherStore()
const code = ref('')
const draft = ref('')
const copied = ref<'code' | 'link' | null>(null)
const nameInput = ref(together.name)
const listEl = ref<HTMLElement | null>(null)
const showFriends = ref(false)

// лидерство отдаётся целиком, поэтому со второго нажатия: рядом кнопка права на паузу, легко промахнуться
const confirmLead = ref<string | null>(null)
let confirmTimer: number | undefined
function transferLead (client: string): void {
  window.clearTimeout(confirmTimer)
  if (confirmLead.value !== client) {
    confirmLead.value = client
    confirmTimer = window.setTimeout(() => { confirmLead.value = null }, 4000)
    return
  }
  confirmLead.value = null
  together.transferLead(client)
}

const statusText = computed(() => {
  if (together.status === 'connecting') return 'Подключаемся…'
  if (together.status === 'reconnecting') return 'Связь пропала, переподключаемся…'
  if (!together.leaderOnline) return `${together.leaderName} отключился. Если не вернётся за полминуты, лидером станет следующий.`
  const others = together.peers - 1
  if (others === 0) return 'Отправьте код другу, и он сможет присоединиться.'
  const who = together.isLeader
    ? 'Вы лидер: управляете просмотром'
    : `Управляет ${together.leaderName}${together.canPause ? ', вам можно ставить паузу' : ''}`
  return `${who}. С вами ${others} ${pluralize(others, ['зритель', 'зрителя', 'зрителей'])}.`
})

function create (): void {
  together.rename(nameInput.value)
  together.create()
}

function join (): void {
  together.rename(nameInput.value)
  if (together.join(code.value)) code.value = ''
}

function sendChat (): void {
  together.sendChat(draft.value)
  draft.value = ''
}

async function copy (what: 'code' | 'link'): Promise<void> {
  const text = what === 'code' ? together.room : together.inviteLink
  if (!text) return
  try {
    await navigator.clipboard.writeText(text)
    copied.value = what
    window.setTimeout(() => { copied.value = null }, 1500)
  } catch {
  }
}

async function scrollDown (): Promise<void> {
  await nextTick()
  if (listEl.value) listEl.value.scrollTop = listEl.value.scrollHeight
}

watch(() => together.chat.length, () => { void scrollDown() })

// пока чат на экране, новые сообщения считаются прочитанными
onMounted(() => {
  together.chatVisible++
  together.markRead()
  void scrollDown()
})
onBeforeUnmount(() => { together.chatVisible-- })
watch(() => together.unread, value => { if (value) together.markRead() })
</script>

<style scoped>
.room-box {
  display: flex;
  flex-direction: column;
  min-height: 0;
  height: 100%;
}

.room-info {
  flex: none;
}

/* телефон боком: высоты ~270 px не хватает на комнату и чат друг под другом — ставим их рядом */
@media (max-height: 500px) and (orientation: landscape) {
  .room-box--compact {
    overflow-y: auto;
  }

  .room-box--compact.room-box--room {
    flex-direction: row;
    gap: 12px;
    overflow: hidden;
  }

  .room-box--compact .room-info {
    flex: 1 1 0;
    min-width: 0;
    overflow-y: auto;
    scrollbar-width: thin;
  }

  .room-box--compact .chat {
    flex: 1.2 1 0;
    min-width: 0;
    min-height: 0;
  }
}

.hint {
  margin: 0 0 14px;
  font-size: 13px;
  line-height: 18px;
  color: var(--text-2);
}

.field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-bottom: 14px;
}

.label {
  font-size: 12px;
  color: var(--text-3);
}

.text-input {
  min-width: 0;
  height: 38px;
  padding: 0 12px;
  border: 1px solid var(--glass-line);
  border-radius: 10px;
  outline: none;
  background: rgba(255, 255, 255, 0.06);
  color: var(--text);
  font: inherit;
  font-size: 14px;
}

.text-input:focus {
  border-color: rgba(92, 225, 230, 0.55);
}

.code-input {
  font-weight: 600;
  letter-spacing: 0.12em;
  text-transform: uppercase;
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

.join .text-input,
.chat-form .text-input {
  flex: 1;
}

/* блочная кнопка Vuetify растягивается по высоте в колонке */
.room-box > .v-btn {
  flex: none;
}

.room-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.room-code {
  flex: 1;
  display: flex;
  flex-direction: column;
}

.code {
  font-family: var(--font-display);
  font-size: 24px;
  font-weight: 700;
  letter-spacing: 0.1em;
}

.icon-btn {
  width: 36px;
  height: 36px;
  display: grid;
  place-items: center;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.08);
  color: var(--text);
}

.room-row + .hint {
  margin-top: 8px;
}

.members {
  margin: 0 0 12px;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.member {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 34px;
  padding: 0 8px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.04);
}

.member-icon {
  color: var(--text-3);
}

.member-icon--leader {
  color: var(--warm);
}

.member-name {
  flex: 1;
  min-width: 0;
  font-size: 14px;
}

.member-tag {
  font-size: 12px;
  color: var(--text-3);
}

.lead-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 8px;
  border-radius: 7px;
  background: rgba(255, 181, 71, 0.12);
  color: var(--warm);
  font-size: 12px;
  font-weight: 600;
}

.lead-btn--confirm {
  background: var(--warm);
  color: #1a1206;
}

.perm-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 8px;
  border-radius: 7px;
  font-size: 12px;
  font-weight: 600;
  background: rgba(255, 255, 255, 0.06);
  color: var(--text-3);
}

.perm-btn--on {
  background: var(--accent-soft);
  color: var(--accent);
}

.perm-btn:disabled {
  cursor: default;
}

.perm-btn:focus-visible {
  outline: 2px solid var(--accent);
}

.member-perm {
  color: var(--accent);
}

.pause-all {
  margin: -4px 0 8px;
}

.invite-toggle {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  margin-bottom: 8px;
  padding: 0 8px;
  border-radius: 8px;
  color: var(--accent);
  font-size: 13px;
  font-weight: 600;
}

.invite-toggle:hover {
  background: var(--accent-soft);
}

.online-count {
  margin-left: auto;
  font-weight: 400;
  color: var(--text-3);
}

.invite-list {
  max-height: 180px;
  margin-bottom: 10px;
  overflow-y: auto;
}

.chat {
  flex: 1;
  min-height: 160px;
  display: flex;
  flex-direction: column;
  border-radius: 12px;
  background: rgba(0, 0, 0, 0.2);
  box-shadow: inset 0 0 0 1px var(--line);
}

.chat-list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.chat-empty {
  margin: auto;
  font-size: 13px;
  color: var(--text-3);
}

.message {
  display: flex;
  flex-direction: column;
  gap: 1px;
  max-width: 90%;
}

.message--mine {
  align-self: flex-end;
  text-align: right;
}

.message-name {
  font-size: 11px;
  font-weight: 600;
  color: var(--accent);
}

.message--mine .message-name {
  color: var(--text-3);
}

.message-text {
  font-size: 14px;
  line-height: 19px;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}

.chat-form {
  display: flex;
  gap: 6px;
  padding: 8px;
  border-top: 1px solid var(--line);
}

.send-btn {
  width: 38px;
  height: 38px;
  display: grid;
  place-items: center;
  border-radius: 10px;
  background: var(--accent);
  color: var(--accent-ink);
}

.send-btn:disabled {
  opacity: 0.4;
}

.icon-btn:focus-visible,
.lead-btn:focus-visible,
.send-btn:focus-visible {
  outline: 2px solid var(--accent);
}

.error {
  margin: 10px 0 0;
  font-size: 13px;
  color: #ff8a80;
}
</style>
