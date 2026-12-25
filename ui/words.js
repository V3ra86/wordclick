const search = document.querySelector('#search');
const showKnown = document.querySelector('#show-known');
const exportButton = document.querySelector('#export');
const reviewLink = document.querySelector('#review');
const summary = document.querySelector('#summary');
const cards = document.querySelector('#cards');
let records = [];

function element(tag, text, className = '') {
  const item = document.createElement(tag);
  item.textContent = text;
  item.className = className;
  return item;
}

function card(key, record) {
  const item = element('article', '');
  const head = element('div', '', 'card-head');
  const heading = element('h2', '');
  const link = element('a', record.term);
  link.href = `library.html?${new URLSearchParams({ word: record.term, card: key })}`;
  link.target = '_blank';
  link.rel = 'noopener';
  heading.append(link);
  head.append(heading, element('span', record.status === '已会' ? '熟词' : '生词', 'chip'));
  item.append(head);
  const detail = element('details', '', 'word-detail');
  detail.append(element('summary', '查看词义和原句'));
  if (record.senses?.length) {
    item.append(element('p', record.myMeaning || record.senses[0].zh || record.senses[0].text, 'preview'));
    const list = element('ol', '', 'senses');
    dictionary.render(list, record.senses, record.senseMatch, record.term);
    detail.append(list);
    const linked = dictionary.comparison(record);
    if (linked) {
      const comparison = element('details', '', 'word-detail');
      comparison.append(element('summary', `对照释义 · ${dictionary.sourceName(linked)}`));
      const definitions = element('ol', '', 'senses');
      dictionary.render(definitions, [linked], 'comparison', record.term);
      comparison.append(definitions);
      detail.append(comparison);
    }
  } else {
    const source = element('a', '原词条 · Wiktionary ↗', 'dictionary-link');
    source.href = dictionary.wordUrl(record.term);
    source.target = '_blank';
    source.rel = 'noopener noreferrer';
    detail.append(source);
    if (record.myMeaning || record.meaning) item.append(element('p', record.myMeaning || `旧版释义 · ${record.meaning}`, 'preview'));
  }
  if (record.context) detail.append(element('p', record.context, 'context'));
  if (record.sentence) detail.append(element('p', record.sentence, 'sentence'));
  if (record.example) detail.append(element('p', `我的造句 · ${record.example}`, 'context'));
  item.append(detail);
  const foot = element('div', '', 'card-foot');
  const original = cardExamples.source(cardExamples.main(record) || cardExamples.snapshot(record, 'legacy-main'));
  if (original.url) {
    const source = element('a', record.videoId ? `${original.label} · ${record.title || '回到视频'}` : '回网页原处 ↗');
    source.href = original.url;
    source.title = source.textContent;
    source.target = '_blank';
    source.rel = 'noopener';
    foot.append(source);
  } else foot.append(element('span', original.label, 'tip'));
  const toggle = element('button', record.status === '已会' ? '标回不会' : '标为已会');
  toggle.type = 'button';
  toggle.addEventListener('click', async () => {
    toggle.disabled = true;
    try {
      const result = await chrome.runtime.sendMessage({ type: 'status', key, known: record.status !== '已会' });
      if (!result?.ok) throw new Error();
    } catch {
      summary.textContent = '更新失败，请再试一次。';
      toggle.disabled = false;
    }
  });
  foot.append(toggle);
  item.append(foot);
  return item;
}

function render() {
  const query = search.value.toLowerCase().trim();
  const unknown = records.filter(([, record]) => record.status !== '已会').length;
  const due = records.filter(([, record]) => record.status !== '已会' && (record.reviewAt || 0) <= Date.now()).length;
  reviewLink.textContent = `开始复习 · ${due} 张到期`;
  const filtered = records.filter(([, record]) => (showKnown.checked || record.status !== '已会') &&
    `${record.term} ${record.myMeaning || ''} ${record.meaning || ''} ${dictionary.searchableDefinitions(record)}`.toLowerCase().includes(query));
  summary.textContent = records.length
    ? `${unknown} 张生词卡 · 显示 ${filtered.length} 张`
    : '生词本还是空的。到 YouTube 点一下英文字幕试试。';
  cards.replaceChildren(...filtered.map(([key, record]) => card(key, record)));
  exportButton.disabled = !records.length;
}

async function load() {
  try {
    const values = await chrome.storage.local.get(null);
    const provider = dictionary.providerInfo(values.dictionaryProvider);
    const source = document.querySelector('main > .dictionary-link');
    source.href = provider.site;
    source.textContent = `词典来源 · ${provider.siteLabel}`;
    records = Object.entries(values)
      .filter(([key, record]) => key.startsWith('unknown:') && record)
      .sort(([, a], [, b]) => b.lastSeen.localeCompare(a.lastSeen));
    render();
  } catch {
    summary.textContent = '生词本暂时无法打开。';
  }
}

exportButton.disabled = true;
exportButton.addEventListener('click', () => {
  const data = records.map(([, { revision, ...record }]) => record);
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `YouTube-生词本-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
search.addEventListener('input', render);
showKnown.addEventListener('change', render);
chrome.storage.onChanged.addListener(load);
load();
