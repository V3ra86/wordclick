(() => {
  const $ = id => document.getElementById(id);
  const origins = ['http://*/*', 'https://*/*'];
  const quick = $('quick-lookup');
  const quickStatus = $('quick-status');
  quick.closest('section').hidden = true;
  const filePicker = $('backup-file');
  const previewBox = $('backup-preview');
  const importButton = $('backup-import');
  const policy = $('backup-policy');
  const status = $('backup-status');
  let input = '', preview, previewVersion = 0;

  const provider = $('dictionary-provider');
  const authorize = $('authorize-youdao');
  const providerStatus = $('dictionary-provider-status');
  const youdaoPermission = { origins: [`${dictionary.youdaoOrigin}/*`] };
  const authorizeOnly = new URLSearchParams(location.search).get('authorize') === 'youdao';
  if (authorizeOnly) document.querySelector('.tool-settings').open = true;

  function showProviderStatus(text) {
    providerStatus.textContent = text;
    providerStatus.hidden = !text;
  }

  async function refreshProvider() {
    const values = await chrome.storage.local.get('dictionaryProvider');
    provider.value = dictionary.provider(values.dictionaryProvider);
    authorize.hidden = (!authorizeOnly && provider.value !== 'youdao') || await chrome.permissions.contains(youdaoPermission);
  }

  async function chooseProvider(value, changeDefault = true) {
    provider.disabled = authorize.disabled = true;
    try {
      if (value === 'youdao' && !await chrome.permissions.request(youdaoPermission)) {
        showProviderStatus('有道词典访问权限未开启。');
        return;
      }
      if (changeDefault) {
        await chrome.storage.local.set({ dictionaryProvider: value });
        showProviderStatus(`新查询使用 ${dictionary.providerInfo(value).name}。`);
      } else showProviderStatus('已允许访问有道。可回到查词卡点「重试词典」。');
    } catch {
      showProviderStatus('暂时无法更新词典设置，请再试一次。');
    } finally {
      await refreshProvider().catch(() => {});
      provider.disabled = authorize.disabled = false;
    }
  }

  refreshProvider().then(() => {
    provider.disabled = false;
    if (authorizeOnly && authorize.hidden) showProviderStatus('有道访问已开启。可回到查词卡点「重试词典」。');
  }).catch(() => showProviderStatus('暂时无法读取词典设置。'));
  provider.addEventListener('change', () => chooseProvider(dictionary.provider(provider.value)));
  authorize.addEventListener('click', () => chooseProvider('youdao', false));
  chrome.permissions.onRemoved?.addListener(() => refreshProvider().catch(() => {}));

  async function request(type, fields = {}) {
    const response = await chrome.runtime.sendMessage({ type, ...fields });
    if (!response?.ok) throw new Error(response?.error || '暂时无法读取生词本。');
    return response.data;
  }

  async function refreshQuick() {
    const values = await chrome.storage.local.get('quickLookup');
    quick.checked = values.quickLookup === true && await chrome.permissions.contains({ origins });
  }

  refreshQuick().then(() => { quick.disabled = false; }).catch(() => { quickStatus.textContent = '暂时无法读取设置。'; });
  quick.addEventListener('change', async () => {
    const enabled = quick.checked;
    quick.disabled = true;
    quickStatus.textContent = '';
    try {
      if (enabled && !await chrome.permissions.request({ origins })) {
        quick.checked = false;
        quickStatus.textContent = '网页访问权限未开启。仍可用右键查词。';
        return;
      }
      quick.checked = await request('quick-lookup-config', { enabled });
      quickStatus.textContent = quick.checked ? '已开启。刷新已打开的网页后可用。' : '已关闭。';
    } catch (error) {
      await refreshQuick().catch(() => { quick.checked = false; });
      if (enabled && !quick.checked) await chrome.permissions.remove({ origins }).catch(() => {});
      quickStatus.textContent = error.message;
    } finally {
      quick.disabled = false;
    }
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.quickLookup) refreshQuick().catch(() => {});
    if (area === 'local' && changes.dictionaryProvider && !provider.disabled) refreshProvider().catch(() => {});
  });

  $('backup-export').addEventListener('click', async event => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      const backup = await request('backup-export');
      const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `字幕点词备份-${backup.createdAt.slice(0, 10)}.json`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      status.textContent = `已生成 ${backup.cards.length} 张词卡的备份。`;
    } catch (error) {
      status.textContent = error.message;
    } finally { button.disabled = false; }
  });

  function comparisonNotes(result) {
    return (result.linkedDuplicates ? ` · ${result.linkedDuplicates} 条已有对照释义，保留原卡` : '') +
      (result.skippedComparisons ? ` · 跳过 ${result.skippedComparisons} 条重复对照释义` : '');
  }

  async function showPreview(version = ++previewVersion) {
    preview = undefined;
    importButton.disabled = true;
    if (!input) { previewBox.hidden = true; return; }
    status.textContent = '正在预览备份…';
    try {
      const result = await request('backup-preview', { input, replace: policy.value === 'replace' });
      if (version !== previewVersion) return;
      preview = result;
      previewBox.hidden = false;
      status.textContent = `将新增 ${result.added} 张 · 重复义项 ${result.duplicates} 张 · 将替换 ${result.replaced} 张 · 查询统计更新 ${result.lookupWords} 个词` +
        (result.invalid || result.repeated ? ` · 跳过文件内无效或重复项 ${result.invalid + result.repeated} 条` : '') + comparisonNotes(result);
      $('backup-conflicts').replaceChildren(...result.conflicts.map(item => {
        const row = document.createElement('li');
        row.textContent = `${item.term}${item.sense ? ` · ${item.sense}` : ''}`;
        return row;
      }));
      importButton.disabled = !result.added && !result.replaced && !result.lookupWords;
    } catch (error) {
      if (version === previewVersion) { previewBox.hidden = true; status.textContent = error.message; }
    }
  }

  filePicker.addEventListener('change', async () => {
    const version = ++previewVersion;
    const file = filePicker.files[0];
    input = '';
    preview = undefined;
    previewBox.hidden = true;
    status.textContent = '';
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) { status.textContent = '备份文件最大支持 10 MB。'; return; }
    try {
      const contents = await file.text();
      if (version !== previewVersion) return;
      input = contents;
      policy.value = 'keep';
      await showPreview(version);
    } catch { if (version === previewVersion) status.textContent = '无法读取这个文件。'; }
  });
  policy.addEventListener('change', () => showPreview());
  importButton.addEventListener('click', async () => {
    if (!preview || !input) return;
    importButton.disabled = filePicker.disabled = policy.disabled = true;
    try {
      const result = await request('backup-import', { input, token: preview.token, replace: policy.value === 'replace' });
      input = '';
      preview = undefined;
      filePicker.value = '';
      previewBox.hidden = true;
      status.textContent = `导入完成。新增 ${result.added} 张，替换 ${result.replaced} 张，更新 ${result.lookupWords} 个词的查询统计。` + comparisonNotes(result);
    } catch (error) {
      await showPreview();
      if (status.textContent !== error.message) status.textContent = `${error.message} ${status.textContent}`;
    } finally { filePicker.disabled = policy.disabled = false; }
  });
})();
