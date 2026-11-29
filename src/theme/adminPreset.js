import { definePreset } from '@primeuix/themes'
import Aura from '@primeuix/themes/aura'

// 管理后台主题：在 Aura 上把主色换成“墨色”、表面换成石墨灰（zinc），
// 与前台“只用中性色和墨色、没有强调色”的规则一致。
// 主按钮 = 最实的一块（亮色近黑、暗色近白），选中/高亮只是更实一档的灰。
const zinc = {
  50: '{zinc.50}', 100: '{zinc.100}', 200: '{zinc.200}', 300: '{zinc.300}', 400: '{zinc.400}',
  500: '{zinc.500}', 600: '{zinc.600}', 700: '{zinc.700}', 800: '{zinc.800}', 900: '{zinc.900}', 950: '{zinc.950}'
}

const AdminPreset = definePreset(Aura, {
  semantic: {
    primary: zinc,
    colorScheme: {
      light: {
        surface: { 0: '#ffffff', ...zinc },
        primary: {
          color: '{zinc.900}',
          contrastColor: '#ffffff',
          hoverColor: '{zinc.800}',
          activeColor: '{zinc.700}'
        },
        highlight: {
          background: '{zinc.100}',
          focusBackground: '{zinc.200}',
          color: '{zinc.900}',
          focusColor: '{zinc.900}'
        }
      },
      dark: {
        surface: { 0: '#ffffff', ...zinc },
        primary: {
          color: '{zinc.100}',
          contrastColor: '{zinc.950}',
          hoverColor: '{zinc.200}',
          activeColor: '{zinc.300}'
        },
        highlight: {
          background: 'rgba(250, 250, 250, 0.10)',
          focusBackground: 'rgba(250, 250, 250, 0.16)',
          color: 'rgba(255, 255, 255, 0.92)',
          focusColor: 'rgba(255, 255, 255, 0.92)'
        }
      }
    }
  }
})

export default AdminPreset
