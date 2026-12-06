import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { devApi } from './dev/api-plugin'

export default defineConfig({
  plugins: [react(), tailwindcss(), devApi()],
})
