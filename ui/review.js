const $ = name => document.getElementById(name);
const batchSize = 8;
const progress = $('progress');
const quiz = $('quiz');
const answer = $('answer');
const notice = $('notice');
const example = $('example');
const revealButton = $('show-answer');
const translateButton = $('back-translate');
const translation = $('translation');
const clozeMode = $('cloze');
const meaningMode = $('meaning-mode');
const wordMode = $('word-mode');
const listeningMode = $('listening-mode');
const forgot = $('forgot');
const remembered = $('remembered');
const recall = $('recall');
const frequentPractice = new URLSearchParams(location.search).get('practice') === 'frequent';
let queue = [], card, batchTotal = 0, checked = 0, due = 0, mode = 'cloze';
let currentListening = false;

function displaySentence(element, focus, blank = false) {
  if (!focus.word) {
    element.textContent = focus.sentence;
    return;
  }
  const parts = focus.parts || [{ start: focus.before.length, end: focus.before.length + focus.word.length }];
  const nodes = [];
  let end = 0;
  for (const part of parts) {
    const target = document.createElement(blank ? 'span' : 'mark');
    target.className = blank ? 'gap' : 'target';
    target.textContent = blank ? '_____' : focus.sentence.slice(part.start, part.end);
    nodes.push(focus.sentence.slice(end, part.start), target);
    end = part.end;
  }
  element.replaceChildren(...nodes, focus.sentence.slice(end));
}

function examplesFor(record) {
  return cardExamples.forReview(record)
    .map(item => ({ item, focus: reviewTarget.focus(item.context, record.term, item.targetStart, item.targetOffsets) }))
    .filter(entry => entry.focus);
}

function hasAudio(entry) {
  return /^[\w-]{11}$/.test(entry?.item.videoId || '') && Boolean(entry?.focus);
}

function eligibleExamples(requested) {
  if (requested === 'cloze') return card.examples.filter(entry => entry.focus.cloze);
  if (requested === 'listen') return card.examples.filter(hasAudio);
  return requested === 'meaning' ? card.examples : [];
}

function promptFor(requested) {
  const selected = card.selected;
  const focus = selected?.focus;
  const item = selected?.item;
  const cloze = requested === 'cloze' && Boolean(focus?.cloze);
  currentListening = requested === 'listen' && hasAudio(selected);
  const wordOnly = !currentListening && (requested === 'word' || !focus);
  const choices = eligibleExamples(currentListening ? 'listen' : cloze ? 'cloze' : wordOnly ? 'word' : 'meaning');
  $('example-switch').hidden = choices.length < 2;
  $('example-position').textContent = choices.length > 1 ? `原句 ${choices.indexOf(selected) + 1} / ${choices.length}` : '';
  $('question').textContent = currentListening ? '先听这一句，再想想听到了什么。' : cloze ? '原句里缺的是哪个词？'
    : wordOnly ? '这个词是什么意思？' : '这个词在原句里是什么意思？';
  if (wordOnly || !focus) $('cue').textContent = card.record.term;
  else displaySentence($('cue'), focus, cloze);
  $('cue').hidden = currentListening;
  const hint = !currentListening && !wordOnly && !cloze && !focus?.word ? `目标词 ${card.record.term}。这张旧卡里有多处相同的词，重新点词可定位并做填空。` : '';
  $('target-hint').textContent = hint;
  $('target-hint').hidden = !hint;
  clozeMode.setAttribute('aria-pressed', String(Boolean(cloze)));
  meaningMode.setAttribute('aria-pressed', String(!wordOnly && !cloze && !currentListening));
  wordMode.setAttribute('aria-pressed', String(wordOnly));
  listeningMode.setAttribute('aria-pressed', String(currentListening));
  $('listen-practice').hidden = !currentListening;
  $('listen-note').textContent = '听完回到这里，再显示字幕和释义。';
  $('listen').disabled = false;
  $('listening-rating').hidden = !currentListening || frequentPractice;
  $('listening-hard').checked = Boolean(card.record.listeningHard);
  recall.value = '';
  recall.placeholder = currentListening ? '写下听到的词或理解的意思' : cloze ? '写下原句里缺的词' : '用自己的话写下词义';
  recall.lang = cloze ? 'en' : 'zh-CN';
  $('recall-field').hidden = false;
  answer.hidden = true;
  revealButton.hidden = false;
  $('term').textContent = focus?.word || card.record.term;
  if (focus) displaySentence($('context'), focus);
  else $('context').textContent = '';
  $('sentence').textContent = focus?.sentence === item?.context ? item?.sentence || '' : '';
  const source = cardExamples.source(item && { ...item, clipStart: item.clipStart ?? Math.max(0, item.time - 3) });
  $('source').hidden = !hasAudio(selected);
  if (!$('source').hidden) $('source').href = source.url;
  const webUrl = dictionary.pageUrl(item?.url || (!item && card.record.webExample?.url));
  $('web-source').hidden = !webUrl;
  if (webUrl) $('web-source').href = webUrl;
}

