import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// O app é publicado em https://<usuário>.github.io/capital-finance-calculator/
// A navegação usa hash (#/rota), então não há problema de 404 no GitHub Pages.
export default defineConfig({
  base: process.env.VITE_BASE ?? '/capital-finance-calculator/',
  plugins: [react(), tailwindcss()],
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
})
