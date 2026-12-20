import PrimeVue from 'primevue/config'
import ToastService from 'primevue/toastservice'
import ConfirmationService from 'primevue/confirmationservice'
import AdminPreset from './adminPreset'
import 'primeicons/primeicons.css'

export default function installPrime(app) {
  app.use(PrimeVue, {
    theme: {
      preset: AdminPreset,
      options: { darkModeSelector: '.admin-dark' }
    }
  })
  app.use(ToastService)
  app.use(ConfirmationService)
}
