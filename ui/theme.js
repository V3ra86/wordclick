const appearance = (() => {
  const palettes = {
    green: { paper: '#edf5e9', surface: '#f7fbf4', wash: '#e4efdf', line: '#d4e2d0', border: '#bfceba',
      'accent-soft': '#e1eee0', 'accent-border': '#b5c9b0' },
    white: { paper: '#ffffff', surface: '#ffffff', wash: '#f3f5f3', line: '#e2e6e2', border: '#cbd2cc',
      'accent-soft': '#eef3ef', 'accent-border': '#c3d2c6' }
  };
  const variables = Object.keys(palettes.green);
  const validTheme = value => Object.hasOwn(palettes, value) ? value : 'default';
  const validScale = value => ['1', '1.15', '1.3', '1.5'].includes(value) ? value : '1';
  const settings = {
    appearance: { selector: '[data-appearance]', normalize: validTheme },
    fontScale: { selector: '[data-font-scale]', normalize: validScale }
  };
  const keys = Object.keys(settings);

  function apply(element, values) {
    if (Object.hasOwn(values, 'appearance')) {
      const palette = palettes[validTheme(values.appearance)];
      for (const key of variables) {
        if (palette) element.style.setProperty(`--${key}`, palette[key]);
        else element.style.removeProperty(`--${key}`);
      }
    }
    if (Object.hasOwn(values, 'fontScale')) {
      const scale = validScale(values.fontScale);
      if (scale === '1') element.style.removeProperty('--font-scale');
      else element.style.setProperty('--font-scale', scale);
    }
  }

  if (location.protocol === 'file:') {
    const initial = chrome.storage.local.get(keys);
    for (const [key, { selector, normalize }] of Object.entries(settings)) {
      const picker = document.querySelector(selector);
      const update = value => {
        apply(document.documentElement, { [key]: value });
        if (picker) picker.value = normalize(value);
      };
      let changed = false;
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local' || !changes[key]) return;
        changed = true;
        update(changes[key].newValue);
      });
      initial.then(values => { if (!changed) update(values[key]); }).catch(() => {});
      picker?.addEventListener('change', () => {
        chrome.storage.local.set({ [key]: normalize(picker.value) }).catch(() => {
          chrome.storage.local.get(key).then(values => update(values[key])).catch(() => update(undefined));
        });
      });
    }
  }
  return { apply };
})();
