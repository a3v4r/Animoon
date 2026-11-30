<template>
  <transition name="pop">
    <aside v-if="together.invite" class="invite" role="alertdialog" aria-labelledby="invite-title">
      <span class="icon" aria-hidden="true"><v-icon icon="mdi-account-multiple-plus" size="22" /></span>
      <div class="text">
        <div id="invite-title" class="title">{{ together.invite.from.name }} зовёт смотреть вместе</div>
        <div v-if="together.invite.activity" class="sub ell">
          {{ together.invite.activity.title }} · серия {{ together.invite.activity.ordinal }}
        </div>
      </div>
      <div class="actions">
        <v-btn color="secondary" size="small" @click="together.acceptInvite()">Присоединиться</v-btn>
        <v-btn size="small" variant="text" @click="together.declineInvite()">Не сейчас</v-btn>
      </div>
    </aside>
    <div v-else-if="together.friendNotice" class="notice" role="status">{{ together.friendNotice }}</div>
  </transition>
</template>

<script setup lang="ts">
import { useWatchTogetherStore } from '@/stores/watchTogether'

const together = useWatchTogetherStore()
</script>

<style scoped>
.invite,
.notice {
  position: fixed;
  left: 50%;
  top: calc(var(--bar-height) + 12px);
  z-index: 40;
  transform: translateX(-50%);
  border-radius: 14px;
  background: var(--surface-2);
  box-shadow: inset 0 0 0 1px var(--line-2), 0 16px 40px rgba(0, 0, 0, 0.5);
}

.invite {
  width: min(520px, calc(100vw - 32px));
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 14px;
}

.notice {
  max-width: calc(100vw - 32px);
  padding: 10px 16px;
  font-size: 14px;
}

.icon {
  flex: none;
  color: var(--accent);
}

.text {
  flex: 1;
  min-width: 0;
}

.title {
  font-size: 14px;
  font-weight: 600;
}

.sub {
  margin-top: 2px;
  font-size: 12px;
  color: var(--text-3);
}

.actions {
  flex: none;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

@media (max-width: 760px) {
  .invite {
    flex-wrap: wrap;
  }

  .actions {
    flex-direction: row;
    width: 100%;
    justify-content: flex-end;
  }
}

.pop-enter-active,
.pop-leave-active {
  transition: opacity 0.2s, transform 0.2s;
}

.pop-enter-from,
.pop-leave-to {
  opacity: 0;
  transform: translate(-50%, -8px);
}

@media (prefers-reduced-motion: reduce) {
  .pop-enter-active,
  .pop-leave-active {
    transition: none;
  }
}
</style>
