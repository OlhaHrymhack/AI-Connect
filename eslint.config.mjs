import withNuxt from './.nuxt/eslint.config.mjs'

export default withNuxt(
  { ignores: ['design/**', '.factory/**', '.claude/**', '.pnpm-store/**', 'tests/fixtures/**/.nuxt/**', 'tests/fixtures/**/.output/**'] },
  { rules: { 'vue/no-v-html': 'error' } },
)
