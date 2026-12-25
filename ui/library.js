const $ = id => document.getElementById(id);
const editorForm = $('editor');
const fields = editorForm.elements;
const wordList = $('word-list');
const pendingLookups = new Set();
const params = new URLSearchParams(location.search);
const initialWord = params.get('word');
let records = new Map(), selectedKey = params.get('card') || (initialWord ? `unknown:${dictionary.normalize(initialWord)}` : '');
let editor, senseEdit, comparisonEdit, comparisonRemoving, deleting, updatingExample, lookupStats, loadVersion = 0;
const pronunciationLookups = new Map();

async function request(type, fields) {
  const result = await chrome.runtime.sendMessage({ type, ...fields });
  if (!result?.ok) throw new Error(result?.error || '操作未完成，请重试。');
  return result.data;
}

function show(element, value) {
  element.textContent = value || '';
  element.hidden = !value;
}

function select(key) {
  if (selectedKey !== key) {
    senseEdit = undefined;
    comparisonEdit = undefined;
    $('comparison-details').open = false;
    $('other-examples').open = false;
    $('personal-example').open = false;
    $('example-list').replaceChildren();
  }
  selectedKey = key;
  const url = new URL(location.href);
  const word = records.get(key)?.term;
  if (word) {
    url.searchParams.set('word', word);
    url.searchParams.set('card', key);
  } else {
    url.searchParams.delete('word');
    url.searchParams.delete('card');
  }
  history.replaceState(null, '', url);
}

function renderList() {
  const query = $('search').value.trim().toLowerCase();
  const filter = $('filter').value;
  const frequent = filter === 'frequent';
  const displayed = frequent ? dictionary.frequent(records, lookupStats) : records;
  const due = [...records.values()].filter(record => record.status !== '已会' && (record.reviewAt || 0) <= Date.now()).length;
  let count = 0;
  const groups = new Map();
  for (const [key, record] of displayed) {
    const group = frequent ? key : dictionary.normalize(record.term);
    if (!groups.has(group)) groups.set(group, { term: record.term, count: 0, items: [] });
    groups.get(group).count++;
  }
  for (const [key, record] of displayed) {
    const known = record.status === '已会';
    const glosses = dictionary.searchableDefinitions(record);
    const examples = cardExamples.list(record).map(item => item.context).join(' ');
    const haystack = `${record.term} ${record.myMeaning || ''} ${record.meaning || ''} ${examples} ${glosses}`.toLowerCase();
    if ((filter === 'known' && !known) || (filter === 'unknown' && known) || !haystack.includes(query)) continue;
    count++;
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    if (key === selectedKey) button.setAttribute('aria-current', 'true');
    const title = document.createElement('span');
    title.className = 'list-term';
    const group = groups.get(frequent ? key : dictionary.normalize(record.term));
    const primary = record.senses?.[0];
    title.textContent = group.count > 1 ? record.myMeaning || primary?.zh || primary?.text || '待确认的义项' : record.term;
    if (group.count === 1 || title.textContent === primary?.text) title.lang = 'en';
    const subtitle = document.createElement('span');
    subtitle.className = 'list-gloss';
    const gloss = record.myMeaning || primary?.zh || record.meaning || record.context || (known ? '熟词' : '生词');
    subtitle.textContent = frequent ? `${dictionary.lookupCount(lookupStats, record)} 次 · ${primary?.zh || primary?.text || gloss}`
      : group.count > 1 ? `${known ? '熟词' : '生词'}${record.context ? ` · ${record.context}` : ''}` : gloss;
    button.append(title, subtitle);
    button.addEventListener('click', () => {
      if (editing()) return;
      select(key);
      show($('feedback'), '');
      for (const row of wordList.querySelectorAll('button')) row.removeAttribute('aria-current');
      button.setAttribute('aria-current', 'true');
      renderDetail();
    });
    item.append(button);
    group.items.push(item);
  }
  $('review').textContent = due ? `开始复习 · ${due} 张到期` : '开始复习';
  const extraReview = $('frequent-review');
  extraReview.hidden = !frequent || !displayed.length;
  if (frequent) extraReview.textContent = `练反复查的词义 · ${displayed.length} 张`;
  $('list-count').textContent = frequent && !displayed.length ? '同一生词义项查询至少 2 次后会出现在这里。'
    : records.size ? (count ? `显示 ${count} / ${records.size} 张` : '没有符合条件的词卡') : '生词本还是空的';
  const rows = [];
  for (const { term, count, items } of groups.values()) {
    if (!items.length) continue;
    if (count === 1) { rows.push(...items); continue; }
    const group = document.createElement('li');
    group.className = 'sense-group';
    const heading = document.createElement('p');
    heading.textContent = `${term} · ${count} 个义项`;
    const list = document.createElement('ul');
    list.append(...items);
    group.append(heading, list);
    rows.push(group);
  }
  wordList.replaceChildren(...rows);
}

