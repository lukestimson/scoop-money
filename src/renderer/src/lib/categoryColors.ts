/**
 * One fixed color per spending category, shared by every screen.
 *
 * Eight validated categorical hues (dataviz reference palette, light and dark steps)
 * act as families; related categories take a darker or lighter shade of their
 * family hue. Seventeen categories cannot all be told apart by hue alone, so charts
 * always label each mark by name as well.
 */

type Hue = { light: string; dark: string }

const HUES = {
  blue: { light: '#2a78d6', dark: '#3987e5' },
  orange: { light: '#eb6834', dark: '#d95926' },
  aqua: { light: '#1baf7a', dark: '#199e70' },
  yellow: { light: '#eda100', dark: '#c98500' },
  magenta: { light: '#e87ba4', dark: '#d55181' },
  green: { light: '#008300', dark: '#0ca30c' },
  violet: { light: '#6250d6', dark: '#9085e9' },
  red: { light: '#e34948', dark: '#e66767' }
} satisfies Record<string, Hue>

type Shade = 'base' | 'darker' | 'lighter'

const CATEGORY_FAMILIES: Record<string, [keyof typeof HUES, Shade]> = {
  Rent: ['blue', 'base'],
  Insurance: ['blue', 'darker'],
  Dining: ['orange', 'base'],
  Coffee: ['orange', 'darker'],
  'Bar/ Alcohol': ['orange', 'lighter'],
  Groceries: ['aqua', 'base'],
  Utilities: ['yellow', 'base'],
  Internet: ['yellow', 'darker'],
  Entertainment: ['magenta', 'base'],
  Travel: ['magenta', 'darker'],
  Transportation: ['green', 'base'],
  'Gas/Automotive': ['green', 'lighter'],
  Subscriptions: ['violet', 'base'],
  'AI Fees': ['violet', 'darker'],
  'Business Expenses': ['violet', 'lighter'],
  Shopping: ['red', 'base'],
  'Other Services': ['red', 'darker']
}

const NEUTRAL: Hue = { light: '#a1a1aa', dark: '#71717a' }
/** Rolled-up remainder ("Other") in charts. */
export const OTHER_COLOR: Hue = { light: '#d4d4d8', dark: '#52525b' }

function mix(hex: string, target: number, amount: number): string {
  const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  return `#${channels
    .map((c) => Math.round(c + (target - c) * amount).toString(16).padStart(2, '0'))
    .join('')}`
}

function shade(hue: Hue, step: Shade): Hue {
  if (step === 'base') return hue
  if (step === 'darker') return { light: mix(hue.light, 0, 0.28), dark: mix(hue.dark, 0, 0.22) }
  return { light: mix(hue.light, 255, 0.35), dark: mix(hue.dark, 255, 0.3) }
}

const HUE_KEYS = Object.keys(HUES) as Array<keyof typeof HUES>

/** Light and dark colors for a spending category. Unknown categories get a stable lighter family shade. */
export function categoryColors(category: string): Hue {
  const name = category.trim()
  if (!name || name === 'Uncategorized') return NEUTRAL
  const known = CATEGORY_FAMILIES[name]
  if (known) return shade(HUES[known[0]], known[1])
  let hash = 0
  for (const char of name.toLowerCase()) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return shade(HUES[HUE_KEYS[hash % HUE_KEYS.length]], 'lighter')
}

/** Inline style that exposes the category colors as CSS variables for `bg-(--swatch)`-style classes. */
export function categorySwatchStyle(category: string): React.CSSProperties {
  const { light, dark } = categoryColors(category)
  return { '--swatch-light': light, '--swatch-dark': dark } as React.CSSProperties
}
