import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// Di-host di GitHub Pages: https://khadiam.github.io/vlsm-planner/
export default defineConfig({
  base: '/vlsm-planner/',
  plugins: [react(), tailwindcss()],
})
