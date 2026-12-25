const lookupCard = (() => {
  const styles = `
      .pronunciation { display: flex; align-items: center; flex-wrap: wrap; gap: 5px 8px; margin: 5px 0;
        color: var(--muted); font-size: calc(12px * var(--font-scale, 1)); overflow-wrap: anywhere; }
      .pronunciation-ipa { font-family: "Segoe UI", sans-serif; }
      .pronunciation button { padding: 4px 7px; }
      .pronunciation [role="status"]:empty { display: none; }
      .relation-back { display: block; max-width: 100%; padding: 2px 4px; margin-top: 4px; border: 0;
        color: var(--accent); font-size: calc(12px * var(--font-scale, 1)); overflow-wrap: anywhere; text-align: left; }
      .relations { display: grid; gap: 4px; margin: 7px 0 0; padding: 6px 0;
        border-top: 1px solid var(--line); border-bottom: 1px solid var(--line); }
      .relation-row { display: grid; grid-template-columns: 3.8em minmax(0, 1fr); gap: 5px; align-items: start; }
      .relation-label { padding-top: 3px; color: var(--muted); font-size: calc(11px * var(--font-scale, 1)); font-weight: 700; }
      .relation-terms { display: flex; flex-wrap: wrap; gap: 4px; }
      .relation-chip, .relation-more { min-width: 0; padding: 2px 7px; border-radius: 6px; border-color: var(--line);
        font-size: calc(12px * var(--font-scale, 1)); overflow-wrap: anywhere; text-align: left; }
      .relation-chip { background: var(--accent-soft); color: var(--accent-hover); }
      button.relation-chip:hover { background: var(--wash); border-color: var(--accent-border); }
      .relation-current { background: transparent; border: 1px dashed var(--line); }
      .relation-chip small { margin-inline-start: 5px; color: var(--muted); font-size: calc(10px * var(--font-scale, 1)); }
      .relation-more { color: var(--muted); }
      .classification { margin: 12px 0 11px; }
      .class-actions { display: flex; gap: 7px; flex-wrap: wrap; }
      .add-word { color: var(--on-accent); background: var(--accent); border-color: var(--accent); font-weight: 650; }
      .add-word:hover { background: var(--accent-hover); }
      .class-actions [aria-pressed="true"] { opacity: 1; border-color: var(--accent); }
      .known-word[aria-pressed="true"] { color: var(--accent); background: var(--accent-soft); }
      .class-status { color: var(--muted); font-size: calc(12px * var(--font-scale, 1)); margin: 5px 0; }
      .dictionary { margin: 10px 0; }
      .dictionary-label { color: var(--muted); font-weight: 650; font-size: calc(12px * var(--font-scale, 1)); }
      .dictionary-list { padding: 0; margin: 6px 0; list-style: none; }
      .dictionary-list li { padding: 6px 10px; overflow-wrap: anywhere; }
      .dictionary-list li:first-child { background: var(--accent-soft); border-inline-start: 2px solid var(--accent-border); border-radius: 7px; }
      .dictionary-list li + li { border-bottom: 1px solid var(--line); }
      .dictionary-hint, .dictionary-source, .sense-label, .lookup-count { margin: 3px 0; font-size: calc(12px * var(--font-scale, 1)); color: var(--muted); }
      .dictionary-list li:first-child .sense-label { color: var(--accent); font-weight: 700; }
      .dictionary-list a { font-size: calc(11px * var(--font-scale, 1)); }
      .sense-zh { color: var(--muted); }
      .dictionary label { display: block; margin: 6px 0; font-size: calc(12px * var(--font-scale, 1)); }
      .dictionary select { width: 100%; margin-top: 2px; border: 1px solid var(--border); background: var(--surface); border-radius: 5px; }
      .dictionary-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 6px 0; }
      .dictionary-actions button { padding: 4px 7px; font-size: calc(12px * var(--font-scale, 1)); }
      .comparison-targets { border-top: 1px solid var(--line); padding-top: 5px; }
  `;
  const markup = `
        <button class="relation-back" type="button" hidden></button>
        <div class="relations" role="group" aria-label="相关词、词形和近义词" hidden></div>
        <div class="classification" hidden>
          <div class="class-actions" role="group" aria-label="选择是否加入生词本">
            <button class="add-word" type="button" aria-pressed="false">生词 · 加入生词本</button>
            <button class="known-word" type="button" aria-pressed="false">熟词 · 跳过</button>
          </div>
          <p class="class-status" role="status"></p>
        </div>
        <section class="dictionary" aria-label="英英释义" hidden>
          <span class="dictionary-label">词义 · 英文 / 中文</span>
          <p class="lookup-count" hidden></p>
          <p class="dictionary-hint dictionary-status" role="status"></p>
          <p class="dictionary-coverage dictionary-hint" role="status" hidden></p>
          <ol class="dictionary-list" hidden></ol>
          <label class="dictionary-choose" hidden><span class="dictionary-choice-label">更换本句义</span><select class="dictionary-selection"></select></label>
          <button class="dictionary-online" type="button" title="将这几条英文词典定义发送给 MyMemory" hidden>在线补中文</button>
          <div class="dictionary-actions" hidden>
            <button class="dictionary-retry" type="button" hidden>重试词典</button>
            <button class="dictionary-switch" type="button" hidden></button>
            <button class="comparison-open" type="button" hidden>补到已有词卡</button>
            <button class="dictionary-authorize" type="button" hidden>授权访问有道 ↗</button>
          </div>
          <div class="comparison-targets" hidden>
            <label>对应的已有词卡<select class="comparison-target"></select></label>
            <div class="dictionary-actions"><button class="comparison-save" type="button">保存对照释义</button>
            <button class="comparison-cancel" type="button">取消</button></div>
          </div>
          <p class="comparison-status dictionary-hint" role="status" hidden></p>
          <p class="dictionary-source" hidden><a class="dictionary-link" target="_blank" rel="noopener noreferrer"></a>
          <span class="dictionary-fallback"> · <a class="dictionary-word" target="_blank" rel="noopener noreferrer"></a></span>
          <span class="relation-source" hidden> · <a href="https://en-word.net/" target="_blank" rel="noopener noreferrer">Open English Wordnet ↗</a></span></p>
        </section>
  `;

  function createTranslator(reportDownload) {
    let translator;
    return function initializeTranslator() {
      if (!translator) {
        if (!globalThis.Translator) return Promise.reject(new Error('浏览器内置翻译目前不可用。'));
        translator = (async () => {
          const options = { sourceLanguage: 'en', targetLanguage: 'zh' };
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), 45000);
          try {
            return await Translator.create({ ...options, signal: controller.signal, monitor(monitor) {
              monitor.addEventListener('downloadprogress', event => reportDownload?.(Math.round(event.loaded * 100)));
            } });
          } finally {
            clearTimeout(timeout);
          }
        })().catch(error => {
          translator = undefined;
          throw error;
        });
      }
      return translator;
    };
  }

  function attach(root, { getActive, message, navigate, initializeTranslator, modelChoice, pronunciation,
    savedNotice = () => '已加入生词本。', afterSave }) {
    const part = name => root.querySelector(name);
    const panel = {
      pronunciation: pronunciation || part('.pronunciation'),
      relations: part('.relations'), relationBack: part('.relation-back'), relationSource: part('.relation-source'),
      dictionary: part('.dictionary'), dictionaryList: part('.dictionary-list'), lookupCount: part('.lookup-count'),
      dictionaryWord: part('.dictionary-word'), dictionaryHint: part('.dictionary-status'),
      dictionaryCoverage: part('.dictionary-coverage'),
      dictionaryFallback: part('.dictionary-fallback'), dictionarySource: part('.dictionary-source'), dictionaryLink: part('.dictionary-link'),
      dictionaryChoose: part('.dictionary-choose'), dictionarySelection: part('.dictionary-selection'),
      dictionaryChoiceLabel: part('.dictionary-choice-label'),
      dictionaryOnline: part('.dictionary-online'), classification: part('.classification'),
      addWord: part('.add-word'), knownWord: part('.known-word'), classStatus: part('.class-status'),
      dictionaryActions: part('.dictionary-actions'), dictionaryRetry: part('.dictionary-retry'),
      dictionarySwitch: part('.dictionary-switch'), dictionaryAuthorize: part('.dictionary-authorize'),
      comparisonOpen: part('.comparison-open'), comparisonTargets: part('.comparison-targets'), comparisonTarget: part('.comparison-target'),
      comparisonSave: part('.comparison-save'), comparisonCancel: part('.comparison-cancel'), comparisonStatus: part('.comparison-status'),
    };

    function showText(element, text) {
      element.textContent = text;
      element.hidden = !text;
    }

    function displaySenses(task) {
      if (getActive() !== task) return;
      dictionary.render(panel.dictionaryList, task.senses, task.match, task.term);
      dictionary.renderPronunciation(panel.pronunciation, task.senses[0], task.term);
      panel.dictionaryList.hidden = !task.senses.length;
      panel.dictionaryFallback.hidden = Boolean(task.senses.length);
    }

    function followRelation(task, item, synonym) {
      const trail = [...task.trail, { term: task.term, caption: task.caption, match: task.match, queryId: task.queryId, startedAt: task.startedAt,
        lookup: task.lookup, provider: task.requestedProvider, temporary: task.temporary, anchor: task.anchor,
        choice: dictionary.senseId(task.senses?.[0]) }].slice(-10);
      const target = reviewTarget.resolve(task.caption.context, item.word);
      const caption = target ? { ...task.caption, targetStart: target.start, targetOffsets: undefined }
        : { standalone: true, context: '' };
      if (caption.webExample) caption.webExample = { ...caption.webExample, targetStart: target.start };
      if (caption.desktopExample) caption.desktopExample = { ...caption.desktopExample, targetStart: target.start };
      navigate(item.word, caption, { trail, part: item.part, synonymOf: synonym ? task.senses[0].headword : '', focus: true });
    }

    function displayRelations(task) {
      if (getActive() !== task) return;
      const groups = dictionary.related(task.term, task.relations, task.senses?.[0]);
      panel.relations.replaceChildren();
      panel.relationSource.hidden = !groups.wordnet;
      for (const [key, label, limit] of [['related', '相关词', 3], ['inflections', '词形', 2], ['synonyms', '近义词', 3]]) {
        const items = groups[key];
        if (!items.length) continue;
        const row = document.createElement('div');
        row.className = 'relation-row';
        const title = document.createElement('span');
        title.className = 'relation-label';
        title.textContent = label;
        if (key === 'synonyms') title.title = '仅显示当前第一义项的近义词';
        const list = document.createElement('div');
        list.className = 'relation-terms';
        for (const [index, item] of items.entries()) {
          const current = dictionary.normalize(item.word) === dictionary.normalize(task.term);
          const button = document.createElement(current ? 'span' : 'button');
          button.className = 'relation-chip';
          if (current) button.classList.add('relation-current');
          else button.type = 'button';
          const word = document.createElement('span');
          word.lang = 'en';
          word.textContent = item.word;
          button.append(word);
          if (item.labels.length) {
            const details = document.createElement('small');
            details.textContent = item.labels.join(' / ');
            button.append(details);
            if (!current) button.setAttribute('aria-label', `${item.word}，${details.textContent}`);
          }
          button.title = item.title;
          button.hidden = index >= limit;
          if (!current) button.addEventListener('click', () => followRelation(task, item, key === 'synonyms'));
          list.append(button);
        }
        if (items.length > limit) {
          const more = document.createElement('button');
          more.type = 'button';
          more.className = 'relation-more';
          const extra = Array.from(list.children).slice(limit);
          more.setAttribute('aria-expanded', 'false');
          more.textContent = `+${extra.length}`;
          more.setAttribute('aria-label', `展开${label}，还有 ${extra.length} 个`);
          more.addEventListener('click', () => {
            const expanded = more.getAttribute('aria-expanded') === 'true';
            more.setAttribute('aria-expanded', String(!expanded));
            more.textContent = expanded ? `+${extra.length}` : '收起';
            more.setAttribute('aria-label', expanded ? `展开${label}，还有 ${extra.length} 个` : `收起${label}`);
            for (const button of extra) button.hidden = expanded;
          });
          list.insertBefore(more, extra[0]);
        }
        row.append(title, list);
        panel.relations.append(row);
      }
      panel.relations.hidden = !panel.relations.childElementCount;
    }

    function saveSenses(task) {
      if (!task.record || !task.senses?.length) return;
      const savedSource = !task.exampleId && task.record.context;
      return message('store-senses', { key: task.key, revision: task.record.revision, exampleId: task.exampleId, senses: task.senses,
        match: savedSource ? task.record.senseMatch : task.match, context: savedSource || task.caption.context }).catch(() => {});
    }

    async function translateSenseBatch(task, online) {
      if (!task?.senses?.length || task.senses.every(item => item.zh)) return;
      const batch = task.senses;
      const pending = batch.filter(item => !item.zh);
      if (getActive() === task) panel.dictionaryOnline.hidden = true;
      let translated = [];
      try {
        if (online) translated = await message('definition-zh', { definitions: pending.slice(0, 3).map(item => item.text) });
        else {
          const engine = await task.translation;
          translated = await Promise.all(pending.map(item => engine.translate(item.text).catch(() => '')));
        }
      } catch {}
      if (task.senses !== batch) return;
      for (const [index, item] of pending.entries()) {
        const zh = translated[index];
        if (typeof zh === 'string' && /\p{Script=Han}/u.test(zh)) {
          item.zh = zh;
          task.paired.set(item.text, zh);
        }
      }
      displaySenses(task);
      rememberLookup(task);
      if (getActive() === task) {
        panel.dictionaryOnline.hidden = batch.every(item => item.zh);
        if (online || task.dictionaryState === 'found') showText(panel.dictionaryHint, online && !panel.dictionaryOnline.hidden ? '有义项暂未取得中文释义。' : '');
      }
      await saveSenses(task);
    }

    function showLookupCount(task, reassign) {
      const sense = task.senses?.[0];
      if (getActive() !== task || !sense) return;
      const current = Symbol();
      task.countRequest = current;
      panel.lookupCount.hidden = true;
      message('lookup-stat', { term: task.term, sense, queryId: task.queryId, reassign }).then(count => {
        if (getActive() === task && task.countRequest === current && Number.isInteger(count)) {
          showText(panel.lookupCount, `本义项查询 ${count} 次`);
        }
      }).catch(() => {});
    }

    function rememberLookup(task) {
      if (getActive() !== task) return;
      message('lookup-history', { queryId: task.queryId, startedAt: task.startedAt, capture: { ...task.caption, term: task.term },
        senses: task.senses || [], match: task.match, state: task.dictionaryState }).catch(() => {});
    }

    function chooseSenses(task, choice, match, reassign = false) {
      if (!task?.entries?.length) return;
      const previous = dictionary.senseId(task.senses?.[0]);
      task.match = match;
      const ranked = task.rankedEntries;
      const first = ranked.find(item => item.id === choice) || ranked[0];
      const ordered = dictionary.isPhrase(task.term)
        ? [first, ...ranked.filter(item => item.id !== first.id)]
        : dictionary.select(task.entries, choice);
      task.senses = ordered.map(item => ({ ...item, zh: task.paired.get(item.text) || item.zh || '' }));
      if (previous !== dictionary.senseId(task.senses[0]) && getActive() === task) clearComparison(task);
      if (task.known !== undefined && previous !== dictionary.senseId(task.senses[0])) {
        task.known = undefined;
        task.record = null;
        task.classNote = '已切换义项，可单独加入生词本。';
        classificationState(task);
      }
      displaySenses(task);
      displayRelations(task);
      showLookupCount(task, reassign);
      rememberLookup(task);
      if (getActive() === task) {
        panel.dictionarySelection.value = String(task.senses[0].id);
        showText(panel.dictionaryHint, '');
      }
      saveSenses(task);
      translateSenseBatch(task, false);
    }

    function within(promise, milliseconds) {
      let timer;
      const timeout = new Promise(resolve => { timer = setTimeout(resolve, milliseconds); });
      return Promise.race([Promise.resolve(promise).catch(() => undefined), timeout]).finally(() => clearTimeout(timer));
    }

    async function refineContext(task, ranked) {
      const focus = task.focus;
      if (!focus?.word || task.entries.length < 2 || task.refinementLocked || (!task.contextTranslation && !modelChoice)) return;
      const [chinese, model] = await Promise.all([
        within(task.contextTranslation, 1050), within(modelChoice?.(ranked.entries, task), 2500)
      ]);
      if (getActive() !== task || task.refinementLocked || task.focus !== focus) return;
      const withChinese = typeof chinese === 'string' && /\p{Script=Han}/u.test(chinese) ?
        dictionary.rank(task.entries, task.term, focus.sentence, focus.before.length, focus.parts, { ...task.evidence, chinese }) : null;
      const best = withChinese?.match === 'context' ? withChinese : ranked;
      const first = best.entries[0];
      const sentenceScores = best.sentenceScores;
      const supportedBySentence = model && sentenceScores && Math.max(...sentenceScores.values()) - sentenceScores.get(model.best) < 4;
      const useModel = supportedBySentence && (!best.chineseLead || model.best === first.id);
      const choice = useModel ? model.best : first.id;
      const match = useModel ? 'context' : best.match;
      if (choice !== task.senses[0]?.id) {
        task.rankedEntries = best.entries;
        chooseSenses(task, choice, match, true);
      } else if (match !== task.match) {
        task.match = match;
        displaySenses(task);
        rememberLookup(task);
      }
    }

    async function showDictionary(task, lookup, saved, navigation) {
      const { term } = task;
      const [result, existing] = await Promise.all([lookup, saved]);
      if (getActive() !== task && !task.record && !task.busy) return;
      if (getActive() !== task && !result.entries?.length) return;
      const provider = dictionary.provider(result.provider);
      const info = dictionary.providerInfo(provider);
      const coverage = dictionary.coverageNote(result, term);
      const record = dictionary.providerOf(existing?.senses?.[0]) === provider &&
        reviewTarget.same(existing, { ...task.caption, term }) ? existing : null;
      if (getActive() === task && result.provider) {
        panel.dictionaryLink.href = info.site;
        panel.dictionaryLink.textContent = `${result.supplemented ? '有道词典' : info.siteLabel} ↗`;
        panel.dictionaryWord.href = dictionary.wordUrl(term, provider);
        panel.dictionaryWord.textContent = `${info.entryLabel} ↗`;
        panel.dictionarySource.hidden = false;
      }
      task.relations = result.relations;
      task.dictionaryState = result.state;
      task.provider = result.provider || task.provider;
      if (getActive() === task) {
        showDictionaryActions(task);
        if (result.state === 'found') showText(panel.dictionaryCoverage, coverage);
      }
      task.paired = new Map((record?.senses || []).filter(item => dictionary.providerOf(item) === provider).map(item => [item.text, item.zh]));
      if (result.state !== 'found') {
        const missingPhrase = result.state === 'missing' && dictionary.isPhrase(term);
        task.senses = missingPhrase ? [] : (record?.senses || []).filter(item => dictionary.providerOf(item) === provider);
        task.match = record?.senseMatch;
        displaySenses(task);
        displayRelations(task);
        showLookupCount(task, false);
        if (!navigation.reassign) rememberLookup(task);
        if (getActive() === task) showText(panel.dictionaryHint, coverage || (({ missing: provider === 'youdao' ? `有道柯林斯未查到这个${missingPhrase ? '短语' : '词条'}。`
          : missingPhrase ? '词典未查到这个短语。' : '词典暂无这个词条。',
          permission: '请在生词本的「设置与备份」里授权访问有道词典。',
          quota: '词典请求暂时过多，请稍后重试。' })[result.state] || (provider === 'youdao' ? '暂时无法连接有道柯林斯。' : '暂时无法连接词典。')));
        if (task.senses.length) translateSenseBatch(task, false);
        return;
      }
      task.entries = result.entries;
      const ranked = dictionary.rank(task.entries, term, task.focus?.sentence || '', task.focus?.before?.length, task.focus?.parts,
        { ...task.evidence, chinese: task.contextChinese });
      task.rankedEntries = ranked.entries;
      const manual = record?.senseMatch === 'manual' && task.entries.find(item => item.text === record.senses?.[0]?.text);
      const restored = navigation.choice && task.entries.find(item => dictionary.senseId(item) === navigation.choice);
      if (getActive() === task && task.entries.length > 1) {
        for (const item of ranked.entries) {
          const option = document.createElement('option');
          option.value = String(item.id);
          option.textContent = `${item.part ? `${item.part} · ` : ''}${item.text}`;
          panel.dictionarySelection.append(option);
        }
        panel.dictionaryChoose.hidden = false;
        panel.dictionaryChoiceLabel.textContent = task.caption.context ? '更换本句义' : '切换义项';
      }
      const linked = !task.caption.context && ranked.entries.find(item => !item.rare
        && item.synonymTerms?.some(word => dictionary.normalize(word) === dictionary.normalize(navigation.synonymOf || '')));
      const samePart = !task.caption.context && navigation.part && ranked.entries.find(item => !item.rare && item.part === navigation.part);
      const match = task.focus && !task.focus.word ? 'uncertain' : ranked.match;
      chooseSenses(task, restored?.id ?? manual?.id ?? linked?.id ?? samePart?.id ?? ranked.entries[0]?.id,
        restored ? navigation.match : manual ? 'manual' : match, navigation.reassign);
      if (getActive() === task && !manual && !restored) refineContext(task, ranked).catch(() => {});
    }

    function openDictionary() {
      panel.dictionary.hidden = false;
      panel.dictionarySource.hidden = true;
      panel.dictionaryFallback.hidden = false;
      panel.dictionaryList.replaceChildren();
      panel.dictionarySelection.replaceChildren();
      panel.dictionaryList.hidden = panel.dictionaryChoose.hidden = panel.dictionaryOnline.hidden = true;
      panel.lookupCount.hidden = true;
      panel.dictionaryActions.hidden = true;
      clearComparison();
      showText(panel.dictionaryCoverage, '');
      showText(panel.dictionaryHint, '正在查询词典…');
    }

    function showDictionaryActions(task) {
      panel.dictionaryActions.hidden = false;
      panel.dictionaryRetry.hidden = task.dictionaryState === 'found';
      panel.dictionarySwitch.hidden = !task.provider;
      if (task.provider) {
        const other = dictionary.otherProvider(task.provider);
        panel.dictionarySwitch.textContent = `用${other === 'youdao' ? '有道' : ' Free Dictionary API '}查这条`;
      }
      panel.dictionaryAuthorize.hidden = task.dictionaryState !== 'permission';
      panel.comparisonOpen.hidden = !task.temporary || task.dictionaryState !== 'found';
    }

    function queryAgain(switchProvider) {
      const task = getActive();
      if (!task || task.busy || task.loadingSense || task.comparisonSaving) return;
      navigate(task.term, task.caption, { focus: true, queryId: task.queryId, startedAt: task.startedAt, reassign: true, trail: task.trail,
        provider: switchProvider ? dictionary.otherProvider(task.provider) : task.requestedProvider,
        temporary: task.temporary || switchProvider, anchor: task.anchor });
    }

    function clearComparison(task) {
      if (task) task.comparisonRequest = null;
      panel.comparisonTargets.hidden = true;
      panel.comparisonTarget.replaceChildren();
      panel.comparisonTarget.disabled = panel.comparisonCancel.disabled = false;
      panel.comparisonSave.disabled = true;
      showText(panel.comparisonStatus, '');
    }

    function updateComparisonButton(task) {
      const option = panel.comparisonTarget.value ? task?.comparisonRequest?.targets[Number(panel.comparisonTarget.value)] : undefined;
      panel.comparisonSave.textContent = option?.expected ? '替换这张卡的对照释义' : '保存对照释义';
      panel.comparisonSave.disabled = !option || task?.comparisonSaving;
    }

    async function showComparisonTargets() {
      const task = getActive();
      const sense = task?.senses?.[0];
      if (!sense || task.busy || task.comparisonSaving) return;
      task.refinementLocked = true;
      clearComparison(task);
      const request = { sense, targets: [] };
      task.comparisonRequest = request;
      showText(panel.comparisonStatus, '正在读取已有词卡…');
      try {
        request.targets = await message('comparison-targets', { term: task.term, provider: dictionary.providerOf(sense) });
        if (getActive() !== task || task.comparisonRequest !== request) return;
        if (!request.targets.length) {
          showText(panel.comparisonStatus, '还没有用另一部词典保存的同词词卡。');
          return;
        }
        panel.comparisonTarget.replaceChildren(new Option('选择对应的义项词卡', ''), ...request.targets.map((target, i) =>
          new Option([target.label, target.context].filter(Boolean).join(' · '), String(i))));
        panel.comparisonTargets.hidden = false;
        updateComparisonButton(task);
        showText(panel.comparisonStatus, '请选择与当前释义相同的义项。');
      } catch {
        if (getActive() === task && task.comparisonRequest === request) showText(panel.comparisonStatus, '暂时无法读取词卡，请重试。');
      }
    }

    async function saveComparisonTarget() {
      const task = getActive();
      const draft = task?.comparisonRequest;
      const value = panel.comparisonTarget.value;
      const target = value && draft?.targets[Number(value)];
      if (!target || task.comparisonSaving || task.busy) return;
      task.comparisonSaving = true;
      panel.comparisonTarget.disabled = panel.comparisonCancel.disabled = true;
      classificationState(task);
      updateComparisonButton(task);
      try {
        await message('store-comparison', { ...target, term: task.term, sense: draft.sense });
        if (getActive() === task) {
          clearComparison(task);
          showText(panel.comparisonStatus, `已补到词卡「${target.label}」。`);
        }
      } catch (error) {
        if (getActive() === task) showText(panel.comparisonStatus, error.message);
      } finally {
        task.comparisonSaving = false;
        if (getActive() === task) {
          panel.comparisonTarget.disabled = panel.comparisonCancel.disabled = false;
          classificationState(task);
          updateComparisonButton(task);
        }
      }
    }

    function classificationState(task) {
      if (getActive() !== task) return;
      panel.addWord.setAttribute('aria-pressed', String(task.known === false));
      panel.knownWord.setAttribute('aria-pressed', String(task.known === true));
      const busy = Boolean(task.busy || task.comparisonSaving);
      panel.addWord.disabled = busy || task.known === false;
      panel.knownWord.disabled = busy || task.known === true;
      panel.dictionarySelection.disabled = panel.dictionaryRetry.disabled = panel.dictionarySwitch.disabled = panel.comparisonOpen.disabled = busy;
      showText(panel.classStatus, task.busy ? (task.loadingSense ? '正在确认义项…' : '正在更新…') : task.classNote || '');
    }

    async function classify(task, known) {
      if (!task || task.busy || task.comparisonSaving || task.known === known) return;
      task.refinementLocked = true;
      task.busy = true;
      classificationState(task);
      try {
        await task.dictionaryReady;
        const capture = { ...task.caption, term: task.term };
        if (known) {
          const existing = await message('known-word', { capture, senses: task.senses });
          task.record = null;
          task.classNote = existing ? '已标为熟词，退出待复习。' : '已跳过。';
        } else {
          const saved = await message('save', { capture: { ...capture, senses: task.senses, match: task.match } });
          if (saved.existingComparison) {
            task.known = false;
            task.classNote = '这个义项已经作为对照释义保存在原词卡。';
            return;
          }
          task.key = saved.key;
          task.record = saved.record;
          task.exampleId = saved.exampleId;
          task.fixedExampleKept = saved.fixedExampleKept;
          await Promise.all([saveSenses(task), afterSave?.(task, saved)]);
          task.classNote = saved.examplesFull ? '词卡已保存。4 条例句已固定，可在生词本取消固定后再保存新句。'
            : saved.fixedExampleKept ? '词卡已保存，保留这句已固定的原文和来源。' : savedNotice(task);
        }
        task.known = known;
      } catch {
        task.classNote = '更新失败，请重试。';
      } finally {
        task.busy = false;
        classificationState(task);
      }
    }

    function reset() {
      dictionary.renderPronunciation(panel.pronunciation);
      for (const element of [panel.dictionary, panel.classification, panel.relations, panel.relationBack, panel.relationSource]) {
        element.hidden = true;
      }
    }

    function start(task, navigation) {
      reset();
      task.queryId = navigation.queryId || crypto.randomUUID();
      task.startedAt = navigation.startedAt ?? Date.now();
      task.requestedProvider = task.provider = navigation.provider;
      task.temporary = navigation.temporary;
      const trail = task.trail;
      if (trail.length) {
        panel.relationBack.textContent = `← 返回 ${trail.at(-1).term}`;
        panel.relationBack.hidden = false;
      }
      panel.classification.hidden = false;
      classificationState(task);
      openDictionary();
      task.lookup = navigation.lookup || message('dictionary', { term: task.term, provider: task.provider })
        .catch(() => ({ state: 'unavailable', provider: task.provider }));
      const saved = message('find-word', { capture: { ...task.caption, term: task.term } }).catch(() => null);
      task.translation = initializeTranslator();
      task.translation.catch(() => {});
      task.dictionaryReady = showDictionary(task, task.lookup, saved, navigation).catch(() => {}).finally(() => { task.loadingSense = false; });
    }

    panel.addWord.addEventListener('click', () => classify(getActive(), false));
    panel.knownWord.addEventListener('click', () => classify(getActive(), true));
    panel.dictionarySelection.addEventListener('change', () => {
      const task = getActive();
      if (task) task.refinementLocked = true;
      chooseSenses(task, Number(panel.dictionarySelection.value), task?.caption.context ? 'manual' : 'common', true);
    });
    panel.dictionarySelection.addEventListener('focus', () => {
      const task = getActive();
      if (task) task.refinementLocked = true;
    });
    panel.dictionaryOnline.addEventListener('click', () => translateSenseBatch(getActive(), true));
    panel.dictionaryRetry.addEventListener('click', () => queryAgain(false));
    panel.dictionarySwitch.addEventListener('click', () => queryAgain(true));
    panel.dictionaryAuthorize.addEventListener('click', () => {
      const task = getActive();
      message('open-dictionary-authorization').catch(() => {
        if (getActive() === task) showText(panel.dictionaryHint, '请打开生词本，在「设置与备份」里授权访问有道词典。');
      });
    });
    panel.comparisonOpen.addEventListener('click', showComparisonTargets);
    panel.comparisonTarget.addEventListener('change', () => updateComparisonButton(getActive()));
    panel.comparisonSave.addEventListener('click', saveComparisonTarget);
    panel.comparisonCancel.addEventListener('click', () => clearComparison(getActive()));
    panel.relationBack.addEventListener('click', () => {
      const trail = getActive()?.trail || [];
      const route = trail.at(-1);
      if (route) navigate(route.term, route.caption, { ...route, trail: trail.slice(0, -1), focus: true });
    });
    return { start, reset, displaySenses };
  }

  return { styles, markup, attach, createTranslator };
})();
