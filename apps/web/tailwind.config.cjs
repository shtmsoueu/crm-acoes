// Cores, fontes e raios vêm SÓ do preset gerado de docs/11-design-tokens.json (via @crm/ui).
/** @type {import('tailwindcss').Config} */
module.exports = {
  presets: [require('@crm/ui/tailwind-preset')],
  content: ['./app/**/*.{ts,tsx}', './lib/**/*.{ts,tsx}'],
  corePlugins: { preflight: true },
};