function showCard() {
  const priority = mode === 'listen' ? queue.findIndex(item => item.examples.some(hasAudio) && item.record.listeningHard) : -1;
  const nextAudio = mode === 'listen' && priority < 0 ? queue.findIndex(item => item.examples.some(hasAudio)) : priority;
  card = checked < batchTotal ? queue.splice(Math.max(0, nextAudio), 1)[0] : undefined;
  quiz.hidden = !card;
  $('done').hidden = Boolean(card);
  const remaining = frequentPractice ? `${due} 张待练` : `${due} 张到期`;
  progress.textContent = batchTotal ? `本轮已练 ${checked}/${batchTotal} · 还有 ${remaining}` : remaining;
  $('progress-bar').max = batchTotal || 1;
  $('progress-bar').value = checked;
  if (!card) {
    $('done-title').textContent = checked ? `本轮完成 · ${checked} 张` : frequentPractice ? '没有反复查的生词义项' : '目前没有到期词卡';
    $('done-text').textContent = frequentPractice ? (due ? '还有待练义项，可以再练一组。' : '可返回生词本继续学习。')
      : due ? '还有到期词卡，可以再练一组。' : '下次打开生词本时，复习入口会显示到期数量。';
    $('next').hidden = !due;
    return;
  }
  const { record } = card;
  clozeMode.disabled = !eligibleExamples('cloze').length;
  clozeMode.title = clozeMode.disabled ? '这张词卡缺少可唯一定位的填空位置。' : '';
  meaningMode.disabled = !card.examples.length;
  listeningMode.disabled = !eligibleExamples('listen').length;
  listeningMode.title = listeningMode.disabled ? '这张词卡没有保存的可定位原声。' : '';
  const senses = record.senses || [];
  dictionary.render($('senses'), senses, record.senseMatch, record.term);
  $('senses').hidden = !senses.length;
  const linked = dictionary.comparison(record);
  $('comparison-details').hidden = !linked;
  $('comparison-details').open = false;
  if (linked) {
    $('comparison-summary').textContent = `对照释义 · ${dictionary.sourceName(linked)}`;
    dictionary.render($('comparison-definition'), [linked], 'comparison', record.term);
  }
  const provider = dictionary.providerOf(senses[0]);
  const dictionaryInfo = dictionary.providerInfo(provider);
  $('dictionary').href = dictionary.sourceUrl(senses[0]?.source, senses[0]?.headword || record.term, provider);
  $('dictionary').textContent = `${dictionary.entryLabel(senses[0])} ↗`;
  $('dictionary-site').href = dictionaryInfo.site;
  $('dictionary-site').textContent = dictionary.youdaoEdition(senses[0]) ? '有道词典' : dictionaryInfo.siteLabel;
  $('meaning').textContent = senses.length ? '' : record.meaning || '这张词卡暂无中文释义。';
  $('my-meaning').textContent = record.myMeaning ? `我的释义 · ${record.myMeaning}` : '';
  $('my-meaning').hidden = !record.myMeaning;
  example.value = record.example || '';
  $('example-details').open = false;
  translateButton.disabled = false;
  translation.hidden = true;
  forgot.disabled = remembered.disabled = false;
  card.selected = eligibleExamples(mode)[0] || card.examples[0];
  promptFor(mode);
  $('question').focus();
}

async function start() {
  notice.textContent = '';
  try {
    const now = Date.now();
    const storage = await chrome.storage.local.get(null);
    const cards = Object.entries(storage).filter(([key, record]) => key.startsWith('unknown:') && record && record.status !== '已会');
    const records = frequentPractice ? dictionary.frequent(cards, storage) : cards.filter(([, record]) => (record.reviewAt || 0) <= now)
      .sort(([, a], [, b]) => (a.reviewAt || 0) - (b.reviewAt || 0) || a.lastSeen.localeCompare(b.lastSeen));
    queue = records.map(([key, record]) => ({ key, record, examples: examplesFor(record) }));
    due = queue.length;
    batchTotal = Math.min(queue.length, batchSize);
    checked = 0;
    showCard();
  } catch {
    progress.textContent = '生词本暂时无法读取，请刷新页面。';
  }
}