function renderDetail() {
  const record = records.get(selectedKey);
  editorForm.hidden = !editor;
  $('detail').hidden = Boolean(editor) || !record;
  $('empty').hidden = Boolean(editor || record);
  if (editor || !record) return;
  const senses = record.senses || [];
  const choosing = senseEdit?.key === selectedKey;
  const comparing = comparisonEdit?.key === selectedKey;
  const display = choosing && senseEdit.preview ? senseEdit.preview : senses;
  const schedule = record.status === '已会' ? '熟词' : record.reviewAt > Date.now()
    ? `生词 · ${new Date(record.reviewAt).toLocaleDateString('zh-CN')} 复习` : '生词 · 待复习';
  $('word').textContent = record.term;
  const pronunciation = pronunciationLookups.get(selectedKey);
  const entry = pronunciation?.revision === record.revision ? pronunciation : undefined;
  const primary = display[0];
  const displayedProvider = primary ? dictionary.providerOf(primary) : dictionary.provider(lookupStats?.dictionaryProvider);
  const dictionaryInfo = dictionary.providerInfo(displayedProvider);
  $('dictionary-source').href = dictionaryInfo.site;
  $('dictionary-source').textContent = `${dictionary.youdaoEdition(primary) ? '有道词典' : dictionaryInfo.siteLabel} ↗`;
  const enriched = entry?.sense === dictionary.senseId(primary) ? entry.result : undefined;
  dictionary.renderPronunciation($('pronunciation'), primary?.pronunciations?.length ? primary : enriched || primary, record.term);
  $('load-pronunciation').hidden = Boolean(choosing || primary?.pronunciations?.length || enriched?.pronunciations?.length);
  $('load-pronunciation').disabled = Boolean(entry?.pending);
  $('pronunciation-note').textContent = !choosing && entry?.sense === dictionary.senseId(primary) ? entry.note || '' : '';
  $('word-status').textContent = schedule + (record.status !== '已会' && record.listeningHard ? ' · 听辨待练' : '');
  const sense = dictionary.senseId(senses[0]);
  const count = dictionary.lookupCount(lookupStats, record);
  show($('lookup-count'), sense ? `本义项查询 ${count} 次` : '');
  show($('personal'), record.myMeaning ? `我的释义 · ${record.myMeaning}` : '');
  const match = choosing && senseEdit.preview ? (record.context ? 'manual' : 'common') : record.senseMatch;
  dictionary.render($('senses'), display, match, record.term);
  $('senses').hidden = !display.length;
  show($('legacy'), !display.length ? record.meaning : '');
  const hasMeaning = Boolean(record.myMeaning || display.length || record.meaning);
  $('copy').disabled = !hasMeaning;
  $('definition-empty').hidden = hasMeaning;
  $('lookup').hidden = choosing || comparing || Boolean(senses.length && senses.every(sense => sense.zh));
  $('lookup').disabled = pendingLookups.has(selectedKey);
  $('lookup').textContent = $('lookup').disabled ? '正在查询…' : '补充词典释义';
  const pickerTitle = record.context ? '更换本句义' : '更换义项';
  $('choose-sense').textContent = $('sense-picker-label').textContent = pickerTitle;
  $('choose-sense').setAttribute('aria-expanded', String(choosing));
  $('choose-sense').hidden = choosing || comparing;
  $('choose-sense').disabled = pendingLookups.has(selectedKey);
  $('sense-picker').hidden = !choosing;
  if (choosing) {
    $('sense-choice').disabled = !senseEdit.entries.length || senseEdit.saving;
    $('save-sense').disabled = !senseEdit.preview?.length || senseEdit.saving ||
      dictionary.senseId(senseEdit.preview[0]) === senseEdit.previousSense;
    $('save-new-sense').disabled = $('save-sense').disabled;
    $('cancel-sense').disabled = senseEdit.saving;
  }
  renderComparison(record, choosing);
  renderExamples(record, choosing);
}

