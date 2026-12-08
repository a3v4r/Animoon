import { createRouter, createWebHashHistory, type RouteComponent } from 'vue-router'
import { isTv } from '@/utils/tv'

type Lazy = () => Promise<RouteComponent>

/** На телевизоре свои экраны (src/tv), плеер и вход общие */
function screen (desktop: Lazy, tv: Lazy): Lazy {
  return isTv ? tv : desktop
}

const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', redirect: '/releases' },
    {
      path: '/releases',
      name: 'releases',
      component: screen(() => import('@/views/ReleasesView.vue'), () => import('@/tv/views/TvHome.vue')),
      meta: { hero: true }
    },
    { path: '/catalog', name: 'catalog', component: screen(() => import('@/views/CatalogView.vue'), () => import('@/tv/views/TvCatalog.vue')) },
    { path: '/schedule', name: 'schedule', component: screen(() => import('@/views/ScheduleView.vue'), () => import('@/tv/views/TvSchedule.vue')) },
    { path: '/favorites', name: 'favorites', component: screen(() => import('@/views/FavoritesView.vue'), () => import('@/tv/views/TvFavorites.vue')) },
    { path: '/together', name: 'together', component: () => import('@/views/TogetherView.vue') },
    { path: '/login', name: 'login', component: () => import('@/views/LoginView.vue') },
    { path: '/settings', name: 'settings', component: screen(() => import('@/views/SettingsView.vue'), () => import('@/tv/views/TvSettings.vue')) },
    {
      path: '/release/:id',
      name: 'release',
      component: screen(() => import('@/views/ReleaseView.vue'), () => import('@/tv/views/TvRelease.vue')),
      props: true,
      meta: { hero: true }
    },
    {
      path: '/watch/:id/:ordinal',
      name: 'watch',
      component: () => import('@/views/WatchView.vue'),
      props: true,
      meta: { fullscreenLayout: true }
    },
    // поиск на ПК — строка в шапке, на ТВ — отдельный экран со своей клавиатурой
    ...(isTv ? [{ path: '/search', name: 'search', component: () => import('@/tv/views/TvSearch.vue') }] : [])
  ]
})

export default router
