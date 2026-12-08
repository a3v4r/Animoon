<template>
  <!-- Логотип в цвет акцента темы; копия src/assets/brand/mark.svg (её берут иконки приложения).
       Встроенный SVG, а не img: картинка не видит CSS-переменные -->
  <svg class="brand-mark" xmlns="http://www.w3.org/2000/svg" viewBox="128 162 722 722" aria-hidden="true" focusable="false">
    <mask :id="maskId">
      <rect x="126" y="176" width="688" height="688" fill="#000" />
      <circle cx="470" cy="520" r="340" fill="#fff" />
      <circle cx="612.8" cy="486" r="272" fill="#000" />
    </mask>
    <rect x="126" y="176" width="688" height="688" class="accent" :mask="`url(#${maskId})`" />
    <!-- подложка глаза: на светлом фоне без неё белок сливается с фоном -->
    <circle cx="640" cy="480" r="208" class="eye-back" />
    <circle cx="640" cy="480" r="145.7" fill="none" stroke="#f5f6f8" stroke-width="80.6" />
    <circle cx="671" cy="467.6" r="83.7" class="accent" />
    <circle cx="677.2" cy="473.8" r="40.3" fill="#0b0c10" />
    <circle cx="643.1" cy="430.4" r="24.8" fill="#fff" />
    <circle cx="708.2" cy="507.9" r="10.85" fill="#fff" />
  </svg>
</template>

<script setup lang="ts">
import { useId } from 'vue'

// на странице бывает несколько логотипов: маске нужен свой id
const maskId = `brand-moon-${useId()}`
</script>

<style scoped>
/* нажатия уходят родителю: в заголовке окна он — область перетаскивания */
.brand-mark {
  pointer-events: none;
}

.accent {
  fill: var(--accent);
}

.eye-back {
  fill: none;
}
</style>

<style>
/* на тёмной теме внутри белка фон и так тёмный, на светлой подкладываем тёмный круг с каёмкой */
html[data-light] .brand-mark .eye-back {
  fill: var(--text);
}
</style>