function renderComparison(record, choosing) {
  const draft = comparisonEdit?.key === selectedKey ? comparisonEdit : null;
  const linked = dictionary.comparison(record);
  const toggle = $('choose-comparison');
  toggle.hidden = !record.senses?.[0] || choosing || Boolean(draft);
  toggle.disabled = pendingLookups.has(selectedKey);
  toggle.setAttribute('aria-expanded', String(Boolean(draft)));
  toggle.textContent = linked ? '更换对照释义' : '补另一部词典释义';
  $('comparison-details').hidden = !linked || choosing;
  if (linked) {
    $('comparison-summary').textContent = `对照释义 · ${dictionary.sourceName(linked)}`;
    dictionary.render($('comparison-definition'), [linked], 'comparison', record.term);
  }
  $('remove-comparison').disabled = Boolean(draft) || comparisonRemoving === selectedKey;
  $('comparison-picker').hidden = !draft;
  if (!draft) return;
  $('comparison-choice').disabled = !draft.entries.length || draft.saving;
  $('save-comparison').disabled = !draft.sense || draft.saving;
  $('save-comparison').textContent = linked ? '替换对照释义' : '保存对照释义';
  $('cancel-comparison').disabled = draft.saving;
  $('retry-comparison').hidden = !draft.retry;
  $('comparison-authorize').hidden = !draft.permission;
  $('comparison-note').textContent = draft.note;
  $('comparison-preview').hidden = !draft.sense;
  dictionary.render($('comparison-preview'), draft.sense ? [draft.sense] : [], 'comparison', record.term);
}

function renderExamples(record, choosing) {
  const examples = cardExamples.list(record);
  const main = cardExamples.main(record, examples);
  const others = examples.filter(item => item.id !== main?.id);
  const pinned = Boolean(main && main.id === record.mainExampleId);
  const pins = new Set(record.pinnedExampleIds || []);
  const busy = Boolean(updatingExample) || choosing;
  $('pin-example').hidden = !main;
  $('pin-example').disabled = busy;
  $('pin-example').textContent = pinned ? '取消固定' : '固定这句';
  $('pin-example').title = pinned ? '恢复使用最近保存的未固定例句' : '新例句加入后继续用这句复习';
  show($('example-slots'), examples.length ? `保留 ${examples.length}/${cardExamples.limit} 条 · 备用已固定 ${pins.size}/${cardExamples.pinLimit} 条` : '');
  show($('context'), main?.context || record.context);
  const contextExample = main || record;
  $('context-empty').hidden = Boolean(reviewTarget.focus(contextExample.context, record.term, contextExample.targetStart, contextExample.targetOffsets));
  show($('sentence'), main?.sentence || record.sentence);
  $('personal-example').hidden = !record.example;
  $('example').textContent = record.example || '';
  const source = cardExamples.source(main || record);
  const videoId = main?.videoId || (!main && record.videoId);
  $('video').hidden = !videoId || !source.url;
  if (!$('video').hidden) {
    $('video').href = source.url;
    $('video').textContent = (main?.title || record.title) ? `回到视频 · ${main?.title || record.title} ↗` : '回到视频原处 ↗';
  }
  $('web-source').hidden = Boolean(videoId) || !source.url;
  if (!$('web-source').hidden) $('web-source').href = source.url;
  $('other-examples').hidden = !others.length;
  $('other-count').textContent = `查看其余 ${others.length} 条例句`;
  const expanded = new Set([...$('example-list').querySelectorAll('details[open]')].map(row => row.dataset.exampleId));
  const ordered = [...others.filter(item => pins.has(item.id)), ...others.filter(item => !pins.has(item.id))];
  $('example-list').replaceChildren(...ordered.map(item => exampleRow(item, busy, expanded.has(item.id), pins.has(item.id), pins.size)));
}

