<template>
  <div class="friends" :class="{ 'friends--compact': compact }">
    <template v-if="!compact">
      <div class="code-row">
        <div class="code-box">
          <span class="label">Ваш код друга</span>
          <span class="code allow-select">{{ together.myCode ? formatFriendCode(together.myCode) : '…' }}</span>
        </div>
        <button class="ui-btn icon-btn" :disabled="!together.myCode" :title="copied ? 'Скопировано' : 'Скопировать код'" aria-label="Скопировать код друга" @click="copy">
          <v-icon :icon="copied ? 'mdi-check' : 'mdi-content-copy'" size="18" />
        </button>
      </div>

      <form class="add" @submit.prevent="add">
        <input
          v-model="code"
          aria-label="Код друга"
          autocapitalize="characters"
          autocomplete="off"
          class="text-input code-input allow-select"
          maxlength="9"
          placeholder="Код друга, например K7Q2-MX4A"
          spellcheck="false"
        >
        <v-btn :disabled="code.replace(/[^a-z0-9]/gi, '').length !== 8" type="submit" variant="tonal">Добавить</v-btn>
      </form>

      <div class="share">
        <toggle-switch :model-value="together.share" @update:model-value="together.setShare($event)">
          Показывать друзьям, что я смотрю
        </toggle-switch>
      </div>

      <template v-if="together.requests.length">
        <h3 class="section">Заявки</h3>
        <ul class="list">
          <li v-for="request in together.requests" :key="request.client" class="row">
            <v-icon class="row-icon" icon="mdi-account-plus-outline" size="18" />
            <span class="row-name ell">{{ request.name }}</span>
            <button class="ui-btn pill pill--accent" @click="together.acceptFriend(request.client)">Принять</button>
            <button class="ui-btn pill" title="Отклонить" aria-label="Отклонить заявку" @click="together.declineFriend(request.client)">
              <v-icon icon="mdi-close" size="16" />
            </button>
          </li>
        </ul>
      </template>

      <h3 class="section">Друзья</h3>
    </template>

    <p v-if="!visible.length" class="empty">
      {{ compact ? 'Никого из друзей нет в сети' : 'Поделитесь своим кодом или добавьте друга по его коду.' }}
    </p>
    <ul v-else class="list">
      <li v-for="friend in visible" :key="friend.client" class="row">
        <span class="dot" :class="{ 'dot--on': friend.online }" :title="friend.online ? 'В сети' : 'Не в сети'" />
        <span class="row-text">
          <span class="row-name ell">{{ friend.name }}</span>
          <span v-if="friend.activity" class="row-sub ell">{{ friend.activity.title }} · серия {{ friend.activity.ordinal }}</span>
          <span v-else-if="!compact" class="row-sub">{{ friend.online ? 'В сети' : 'Не в сети' }}</span>
        </span>
        <button
          v-if="friend.online && !inRoom(friend.client)"
          class="ui-btn pill pill--accent"
          :disabled="together.invited.has(friend.client)"
          @click="together.inviteFriend(friend.client)"
        >
          {{ together.invited.has(friend.client) ? 'Позвали' : 'Позвать' }}
        </button>
        <span v-else-if="inRoom(friend.client)" class="row-tag">в комнате</span>
        <button v-if="!compact" class="ui-btn pill" :title="`Удалить из друзей: ${friend.name}`" aria-label="Удалить из друзей" @click="remove(friend.client, friend.name)">
          <v-icon icon="mdi-account-remove-outline" size="16" />
        </button>
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import ToggleSwitch from '@/components/ui/ToggleSwitch.vue'
import { formatFriendCode, useWatchTogetherStore } from '@/stores/watchTogether'

const props = defineProps<{ compact?: boolean }>()

const together = useWatchTogetherStore()
const code = ref('')
const copied = ref(false)

// в плеере и комнате — только кого можно позвать прямо сейчас
const visible = computed(() => (props.compact ? together.onlineFriends : together.friends))

function inRoom (client: string): boolean {
  return together.members.some(m => m.client === client)
}

function add (): void {
  if (together.addFriend(code.value)) code.value = ''
}

function remove (client: string, name: string): void {
  if (window.confirm(`Удалить ${name} из друзей?`)) together.removeFriend(client)
}

async function copy (): Promise<void> {
  if (!together.myCode) return
  try {
    await navigator.clipboard.writeText(formatFriendCode(together.myCode))
    copied.value = true
    window.setTimeout(() => { copied.value = false }, 1500)
  } catch {
  }
}
</script>

<style scoped>
.code-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
}

.code-box {
  flex: 1;
  display: flex;
  flex-direction: column;
}

.label {
  font-size: 12px;
  color: var(--text-3);
}

.code {
  font-family: var(--font-display);
  font-size: 22px;
  font-weight: 700;
  letter-spacing: 0.08em;
}

.icon-btn {
  width: 36px;
  height: 36px;
  display: grid;
  place-items: center;
  border-radius: 10px;
  background: rgba(var(--fg-rgb), 0.08);
  color: var(--text);
}

.add {
  display: flex;
  gap: 8px;
}

.text-input {
  flex: 1;
  min-width: 0;
  height: 38px;
  padding: 0 12px;
  border: 1px solid var(--glass-line);
  border-radius: 10px;
  outline: none;
  background: rgba(var(--fg-rgb), 0.06);
  color: var(--text);
  font: inherit;
  font-size: 14px;
}

.text-input:focus {
  border-color: rgba(var(--accent-rgb), 0.55);
}

.code-input {
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.code-input::placeholder {
  font-weight: 400;
  letter-spacing: 0;
  text-transform: none;
}

.share {
  margin-top: 10px;
}

.section {
  margin: 16px 0 8px;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--text-3);
}

.list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.row {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  padding: 4px 8px;
  border-radius: 10px;
  background: rgba(var(--fg-rgb), 0.04);
}

.row-icon {
  color: var(--accent);
}

.dot {
  width: 8px;
  height: 8px;
  flex: none;
  border-radius: 50%;
  background: var(--text-3);
  opacity: 0.5;
}

.dot--on {
  background: #4ade80;
  opacity: 1;
}

.row-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.row-name {
  flex: 1;
  min-width: 0;
  font-size: 14px;
}

.row-sub {
  font-size: 12px;
  color: var(--text-3);
}

.row-tag {
  font-size: 12px;
  color: var(--text-3);
}

.pill {
  height: 28px;
  min-width: 28px;
  padding: 0 10px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 8px;
  background: rgba(var(--fg-rgb), 0.08);
  color: var(--text-2);
  font-size: 12px;
  font-weight: 600;
}

.pill--accent {
  background: var(--accent-soft);
  color: var(--accent);
}

.pill:disabled {
  opacity: 0.6;
}

.icon-btn:focus-visible,
.pill:focus-visible {
  outline: 2px solid var(--accent);
}

.empty {
  margin: 0;
  font-size: 13px;
  line-height: 18px;
  color: var(--text-3);
}

.friends--compact .row {
  min-height: 36px;
}
</style>
