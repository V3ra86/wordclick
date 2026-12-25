(() => {
  const root = document.querySelector('#lookup-card');
  const search = document.querySelector('#search');
  const input = document.querySelector('#query');
  const heading = document.querySelector('#word');
  const hint = document.querySelector('#hint');
  const result = document.querySelector('#result');
  const addContext = document.querySelector('#add-context');
  const contextStatus = document.querySelector('#context-status');
  const context = document.querySelector('#web-context');
  const original = document.querySelector('#original');
  const originalLink = document.querySelector('#original-link');
  const desktop = window.desktopBridge.desktop;
  const sourcePanel = document.querySelector('#source-panel');
  const sourceText = document.querySelector('#source-text');
  const sourceTokens = document.querySelector('#source-tokens');
  const phraseMode = document.querySelector('#phrase-mode');
  const querySource = document.querySelector('#query-source');
  const standalone = { context: '', standalone: true };
  let active, selection;
  let lastInput, picked = new Set();

  const sheet = new CSSStyleSheet();
  sheet.replaceSync(lookupCard.styles);
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  root.innerHTML = lookupCard.markup;
  const card = lookupCard.attach(root, {
    getActive: () => active,
    message,
    navigate,
    pronunciation: result.querySelector('.pronunciation'),
    initializeTranslator: lookupCard.createTranslator()
  });

  async function message(type, fields) {
    const response = await chrome.runtime.sendMessage({ type, ...fields });
    if (!response?.ok) throw new Error(response?.error || '无法连接生词本。');
    return response.data;
  }

  function navigate(term, caption, navigation = {}) {
    input.value = term;
    hint.textContent = '';
    result.hidden = false;
    heading.textContent = term;
    active = { term, caption, trail: navigation.trail || [], loadingSense: true,
      focus: reviewTarget.focus(caption.context, term, caption.targetStart) };
    card.start(active, navigation);
    syncContext();
    if (navigation.focus) heading.focus({ preventScroll: true });
  }

  function lookup(value, focus, queryId, startedAt) {
    const term = dictionary.queryTerm(value);
    if (term) {
      navigate(term, standalone, { focus, queryId, startedAt });
      return;
    }
    active = undefined;
    card.reset();
    result.hidden = true;
    hint.textContent = '请选择或输入英文单词或短语，最多 90 个字符。';
  }

  function syncContext() {
    const example = active?.caption.webExample || active?.caption.desktopExample;
    const fromMenu = active && active.queryId === selection?.id;
    addContext.hidden = !fromMenu || !selection.example || Boolean(example);
    const note = fromMenu && !example ? ({ editable: '编辑区只使用选中的文字。',
      unavailable: '未能读取原句。可以继续查词和加入生词本。' })[selection.contextState] : '';
    contextStatus.textContent = note || '';
    contextStatus.hidden = !note;
    context.hidden = !example;
    if (example) {
      original.textContent = example.context;
      originalLink.hidden = !example.url;
      if (example.url) originalLink.href = example.url;
    }
  }

  addContext.addEventListener('click', () => {
    if (!active || active.queryId !== selection?.id || !selection.example) return;
    const example = selection.example;
    navigate(active.term, { ...standalone, context: example.context, targetStart: example.targetStart, webExample: example },
      { queryId: active.queryId, startedAt: active.startedAt, lookup: active.lookup, provider: active.requestedProvider, temporary: active.temporary,
        trail: active.trail, focus: true, reassign: true });
  });

  search.addEventListener('submit', event => {
    event.preventDefault();
    lookup(input.value, true);
  });

  function lookupContext(term, before, through, after) {
    const normalizeSpaces = value => value.replace(/\s+/g, ' ').trimStart();
    const context = normalizeSpaces(before + through + after).trimEnd();
    const low = normalizeSpaces(before).length;
    const high = normalizeSpaces(before + through).length;
    const match = reviewTarget.matches(context, term).filter(range => range.start >= low && range.end <= high);
    const focus = match.length === 1 && reviewTarget.focus(context, term, match[0].start);
    navigate(term, focus?.cloze && focus.sentence.length <= 800 ? { ...standalone, context: focus.sentence,
      targetStart: focus.before.length, desktopExample: { context: focus.sentence, targetStart: focus.before.length } } : standalone);
  }

  function renderTokens() {
    const tokens = [...sourceText.value.matchAll(reviewTarget.tokens)];
    const ordered = [...picked].sort((a, b) => a - b);
    const first = tokens[ordered[0]];
    const last = tokens[ordered.at(-1)];
    const selected = first && last && ordered.length === ordered.at(-1) - ordered[0] + 1 ?
      sourceText.value.slice(first.index, last.index + last[0].length) : '';
    const term = dictionary.queryTerm(selected);
    querySource.disabled = !term;
    querySource.onclick = () => {
      if (!term) return;
      lookupContext(term, sourceText.value.slice(0, first.index), selected, sourceText.value.slice(first.index + selected.length));
    };
    sourceTokens.replaceChildren(...tokens.map((token, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = token[0];
      button.setAttribute('aria-pressed', String(picked.has(index)));
      button.addEventListener('click', () => {
        if (phraseMode.getAttribute('aria-pressed') !== 'true') {
          lookupContext(token[0], sourceText.value.slice(0, token.index), token[0], sourceText.value.slice(token.index + token[0].length));
        } else {
          if (picked.has(index)) picked.delete(index);
          else picked.add(index);
          renderTokens();
          sourceTokens.children[index]?.focus();
        }
      });
      return button;
    }));
  }

  function useInput(value) {
    if (!value || (value.id && value.id === lastInput)) return;
    lastInput = value.id;
    if (value.message) { hint.textContent = value.message; return; }
    if (!value.text) { hint.textContent = '剪贴板里没有文字。'; return; }
    const term = dictionary.queryTerm(value.text);
    const direct = term && !value.image && term.split(' ').length <= 5;
    sourcePanel.hidden = false;
    sourceText.value = direct ? [value.before, value.text, value.after].join('') : value.text;
    picked = new Set();
    renderTokens();
    if (direct) lookupContext(term, value.before || '', value.text, value.after || '');
    else hint.textContent = value.image ? '核对识别结果，再点词或选短语。' : '点下方的词，也可以选短语。';
  }

  sourceText.addEventListener('input', () => { picked = new Set(); renderTokens(); });
  phraseMode.addEventListener('click', () => {
    phraseMode.setAttribute('aria-pressed', String(phraseMode.getAttribute('aria-pressed') !== 'true'));
    picked = new Set();
    renderTokens();
  });
  desktop.onInput(useInput);
  desktop.getInput().then(useInput).catch(() => {});
  desktop.onStatus(text => { hint.textContent = text; });
  document.querySelector('#clipboard-text').addEventListener('click', async () => useInput({ text: await desktop.clipboardText() }));
  document.querySelector('#clipboard-image').addEventListener('click', () => desktop.clipboardImage());
  document.querySelector('#capture-screen').addEventListener('click', () => desktop.capture());
  document.querySelector('#video-form').addEventListener('submit', async event => {
    event.preventDefault();
    try { await desktop.openVideo(document.querySelector('#video-url').value); }
    catch (error) { hint.textContent = error.message.replace(/^.*Error: /, ''); }
  });

  async function receiveSelection() {
    const window = await chrome.windows.getCurrent();
    const key = `lookup:${window.id}`;
    let received = false;
    const apply = query => {
      const repeat = selection?.id === query.id;
      selection = query;
      if (repeat) syncContext();
      else lookup(query.term, false, query.id, query.startedAt);
    };
    chrome.storage.onChanged.addListener((changes, area) => {
      const query = changes[key]?.newValue;
      if (area !== 'session' || !query) return;
      received = true;
      apply(query);
    });
    const initial = (await chrome.storage.session.get(key))[key];
    if (!received && initial) apply(initial);
  }

  receiveSelection().catch(() => {
    hint.textContent = '没能读取选词。可以在上方输入英文查询。';
  });
})();