function exampleRow(item, busy, open, pinned, pinCount) {
  const { url, label } = cardExamples.source(item);
  const li = document.createElement('li');
  const details = document.createElement('details');
  details.className = 'example-row';
  details.dataset.exampleId = item.id;
  details.open = open;
  const summary = document.createElement('summary');
  const preview = document.createElement('span');
  preview.className = 'example-preview';
  preview.lang = 'en';
  preview.textContent = item.context;
  const origin = document.createElement('span');
  origin.className = 'example-origin';
  origin.textContent = pinned ? `已固定 · ${label}` : label;
  summary.append(preview, origin);
  const context = document.createElement('p');
  context.className = 'original';
  context.lang = 'en';
  context.textContent = item.context;
  details.append(summary, context);
  if (item.sentence) {
    const translation = document.createElement('p');
    translation.textContent = item.sentence;
    details.append(translation);
  }
  const actions = document.createElement('div');
  actions.className = 'actions';
  const pin = document.createElement('button');
  pin.type = 'button';
  pin.textContent = '设为主例句';
  pin.disabled = busy;
  pin.addEventListener('click', () => chooseExample(item.id));
  actions.append(pin);
  const keep = document.createElement('button');
  keep.type = 'button';
  keep.textContent = pinned ? '取消固定' : '固定备用';
  keep.disabled = busy || (!pinned && pinCount >= cardExamples.pinLimit);
  keep.setAttribute('aria-pressed', String(pinned));
  keep.addEventListener('click', () => chooseExample(item.id, !pinned));
  actions.append(keep);
  if (url) {
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = item.videoId ? '回视频听原声 ↗' : '回网页原处 ↗';
    actions.append(link);
  }
  details.append(actions);
  li.append(details);
  return li;
}

async function chooseExample(exampleId, pinned) {
  const key = selectedKey;
  const record = records.get(key);
  if (!record || updatingExample || senseEdit) return;
  updatingExample = key;
  renderDetail();
  try {
    const next = await request(pinned === undefined ? 'library-main-example' : 'library-pin-example',
      { key, revision: record.revision, exampleId, pinned });
    if (selectedKey === key) {
      records.set(key, next);
      show($('feedback'), pinned === true ? '已固定这条备用例句。' : pinned === false ? '已取消固定备用例句。'
        : exampleId ? '已设为主例句。' : '已恢复自动选择主例句。');
      renderList();
    }
  } catch (error) {
    if (selectedKey === key) show($('feedback'), error.message);
  } finally {
    updatingExample = undefined;
    if (selectedKey === key) {
      renderDetail();
      $('pin-example').focus();
    }
  }
}

async function load() {
  const current = ++loadVersion;
  try {
    const all = await chrome.storage.local.get(null);
    if (current !== loadVersion) return;
    lookupStats = all;
    records = new Map(Object.entries(all).filter(([key, record]) => key.startsWith('unknown:') && record)
      .sort(([, a], [, b]) => b.lastSeen.localeCompare(a.lastSeen)));
    if (!editor && !records.has(selectedKey)) {
      const word = new URLSearchParams(location.search).get('word');
      const sibling = word && [...records].find(([, record]) => dictionary.normalize(record.term) === dictionary.normalize(word));
      select(sibling?.[0] || records.keys().next().value || '');
    }
    renderList();
    renderDetail();
  } catch {
    show($('feedback'), '生词本暂时无法读取，请刷新页面。');
  }
}

function editing() {
  if (!editor) return false;
  show($('editor-error'), '请先保存或取消当前编辑。');
  return true;
}

function refreshOccurrences() {
  const term = fields.term.value.trim();
  const context = fields.context.value.trim();
  const original = editor?.record;
  const start = original && context === original.context && dictionary.normalize(term) === dictionary.normalize(original.term) ? original.targetStart : null;
  const ranges = reviewTarget.matches(context, term);
  fields.targetStart.replaceChildren(new Option('选择一次出现（可选）', ''));
  for (const [index, range] of ranges.entries()) {
    const around = `${context.slice(Math.max(0, range.start - 22), range.start)}[${context.slice(range.start, range.end)}]${context.slice(range.end, range.end + 25)}`;
    fields.targetStart.append(new Option(`${index + 1}. ${around}`, String(range.start)));
  }
  fields.targetStart.value = ranges.length === 1 ? String(ranges[0].start) : ranges.some(range => range.start === start) ? String(start) : '';
  $('occurrence-label').hidden = ranges.length < 2;
}

