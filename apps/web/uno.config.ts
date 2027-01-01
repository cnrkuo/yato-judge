import { defineConfig, type PresetWind4Theme, presetWind4 } from 'unocss';

/**
 * The utilities app/ui/classes.ts is written in. Every colour, font and
 * corner here is a variable from app/styles/app.css, so one utility such as
 * `bg-panel` serves both palettes: `data-theme` on <html> swaps the values,
 * never the classes.
 */
export default defineConfig<PresetWind4Theme>({
  // The reset stands in for Bootstrap's reboot.
  presets: [presetWind4({ preflights: { reset: true } })],
  // The default skips .ts, and the class names live in app/ui/classes.ts.
  // Libraries are not ours to scan: words in their code (`invisible`, `p1`)
  // would become utilities, and the stylesheet would change with their versions.
  // Class names live only in app/ui/ (styles/consistency.test.ts enforces it),
  // so scanning the rest of app/ would turn stray words (`container`, `collapse`)
  // into utilities nobody uses.
  content: {
    pipeline: {
      include: [/[\\/]app[\\/]ui[\\/].*\.[jt]sx?($|\?)/],
      exclude: [/[\\/]node_modules[\\/]/, /\.(test|css)\.[jt]sx?($|\?)/],
    },
  },
  // `container` is a key of the kit's class table, not a utility we use.
  blocklist: ['container'],
  theme: {
    colors: {
      page: 'var(--oj-page)',
      panel: 'var(--oj-panel)',
      head: 'var(--oj-head)',
      hover: 'var(--oj-hover)',
      raised: 'var(--oj-raised)',
      own: 'var(--oj-own)',
      line: 'var(--oj-line)',
      rule: 'var(--oj-rule)',
      control: 'var(--oj-control)',
      strong: 'var(--oj-strong)',
      body: 'var(--oj-body)',
      muted: 'var(--oj-muted)',
      faint: 'var(--oj-faint)',
      link: 'var(--oj-link)',
      'link-hover': 'var(--oj-link-hover)',
      ink: { DEFAULT: 'var(--oj-ink)', hover: 'var(--oj-ink-hover)' },
      'on-ink': 'var(--oj-on-ink)',
      ring: 'var(--oj-ring)',
      bar: 'var(--oj-bar)',
      success: { DEFAULT: 'var(--oj-success)', bg: 'var(--oj-success-bg)', line: 'var(--oj-success-line)' },
      danger: { DEFAULT: 'var(--oj-danger)', bg: 'var(--oj-danger-bg)', line: 'var(--oj-danger-line)' },
      warning: { DEFAULT: 'var(--oj-warning)', bg: 'var(--oj-warning-bg)', line: 'var(--oj-warning-line)' },
      info: { DEFAULT: 'var(--oj-info)', bg: 'var(--oj-info-bg)', line: 'var(--oj-info-line)' },
      verdict: {
        accepted: 'var(--oj-verdict-accepted)',
        presentation: 'var(--oj-verdict-presentation)',
        wrong: 'var(--oj-verdict-wrong)',
        limit: 'var(--oj-verdict-limit)',
        output: 'var(--oj-verdict-output)',
        runtime: 'var(--oj-verdict-runtime)',
        compile: 'var(--oj-verdict-compile)',
        restricted: 'var(--oj-verdict-restricted)',
        neutral: 'var(--oj-verdict-neutral)',
      },
    },
    font: { sans: 'var(--oj-font-sans)', mono: 'var(--oj-font-mono)' },
    radius: {
      panel: 'var(--oj-radius-panel)',
      control: 'var(--oj-radius-control)',
      cell: 'var(--oj-radius-cell)',
      grid: 'var(--oj-radius-grid)',
    },
    // Bootstrap's, so every layout changes at the width it did before.
    breakpoint: { sm: '576px', md: '768px', lg: '992px', xl: '1200px', xxl: '1400px' },
  },
});
