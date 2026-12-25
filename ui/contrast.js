(() => {
  const $ = id => document.getElementById(id);
  const groups = [];
  let index = 0, answers = [];

  function examples(record) {
    return cardExamples.forReview(record).flatMap(item => {
      const focus = reviewTarget.focus(item.context, record.term, item.targetStart, item.targetOffsets);
      return focus?.word ? [focus] : [];
    });
  }

  function pairs(records) {
    const words = new Map();
    for (const record of records) {
      const sense = record.senses?.[0];
      const id = dictionary.senseId(sense);
      if (!id) continue;
      const choices = examples(record);
      if (!choices.length) continue;
      const term = dictionary.normalize(record.term);
      if (!words.has(term)) words.set(term, new Map());
      words.get(term).set(id, { term: record.term, sense, choices });
    }
    for (const senses of words.values()) {
      const candidates = [...senses.values()];
      for (let first = 0; first < candidates.length; first++) {
        for (const b of candidates.slice(first + 1)) {
          const a = candidates[first];
          const sentence = candidate => dictionary.normalize(candidate.sentence).replace(/[.!?…]+$/, '');
          const aSentences = new Set(a.choices.map(sentence));
          const bSentences = new Set(b.choices.map(sentence));
          const left = a.choices.find(choice => !bSentences.has(sentence(choice)));
          const right = b.choices.find(choice => !aSentences.has(sentence(choice)));
          if (left && right) groups.push({ term: a.term, senses: [a.sense, b.sense], prompts: [left, right] });
        }
      }
    }
  }

  function sentenceWithTarget(element, focus) {
    const parts = focus.parts || [{ start: focus.before.length, end: focus.before.length + focus.word.length }];
    let end = 0;
    for (const part of parts) {
      const mark = document.createElement('mark');
      mark.className = 'target';
      mark.textContent = focus.sentence.slice(part.start, part.end);
      element.append(focus.sentence.slice(end, part.start), mark);
      end = part.end;
    }
    element.append(focus.sentence.slice(end));
  }

  function render() {
    const group = groups[index];
    $('quiz').hidden = !group;
    $('empty').hidden = Boolean(group);
    $('progress').textContent = groups.length ? `第 ${Math.min(index + 1, groups.length)} / ${groups.length} 组 · 日常复习照常` : '';
    if (!group) {
      $('empty').textContent = groups.length ? '这轮辨析已完成。' : '给同一个词保存两个不同义项，并为它们各保留一个不同的原句，即可在这里练习。';
      return;
    }
    $('term').textContent = group.term;
    $('result').textContent = '';
    $('check').hidden = false;
    $('next').hidden = true;
    const labels = group.senses.map(item => item.zh || item.text);
    if (labels[0] === labels[1]) {
      for (const [i, item] of group.senses.entries()) labels[i] = [item.zh, item.text].filter(Boolean).join(' · ');
    }
    const choices = Math.random() < 0.5 ? [0, 1] : [1, 0];
    const order = Math.random() < 0.5 ? [0, 1] : [1, 0];
    answers = [];
    $('questions').replaceChildren(...order.map((correct, row) => {
      const block = document.createElement('div');
      block.className = 'contrast-row';
      const sentence = document.createElement('p');
      sentence.className = 'cue';
      sentence.lang = 'en';
      sentenceWithTarget(sentence, group.prompts[correct]);
      const input = document.createElement('select');
      input.required = true;
      input.setAttribute('aria-label', `第 ${row + 1} 句的词义`);
      input.append(new Option('选择本句词义', ''), ...choices.map(choice => new Option(labels[choice], String(choice))));
      const feedback = document.createElement('p');
      feedback.className = 'contrast-feedback';
      feedback.hidden = true;
      answers.push({ input, feedback, correct, label: labels[correct], sense: group.senses[correct] });
      block.append(sentence, input, feedback);
      return block;
    }));
  }

  $('quiz').addEventListener('submit', event => {
    event.preventDefault();
    if ($('check').hidden || answers.some(({ input }) => input.value === '')) return;
    let score = 0;
    for (const { input, feedback, correct, label, sense } of answers) {
      const matched = input.value === String(correct);
      if (matched) score++;
      input.disabled = true;
      feedback.dataset.correct = String(matched);
      feedback.textContent = `${matched ? '正确' : '本句义'} · ${label}${label.includes(sense.text) ? '' : ` · ${sense.text}`}`;
      feedback.hidden = false;
    }
    $('result').textContent = `答对 ${score} / ${answers.length} 句。`;
    $('check').hidden = true;
    $('next').textContent = index + 1 < groups.length ? '下一组' : '完成练习';
    $('next').hidden = false;
    $('next').focus();
  });

  $('next').addEventListener('click', () => { index++; render(); if (!$('quiz').hidden) $('term').focus(); });
  chrome.storage.local.get(null).then(storage => {
    pairs(Object.entries(storage).filter(([key, record]) => key.startsWith('unknown:') && record?.term).map(([, record]) => record));
    render();
  }).catch(() => { $('progress').textContent = '暂时无法读取生词本。'; });
})();