function draftValues() {
  const values = Object.fromEntries(['term', 'context', 'myMeaning', 'example'].map(name => [name, fields[name].value.trim()]));
  return { ...values, known: fields.status.value === 'known', targetStart: fields.targetStart.value === '' ? null : Number(fields.targetStart.value) };
}

function edit(key) {
  if (editing()) return;
  senseEdit = undefined;
  comparisonEdit = undefined;
  const record = records.get(key);
  editor = { key, record };
  $('editor-title').textContent = record ? '编辑词卡' : '添加生词';
  for (const name of ['term', 'context', 'myMeaning', 'example']) fields[name].value = record?.[name] || '';
  fields.status.value = record?.status === '已会' ? 'known' : 'unknown';
  refreshOccurrences();
  editor.baseline = draftValues();
  show($('feedback'), '');
  show($('editor-error'), '');
  renderDetail();
  fields.term.focus();
}

async function save(event) {
  event.preventDefault();
  if (!editor || editor.saving) return;
  const draft = editor;
  const values = draftValues();
  const changes = draft.record ? Object.fromEntries(Object.entries(values).filter(([name, value]) => value !== draft.baseline[name])) : values;
  if (!Object.keys(changes).length) { editor = null; renderDetail(); return; }
  draft.saving = $('save').disabled = true;
  try {
    const result = await request('library-save', { key: draft.key, revision: draft.record?.revision, changes });
    editor = null;
    records.set(result.key, result.record);
    select(result.key);
    show($('feedback'), draft.record ? '词卡已更新。' : '词卡已添加。');
    await load();
  } catch (error) {
    show($('editor-error'), error.message);
  } finally {
    draft.saving = $('save').disabled = false;
  }
}

async function copyDefinitions() {
  const linked = $('comparison-details').hidden ? undefined : dictionary.comparison(records.get(selectedKey));
  const comparisonText = linked && [...new Set([`对照释义 · ${dictionary.sourceName(linked)}`, linked.text, linked.zh].filter(Boolean))].join('\n');
  const text = [$('definitions').innerText.trim(), comparisonText].filter(Boolean).join('\n\n');
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    show($('feedback'), '释义已复制。');
  } catch {
    const range = document.createRange();
    range.selectNodeContents($('definitions'));
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    show($('feedback'), '已选中释义，按 Ctrl+C 复制。');
  }
}

async function supplementChinese(senses) {
  if (!globalThis.Translator || senses.every(sense => sense.zh)) return;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45000);
  let engine;
  try {
    engine = await Translator.create({ sourceLanguage: 'en', targetLanguage: 'zh', signal: controller.signal });
    clearTimeout(timer);
    await Promise.all(senses.filter(sense => !sense.zh).map(async sense => {
      const zh = await engine.translate(sense.text, { signal: AbortSignal.timeout(12000) }).catch(() => '');
      if (/\p{Script=Han}/u.test(zh)) sense.zh = zh;
    }));
  } catch {} finally {
    clearTimeout(timer);
    engine?.destroy();
  }
}

function dictionaryError(result, term) {
  const coverage = term && dictionary.coverageNote(result, term);
  if (coverage) return coverage;
  if (result?.state === 'permission') return '请在「设置与备份」里授权访问有道词典。';
  if (result?.state === 'missing') return `${dictionary.providerInfo(result.provider).name} 未查到这个词条。`;
  if (result?.state === 'quota') return '词典请求暂时过多，请稍后重试。';
  return '暂时无法连接词典。';
}

function openComparison() {
  const record = records.get(selectedKey);
  const primary = record?.senses?.[0];
  if (!primary || comparisonEdit || senseEdit || pendingLookups.has(selectedKey)) return;
  comparisonEdit = { key: selectedKey, record, provider: dictionary.otherProvider(dictionary.providerOf(primary)), entries: [] };
  loadComparison(comparisonEdit);
}