async function rate(correct) {
  if (!card || answer.hidden) return;
  if (frequentPractice) {
    checked++;
    due--;
    showCard();
    return;
  }
  forgot.disabled = remembered.disabled = true;
  try {
    const result = await chrome.runtime.sendMessage({ type: 'review', key: card.key, revision: card.record.revision,
      reviewAt: card.record.reviewAt || 0, remembered: correct, example: example.value,
      listeningHard: currentListening ? $('listening-hard').checked : undefined });
    if (!result?.ok) throw new Error(result?.error || '复习结果未能保存，请重试。');
    notice.textContent = `已记录 ${card.record.term} · ${result.data.days} 天后再练`;
    checked++;
    due--;
    showCard();
  } catch (error) {
    notice.textContent = error.message;
    forgot.disabled = remembered.disabled = false;
  }
}

async function backTranslate() {
  const input = example.value.trim();
  if (!input) { example.focus(); return; }
  const active = card;
  translateButton.disabled = true;
  translation.hidden = false;
  translation.textContent = '正在用 Chrome 的本机模型回译…';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45000);
  let engine;
  try {
    engine = await Translator.create({ sourceLanguage: 'en', targetLanguage: 'zh', signal: controller.signal });
    clearTimeout(timer);
    const result = await engine.translate(input, { signal: AbortSignal.timeout(15000) });
    if (!/\p{Script=Han}/u.test(result)) throw new Error();
    if (card === active) translation.textContent = `「${input}」 → ${result}`;
  } catch {
    if (card === active) translation.textContent = '本机回译暂不可用。仍可保存你的英文句子。';
  } finally {
    clearTimeout(timer);
    engine?.destroy();
    if (card === active) translateButton.disabled = false;
  }
}

function setMode(next) {
  const choices = eligibleExamples(next);
  if (choices.length && !choices.includes(card.selected)) card.selected = choices[0];
  promptFor(mode = next);
}

clozeMode.addEventListener('click', () => setMode('cloze'));
meaningMode.addEventListener('click', () => setMode('meaning'));
wordMode.addEventListener('click', () => setMode('word'));
listeningMode.addEventListener('click', () => setMode('listen'));
$('next-example').addEventListener('click', () => {
  const selectedMode = currentListening ? 'listen' : clozeMode.getAttribute('aria-pressed') === 'true' ? 'cloze' : 'meaning';
  const choices = eligibleExamples(selectedMode);
  if (choices.length < 2) return;
  card.selected = choices[(choices.indexOf(card.selected) + 1) % choices.length];
  promptFor(selectedMode);
});
$('listen').addEventListener('click', async () => {
  const current = card;
  const selected = current?.selected;
  if (!hasAudio(selected)) return;
  $('listen').disabled = true;
  try {
    const result = await chrome.runtime.sendMessage({ type: 'open-listening', key: current.key, revision: current.record.revision, exampleId: selected.item.id });
    if (!result?.ok) throw new Error(result?.error || '暂时无法打开原声。');
    if (card === current && current.selected === selected) $('listen-note').textContent = '已打开原视频。若有广告，结束后再定位原声。听完点「回到复习」。';
  } catch (error) {
    if (card === current && current.selected === selected) $('listen-note').textContent = error.message;
  } finally {
    if (card === current && current.selected === selected) $('listen').disabled = false;
  }
});
revealButton.addEventListener('click', () => {
  $('your-recall').textContent = recall.value.trim() ? `你写的是「${recall.value.trim()}」` : '';
  $('your-recall').hidden = !$('your-recall').textContent;
  $('recall-field').hidden = true;
  answer.hidden = false;
  revealButton.hidden = true;
  $('term').focus();
});
recall.addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.isComposing) revealButton.click();
});
translateButton.addEventListener('click', backTranslate);
forgot.addEventListener('click', () => rate(false));
remembered.addEventListener('click', () => rate(true));
$('next').addEventListener('click', () => {
  if (!frequentPractice) { start(); return; }
  checked = 0;
  batchTotal = Math.min(queue.length, batchSize);
  showCard();
});
if (frequentPractice) {
  document.querySelector('h1').textContent = '反复查 · 专项练习';
  $('example-details').hidden = true;
  forgot.textContent = '没想起';
  document.querySelector('.rating').before(Object.assign(document.createElement('p'), {
    className: 'support', textContent: '专项练习保留原来的到期安排。'
  }));
}
start();
