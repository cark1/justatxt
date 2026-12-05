import { resolve } from 'path'
import { defineConfig } from 'electron-vite'

// Two pages: the editor (one window per file) and the first-launch onboarding screen.
export default defineConfig({
  main: {},
  preload: {
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/preload/index.ts'),
          onboarding: resolve(__dirname, 'src/preload/onboarding.ts')
        }
      }
    }
  },
  renderer: {
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/renderer/index.html'),
          onboarding: resolve(__dirname, 'src/renderer/onboarding.html')
        }
      }
    }
  }
})