async function loadComparison(draft) {
  draft.entries = [];
  draft.sense = undefined;
  draft.retry = draft.permission = false;
  draft.note = `正在查询 ${dictionary.providerInfo(draft.provider).name}…`;
  $('comparison-choice').replaceChildren(new Option('正在读取词典…', ''));
  renderDetail();
  const result = await request('dictionary', { term: draft.record.term, provider: draft.provider }).catch(() => null);
  if (comparisonEdit !== draft) return;
  if (result?.state === 'found') {
    const focus = reviewTarget.focus(draft.record.context, draft.record.term, draft.record.targetStart, draft.record.targetOffsets);
    const evidence = { chinese: focus?.sentence === draft.record.context ? draft.record.sentence : '' };
    draft.entries = dictionary.rank(result.entries, draft.record.term, focus?.sentence || '', focus?.before?.length, focus?.parts, evidence).entries;
    $('comparison-choice').replaceChildren(new Option('请选择与主释义相同的义项', ''), ...draft.entries.map((sense, i) =>
      new Option([sense.part, sense.zh || sense.text].filter(Boolean).join(' · '), String(i))));
    draft.note = `来源 · ${dictionary.sourceName(draft.entries[0])}`;
    renderDetail();
    $('comparison-choice').focus();
    return;
  }
  draft.note = dictionaryError(result);
  draft.permission = result?.state === 'permission';
  draft.retry = true;
  $('comparison-choice').replaceChildren(new Option('暂无可选义项', ''));
  renderDetail();
}

function previewComparison() {
  const draft = comparisonEdit;
  if (!draft || draft.saving) return;
  const value = $('comparison-choice').value;
  const candidate = value === '' ? undefined : draft.entries[Number(value)];
  draft.sense = candidate;
  renderDetail();
  if (!candidate || candidate.zh) return;
  supplementChinese([candidate]).then(() => {
    if (comparisonEdit === draft && draft.sense === candidate) renderDetail();
  });
}

function comparisonFields(key, record, sense) {
  return { key, revision: record.revision, term: record.term, primary: dictionary.senseSourceId(record.senses[0]),
    expected: dictionary.senseSourceId(dictionary.comparison(record)), sense };
}

async function saveComparison() {
  const draft = comparisonEdit;
  if (!draft?.sense || draft.saving) return;
  draft.saving = true;
  renderDetail();
  try {
    await request('store-comparison', comparisonFields(draft.key, draft.record, draft.sense));
    if (comparisonEdit !== draft) return;
    comparisonEdit = undefined;
    $('comparison-details').open = true;
    await load();
    if (selectedKey === draft.key) show($('feedback'), '已保存对照释义。');
  } catch (error) {
    if (comparisonEdit === draft) draft.note = error.message;
  } finally {
    draft.saving = false;
    if (comparisonEdit === draft) renderDetail();
  }
}

async function removeComparison() {
  const key = selectedKey;
  const record = records.get(key);
  if (comparisonRemoving || comparisonEdit || !dictionary.comparison(record)) return;
  comparisonRemoving = key;
  renderDetail();
  try {
    await request('store-comparison', comparisonFields(key, record, null));
    await load();
    if (selectedKey === key) show($('feedback'), '已移除对照释义。');
  } catch (error) {
    if (selectedKey === key) show($('feedback'), error.message);
  } finally {
    comparisonRemoving = undefined;
    if (selectedKey === key) renderDetail();
  }
}

async function lookup() {
  const key = selectedKey;
  const record = records.get(key);
  if (!record || pendingLookups.has(key)) return;
  pendingLookups.add(key);
  renderDetail();
  const notify = text => { if (selectedKey === key && !editor) show($('feedback'), text); };
  try {
    let senses = structuredClone(record.senses || []);
    let match = record.senseMatch;
    if (!senses.length) {
      const result = await request('dictionary', { term: record.term });
      if (result.state !== 'found') throw new Error(dictionaryError(result, record.term));
      const focus = reviewTarget.focus(record.context, record.term, record.targetStart, record.targetOffsets);
      const rank = dictionary.rank(result.entries, record.term, focus?.sentence || '', focus?.before?.length, focus?.parts);
      senses = dictionary.select(result.entries, rank.entries[0]?.id);
      match = focus && !focus.word ? 'uncertain' : rank.match;
      if (senses[0]) request('lookup-stat', { term: record.term, sense: senses[0], queryId: crypto.randomUUID() }).catch(() => {});
    }
    const persist = async () => {
      if (!await request('store-senses', { key, revision: record.revision, senses, match })) throw new Error('词卡已有更新，请重新查询。');
    };
    await persist();
    if (senses.some(sense => !sense.zh)) {
      notify('已显示词典释义，正在补充中文…');
      await supplementChinese(senses);
      await persist();
    }
    notify(senses.every(sense => sense.zh) ? '词典释义已保存。' : '词典释义已保存，中文可在「我的释义」里补充。');
  } catch (error) {
    notify(error.message);
  } finally {
    pendingLookups.delete(key);
    renderDetail();
  }
}

