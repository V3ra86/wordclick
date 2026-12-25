(() => {
  const $ = id => document.getElementById(id);
  let history = [], cards = new Map(), version = 0, notice = '';
  const pending = new Set();
  const dateFormat = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

  function element(tag, text, className) {
    const node = document.createElement(tag);
    node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function savedKey(row) {
    const candidates = cards.get(dictionary.normalize(row.capture.term)) || [];
    const sense = dictionary.senseId(row.senses[0]);
    const matching = candidates.find(([, record]) => sense ? sense === dictionary.senseId(record.senses?.[0]) :
      !record.senses?.length && (reviewTarget.same(record, row.capture) || cardExamples.list(record).some(item =>
        reviewTarget.same({ ...item, term: record.term }, row.capture))));
    const linked = sense && candidates.find(([, record]) =>
      dictionary.senseSourceId(dictionary.comparison(record)) === dictionary.senseSourceId(row.senses[0]));
    return matching?.[0] || linked?.[0] || (!sense && candidates.length === 1 && !candidates[0][1].senses?.length ? candidates[0][0] : '');
  }

  function render() {
    const search = $('search').value.trim().toLowerCase();
    const rows = history.map(row => ({ row, key: savedKey(row) })).filter(({ row, key }) => {
      const first = row.senses[0];
      return (!$('unsaved').checked || !key) && `${row.capture.term} ${first?.text || ''} ${first?.zh || ''} ${row.capture.context}`.toLowerCase().includes(search);
    });
    $('summary').textContent = notice || (history.length ? `显示 ${rows.length} / ${history.length} 条 · 最近最多保留 60 条`
      : '目前没有查词记录。打开视频查词卡或网页查词卡后，结果会出现在这里。');
    $('clear').disabled = !history.length;
    $('history').replaceChildren(...rows.map(({ row, key }) => {
      const node = element('li', '', 'surface history-row');
      const heading = element('h2', row.capture.term);
      heading.lang = 'en';
      const first = row.senses[0];
      const header = element('div', '', 'history-heading');
      header.append(heading, element('span', dateFormat.format(new Date(row.at)), 'support'));
      node.append(header);
      if (first) {
        if (first.zh) node.append(element('p', first.zh));
        const definition = element('p', [first.part, first.text].filter(Boolean).join(' · '), 'support');
        definition.lang = 'en';
        node.append(definition);
      } else {
        node.append(element('p', row.state === 'missing' ? '词典未找到词条' : '暂无词典释义', 'support'));
      }
      if (row.capture.context) {
        const context = element('p', row.capture.context, 'history-context');
        context.lang = 'en';
        node.append(context);
      }
      const actions = element('div', '', 'row');
      const source = cardExamples.source({ ...row.capture, url: row.capture.webExample?.url });
      if (source.url) {
        const link = element('a', `${source.label} ↗`);
        link.href = source.url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        actions.append(link);
      }
      if (key) {
        const link = element('a', '打开已存词卡', 'button');
        link.href = `library.html?${new URLSearchParams({ card: key })}`;
        actions.append(link);
      } else {
        const save = element('button', pending.has(row.id) ? '正在加入…' : '加入生词本');
        save.type = 'button';
        save.disabled = pending.has(row.id);
        save.addEventListener('click', () => saveRow(row));
        actions.append(save);
      }
      node.append(actions);
      return node;
    }));
  }

  async function load() {
    const current = ++version;
    try {
      const all = await chrome.storage.local.get(null);
      if (current !== version) return;
      history = all.lookupHistory || [];
      cards = new Map();
      for (const [key, record] of Object.entries(all)) {
        if (!key.startsWith('unknown:') || !record?.term) continue;
        const term = dictionary.normalize(record.term);
        if (!cards.has(term)) cards.set(term, []);
        cards.get(term).push([key, record]);
      }
      render();
    } catch { $('summary').textContent = '暂时无法读取查词记录。'; }
  }

  async function request(type, fields = {}) {
    const result = await chrome.runtime.sendMessage({ type, ...fields });
    if (!result?.ok) throw new Error(result?.error || '暂时无法保存，请重试。');
    return result.data;
  }

  async function saveRow(row) {
    if (pending.has(row.id)) return;
    pending.add(row.id);
    notice = '';
    render();
    try {
      const result = await request('history-save', { id: row.id });
      notice = result.existing ? '这个义项已经在生词本里。' : result.examplesFull ? '词卡已保存，例句位置已满。' : `已加入生词本 · ${row.capture.term}`;
    } catch (error) { notice = error.message; }
    finally { pending.delete(row.id); await load(); }
  }

  $('search').addEventListener('input', () => { notice = ''; render(); });
  $('unsaved').addEventListener('change', () => { notice = ''; render(); });
  $('clear').addEventListener('click', () => $('confirm').showModal());
  $('confirm').addEventListener('close', async event => {
    if (event.target.returnValue !== 'clear') return;
    try { await request('history-clear'); notice = '查词历史已清空。'; }
    catch (error) { notice = error.message; }
    await load();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && Object.keys(changes).some(key => key === 'lookupHistory' || key.startsWith('unknown:'))) load();
  });
  load();
})();
