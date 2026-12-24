/** @type {import('stylelint').Config} */
export default {
  extends: ['stylelint-config-standard'],
  rules: {
    'declaration-no-important': true,
    'selector-max-id': 0,
    'color-no-hex': true,
    'function-disallowed-list': [
      'rgb',
      'rgba',
      'hsl',
      'hsla',
      'oklch',
      'oklab',
      'lch',
      'lab',
      'color',
    ],
    'declaration-property-value-disallowed-list': {
      '/.*/': ['/https?:\\/\\//i'],
      // One type scale and two cut sizes: use the tokens, not raw pixels.
      'font-size': ['/^\\d+(\\.\\d+)?px$/'],
      font: ['/(^|\\s)\\d+(\\.\\d+)?px(\\s*\\/|\\s+var\\(--font)/'],
      'border-radius': ['/^\\d+px 0(px)?$/'],
    },
    'selector-class-pattern': [
      '^[a-z][a-zA-Z0-9-]+$',
      {
        message: 'Expected class selector to be camelCase or kebab-case',
      },
    ],
  },
  overrides: [
    {
      files: ['src/tokens/**/*.css'],
      rules: {
        'color-no-hex': null,
        'function-disallowed-list': null,
      },
    },
  ],
};