async function lookupPronunciation() {
  const key = selectedKey;
  const record = records.get(key);
  if (!record || pronunciationLookups.get(key)?.pending) return;
  const sense = dictionary.senseId(record.senses?.[0]);
  const entry = { revision: record.revision, sense, pending: true, note: '正在查询音标…' };
  pronunciationLookups.set(key, entry);
  renderDetail();
  try {
    const result = await request('dictionary', { term: record.term });
    if (result.state !== 'found' && result.state !== 'missing') throw new Error(dictionaryError(result, record.term));
    const entries = result.entries || [];
    entry.result = sense ? entries.find(item => dictionary.senseId(item) === sense) : entries[0];
    entry.note = entry.result?.pronunciations?.length ? '' : '词典暂无对应的音标或发音。';
  } catch (error) {
    entry.note = error.message;
  } finally {
    entry.pending = false;
    if (selectedKey === key) renderDetail();
  }
}

async function openSensePicker() {
  const key = selectedKey;
  const record = records.get(key);
  if (!record || senseEdit || comparisonEdit || pendingLookups.has(key)) return;
  const saved = record.senses || [];
  const previousSense = dictionary.senseId(saved[0]);
  const draft = { key, record, previousSense, entries: [], saving: false };
  senseEdit = draft;
  $('sense-choice').replaceChildren(new Option('正在读取词典…', ''));
  $('sense-picker-note').textContent = '选择一个义项可预览释义。';
  renderDetail();

  const result = await request('dictionary', { term: record.term }).catch(() => null);
  if (senseEdit !== draft) return;
  const focus = reviewTarget.focus(record.context, record.term, record.targetStart, record.targetOffsets);
  const ranked = result?.state === 'found'
    ? dictionary.rank(result.entries, record.term, focus?.sentence || '', focus?.before?.length, focus?.parts).entries : [];
  const options = new Map();
  const translations = new Map(saved.map(item => [`${dictionary.providerOf(item)}:${dictionary.senseId(item)}`, item.zh]));
  for (const item of [...ranked, ...saved]) {
    const id = dictionary.senseId(item);
    if (id && !options.has(id)) options.set(id, { ...item, id: options.size,
      zh: item.zh || translations.get(`${dictionary.providerOf(item)}:${id}`) || '' });
  }
  draft.entries = [...options.values()];
  const mixedSources = new Set(draft.entries.map(dictionary.sourceName)).size > 1;
  $('sense-choice').replaceChildren(...draft.entries.map(item => new Option(
    [mixedSources && dictionary.sourceName(item), item.part, item.text].filter(Boolean).join(' · '), String(item.id))));
  if (!draft.entries.length) $('sense-choice').append(new Option('暂无可选义项', ''));
  const selected = options.get(previousSense) || draft.entries[0];
  if (selected) $('sense-choice').value = String(selected.id);
  if (selected && !previousSense) draft.preview = dictionary.select(draft.entries, selected.id);
  draft.note = ranked.length ? '选择义项后，可以更新当前卡片，也可以另存为新生词。'
    : `${dictionaryError(result, record.term)}${saved.length ? '可以从这张卡已保存的义项中选择。' : ''}`;
  $('sense-picker-note').textContent = draft.note;
  renderDetail();
  if (draft.entries.length && document.activeElement === document.body) $('sense-choice').focus();
}

