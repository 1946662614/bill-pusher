import { createRouter, createMemoryHistory } from 'vue-router'

const routes = [
  { path: '/', redirect: '/dashboard' },
  { path: '/dashboard', name: 'Dashboard', component: () => import('../views/Dashboard.vue') },
  { path: '/contracts', name: 'Contracts', component: () => import('../views/ContractManage.vue') },
  { path: '/templates', name: 'Templates', component: () => import('../views/TemplateConfig.vue') },
  { path: '/smtp', name: 'Smtp', component: () => import('../views/SmtpConfig.vue') },
  { path: '/logs', name: 'Logs', component: () => import('../views/SendLogs.vue') }
]

const router = createRouter({
  history: createMemoryHistory(),
  routes
})

export default router