function previewSense() {
  const draft = senseEdit;
  if (!draft?.entries.length || draft.saving) return;
  const choice = Number($('sense-choice').value);
  const primary = draft.entries.find(item => item.id === choice);
  if (!primary) return;
  draft.preview = dictionary.select(draft.entries.filter(item => dictionary.providerOf(item) === dictionary.providerOf(primary)), choice);
  $('sense-picker-note').textContent = draft.note;
  renderDetail();
}

async function saveSense(asNew) {
  const draft = senseEdit;
  if (!draft?.preview?.length || draft.saving) return;
  draft.saving = true;
  renderDetail();
  try {
    const saved = await request(asNew ? 'library-new-sense' : 'library-select-sense', { key: draft.key, revision: draft.record.revision,
      previousSense: draft.previousSense, senses: draft.preview });
    const { key, record } = asNew ? saved : { key: draft.key, record: saved };
    if (senseEdit === draft) {
      senseEdit = undefined;
      records.set(key, record);
      if (asNew) select(key);
      renderList();
      renderDetail();
      show($('feedback'), asNew ? '已另存为新生词，可开始复习。' : '已保存所选义项。');
      $('choose-sense').focus();
    }
    if (record.senses.some(sense => !sense.zh)) {
      const senses = structuredClone(record.senses);
      await supplementChinese(senses);
      if (senses.some((sense, i) => sense.zh !== record.senses[i].zh)) {
        await request('store-senses', { key, revision: record.revision, context: record.context,
          senses, match: record.senseMatch }).catch(() => {});
      }
    }
  } catch (error) {
    if (senseEdit === draft) $('sense-picker-note').textContent = error.message;
  } finally {
    draft.saving = false;
    if (senseEdit === draft) renderDetail();
  }
}

$('add-word').addEventListener('click', () => edit(''));
$('edit').addEventListener('click', () => edit(selectedKey));
$('cancel').addEventListener('click', () => {
  if (editor?.saving) return;
  editor = null;
  load();
});
$('search').addEventListener('input', renderList);
$('filter').addEventListener('change', renderList);
fields.term.addEventListener('input', refreshOccurrences);
fields.context.addEventListener('input', refreshOccurrences);
editorForm.addEventListener('submit', save);
$('copy').addEventListener('click', copyDefinitions);
$('lookup').addEventListener('click', lookup);
$('load-pronunciation').addEventListener('click', lookupPronunciation);
$('pin-example').addEventListener('click', () => {
  const record = records.get(selectedKey);
  const main = record && cardExamples.main(record);
  if (main) chooseExample(record.mainExampleId ? null : main.id);
});
$('choose-sense').addEventListener('click', openSensePicker);
$('choose-comparison').addEventListener('click', openComparison);
$('comparison-choice').addEventListener('change', previewComparison);
$('save-comparison').addEventListener('click', saveComparison);
$('remove-comparison').addEventListener('click', removeComparison);
$('retry-comparison').addEventListener('click', () => { if (comparisonEdit) loadComparison(comparisonEdit); });
$('cancel-comparison').addEventListener('click', () => {
  comparisonEdit = undefined;
  renderDetail();
  $('choose-comparison').focus();
});
$('sense-choice').addEventListener('change', previewSense);
$('save-sense').addEventListener('click', () => saveSense(false));
$('save-new-sense').addEventListener('click', () => saveSense(true));
$('cancel-sense').addEventListener('click', () => {
  senseEdit = undefined;
  renderDetail();
  $('choose-sense').focus();
});
$('delete').addEventListener('click', () => {
  const record = records.get(selectedKey);
  if (!record) return;
  deleting = { key: selectedKey, revision: record.revision };
  $('delete-note').textContent = `移除「${record.term}」及这张词卡的复习记录？`;
  $('delete-dialog').returnValue = '';
  $('delete-dialog').showModal();
});
$('delete-dialog').addEventListener('close', async () => {
  if ($('delete-dialog').returnValue !== 'delete' || !deleting) return;
  try {
    await request('library-delete', deleting);
    show($('feedback'), '词卡已移除。');
    await load();
  } catch (error) {
    show($('feedback'), error.message);
  }
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && Object.keys(changes).some(key => key.startsWith('unknown:') || key.startsWith('lookups:'))) load();
});
load();
