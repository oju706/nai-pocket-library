(function () {
  'use strict';

  const P = window.PocketApp = window.PocketApp || {};
  const PAGE = 40;
  const MAX_PACK = 40 * 1024 * 1024;
  const SHARD_PATH = /^(?:v[0-9]+(?:\.[0-9]+){1,2}\/)?shards\/(?:meta|chars_[0-9]+|outfits_[0-9]+)\.json\.gz$/;
  const ROLE_KEY = 'fanworkAtlas.rolePrompt.v1';
  const CATEGORIES = [['', '全部大类'], ['game', '游戏'], ['acg', '动漫'], ['other', '其他']];
  const REGIONS = [['', '全部地区'], ['jp', '日本'], ['cn', '中国'], ['west', '欧美'], ['kr', '韩国'], ['other', '其他']];
  const store = P.fanworkAtlasStore;
  let revision = -1;
  let session = null;
  let installing = false;
  let checkingCloud = false;

  function call(action, payload = {}, onProgress) {
    if (!store || typeof store.call !== 'function') {
      return Promise.reject(new Error('图鉴数据 Worker 尚未就绪'));
    }
    return store.call(action, payload, onProgress);
  }

  function make(tag, className, value) {
    return node(tag, className || '', value == null ? '' : String(value));
  }

  function buttonNode(label, callback, className = 'soft compact') {
    return button(label, className, callback);
  }

  function optionRows(list) {
    return list.map(([value, label]) => {
      const item = make('option', '', label);
      item.value = String(value);
      return item;
    });
  }

  function field(label, children) {
    const wrap = make('label', 'field');
    wrap.append(make('span', 'muted', label));
    const content = Array.isArray(children) ? children : [children];
    content.forEach((child) => child && wrap.append(child));
    return wrap;
  }

  function selectField(label, list, current, onChange) {
    const select = make('select');
    select.append(...optionRows(list));
    select.value = current == null ? '' : String(current);
    select.addEventListener('change', () => onChange(select.value));
    return field(label, select);
  }

  function checkboxField(label, checked, onChange) {
    const input = make('input');
    input.type = 'checkbox';
    input.checked = !!checked;
    input.addEventListener('change', () => onChange(input.checked));
    const wrap = make('label', 'reference-tag-choice');
    wrap.append(input, make('span', '', label));
    return wrap;
  }

  function asCount(value, fallback = 0) {
    const number = Number(value);
    return Number.isInteger(number) && number >= 0 ? number : fallback;
  }

  function tagText(value) {
    if (value == null) return '';
    if (typeof value === 'string' || typeof value === 'number') return String(value);
    if (Array.isArray(value)) return value.map(tagText).filter(Boolean).join(', ');
    if (typeof value === 'object') {
      for (const key of ['tags', 'tag', 'otag', 'ctag', 'name']) {
        if (value[key] != null) return tagText(value[key]);
      }
    }
    return '';
  }

  function uniquePrompt(parts) {
    const seen = new Set();
    const tags = [];
    parts.flatMap((part) => String(part || '').split(/[,，]/)).forEach((raw) => {
      const tag = raw.trim();
      const key = tag.toLocaleLowerCase();
      if (tag && !seen.has(key)) {
        seen.add(key);
        tags.push(tag);
      }
    });
    return tags.join(', ');
  }

  function rolePrompt() {
    const value = readJsonStorageOr(ROLE_KEY, '');
    return typeof value === 'string' ? value : '';
  }

  function saveRolePrompt(value) {
    writeJsonStorage(ROLE_KEY, String(value || '').trim());
  }

  function alive(token) {
    return token === revision && token === screenRevision;
  }

  function begin(title, back, wide = true) {
    openScreen(title, back, wide);
    revision = screenRevision;
  }

  function copyPrompt(value) {
    if (value) copy(value);
    else toast('还没有可复制的提示词');
  }

  async function timedGet(url, timeout, consume) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const response = await fetch(url, { signal: controller.signal, cache: 'no-store' });
      if (!response.ok) throw new Error('请求失败：HTTP ' + response.status);
      return await consume(response);
    } catch (error) {
      if (controller.signal.aborted) throw new Error('请求超时（' + Math.round(timeout / 1000) + ' 秒）');
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  function normalizeShard(raw, id) {
    if (!raw || typeof raw.file !== 'string' || !SHARD_PATH.test(raw.file)
        || !raw.file.endsWith('/' + id + '.json.gz')
        || !Number.isSafeInteger(raw.bytes) || raw.bytes < 1 || raw.bytes > MAX_PACK
        || typeof raw.sha256 !== 'string' || !/^[0-9a-f]{64}$/i.test(raw.sha256)) {
      throw new Error('图鉴清单包含无效分片');
    }
    return { file: raw.file, bytes: raw.bytes, sha256: raw.sha256.toLowerCase() };
  }

  function normalizeShardList(list, prefix, expectedCount) {
    if (!Array.isArray(list)) throw new Error('图鉴清单缺少分片目录');
    const idPattern = new RegExp('^' + prefix + '_[0-9]+$');
    const ids = new Set();
    const shards = list.map((raw) => {
      if (!raw || typeof raw.id !== 'string' || !idPattern.test(raw.id) || ids.has(raw.id)
          || !Number.isSafeInteger(raw.start) || raw.start < 0
          || !Number.isSafeInteger(raw.count) || raw.count < 1) {
        throw new Error('图鉴清单的分片范围无效');
      }
      ids.add(raw.id);
      return { ...normalizeShard(raw, raw.id), id: raw.id, start: raw.start, count: raw.count };
    }).sort((a, b) => a.start - b.start);
    let next = 0;
    for (const shard of shards) {
      if (shard.start !== next || shard.count > expectedCount - next) {
        throw new Error('图鉴分片重叠或缺失');
      }
      next += shard.count;
    }
    if (next !== expectedCount) throw new Error('图鉴分片条目总数与清单不符');
    return shards;
  }

  function normalizeManifest(raw) {
    if (!raw || typeof raw !== 'object' || raw.version == null || !String(raw.version).trim()) {
      throw new Error('图鉴清单缺少版本号');
    }
    const count = Number(raw.count);
    if (raw.count == null || raw.count === '' || !Number.isSafeInteger(count) || count < 0 || count > 2000000) {
      throw new Error('图鉴清单角色数无效');
    }
    const version = String(raw.version);
    if (raw.format === 'sharded-v1') {
      const outfitsCount = raw.outfitsCount;
      if (!Number.isSafeInteger(outfitsCount) || outfitsCount < 0 || outfitsCount > 2000000) {
        throw new Error('图鉴清单服装数无效');
      }
      return {
        format: raw.format,
        version,
        updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
        count,
        outfitsCount,
        meta: normalizeShard(raw.meta, 'meta'),
        charShards: normalizeShardList(raw.charShards, 'chars', count),
        outfitShards: normalizeShardList(raw.outfitShards, 'outfits', outfitsCount),
      };
    }
    if (typeof raw.packFile !== 'string' || !raw.packFile.trim()) throw new Error('图鉴清单缺少压缩包文件名');
    if (!Number.isSafeInteger(raw.packSizeBytes) || raw.packSizeBytes <= 0) {
      throw new Error('图鉴清单压缩包大小无效');
    }
    const packSizeBytes = Number(raw.packSizeBytes);
    if (packSizeBytes > MAX_PACK) throw new Error('图鉴压缩包超过 40 MiB 限制');
    return {
      version,
      packFile: raw.packFile,
      count,
      packSizeBytes,
      outfitsCount: asCount(raw.outfitsCount, 0),
    };
  }

  function compareVersions(left, right) {
    const pattern = /^(\d{4}\.\d{2}\.\d{2})-v(\d+)\.(\d+)(?:\.(\d+))?$/i;
    const a = pattern.exec(left);
    const b = pattern.exec(right);
    if (!a || !b) return 0;
    for (const index of [2, 3, 4]) {
      const delta = Number(a[index] || 0) - Number(b[index] || 0);
      if (delta) return delta;
    }
    return a[1].localeCompare(b[1]);
  }

  function optionList(values, first = ['', '全部']) {
    return [first].concat((values || []).map((value) => [String(value), String(value)]));
  }

  function updateBusy(target) {
    if (!target || target !== session || target.view !== 'list' || !alive(revision)) return;
    target.dom.sync.disabled = installing || checkingCloud;
    target.dom.importButton.disabled = installing;
  }

  function note(sessionValue, message) {
    if (sessionValue !== session || sessionValue.view !== 'list' || !alive(revision) || !sessionValue.dom) return;
    sessionValue.dom.note.textContent = message;
  }

  function updateMeta(sessionValue, meta) {
    if (!sessionValue.dom) return;
    sessionValue.dom.meta.textContent = meta
      ? '本机版本 ' + meta.version + ' · 角色 ' + meta.count + ' · 独立服装 ' + meta.outfitsCount
      : '图鉴尚未安装';
  }

  async function installPack(source, manifest) {
    const stream = source.body || (source instanceof Blob ? source.stream() : null);
    const data = stream ? { stream, manifest } : { buffer: await source.arrayBuffer(), manifest };
    await installAtlas(data);
  }

  async function installShardedAtlas(manifest) {
    const sources = [manifest.meta, ...manifest.charShards, ...manifest.outfitShards];
    const { port1, port2 } = new MessageChannel();
    // Keep the request in the page so Android WebView routes it to the native downloader.
    port1.onmessage = async ({ data: index }) => {
      const shard = sources[index];
      if (!shard) {
        port1.postMessage({ error: '图鉴分片编号无效' });
        return;
      }
      const query = new URLSearchParams({
        file: shard.file, bytes: String(shard.bytes), sha256: shard.sha256,
      });
      try {
        await timedGet('/api/fanwork-atlas/pack?' + query, 270000, async (response) => {
          if (response.body) {
            port1.postMessage({ stream: response.body }, [response.body]);
          } else {
            const buffer = await response.arrayBuffer();
            port1.postMessage({ buffer }, [buffer]);
          }
        });
      } catch (error) {
        port1.postMessage({ error: error.message || '无法下载图鉴分片' });
      }
    };
    try {
      await installAtlas({ manifest, shardPort: port2 });
    } finally {
      port1.close();
    }
  }

  async function installAtlas(data) {
    note(session, '正在安装图鉴…');
    let lastPaint = 0;
    const result = await call('install', data, (progress) => {
      const now = Date.now();
      if (progress && progress.fileIndex) {
        note(session, '正在下载图鉴分片 ' + progress.fileIndex + ' / ' + progress.fileCount + '…');
        lastPaint = now;
        return;
      }
      if (now - lastPaint < 100) return;
      lastPaint = now;
      const total = asCount(progress && progress.total);
      const processed = asCount(progress && progress.processed);
      note(session, '正在安装 ' + processed + (total ? ' / ' + total : ''));
    });
    const current = session;
    current.status = result;
    current.char.items = [];
    current.outfit.items = [];
    if (current.view === 'list' && alive(revision)) {
      updateMeta(current, result);
      refreshTab(current);
      note(current, '图鉴已就绪，可离线使用。');
    }
  }

  function reportFailure(label, error, automatic) {
    const message = error.message || '未知错误';
    note(session, automatic && session.status
      ? '暂时无法同步仓库，正在使用本机图鉴。'
      : label + '失败：' + message);
    if (!automatic && alive(revision)) toast(message);
  }

  async function runInstall(label, operation, automatic = false) {
    if (installing) return;
    installing = true;
    updateBusy(session);
    try {
      await operation();
    } catch (error) {
      reportFailure(label, error, automatic);
    } finally {
      installing = false;
      updateBusy(session);
    }
  }

  async function syncAtlas(automatic = false) {
    if (checkingCloud || installing) return;
    if (automatic && ((!window.Pocket && !desktopApp) || navigator.onLine === false)) return;
    checkingCloud = true;
    updateBusy(session);
    try {
      if (!automatic || !session.status) note(session, '正在检查图鉴版本…');
      const raw = await timedGet('/api/fanwork-atlas/manifest', 20000, (response) => response.json());
      const manifest = normalizeManifest(raw);
      const local = await call('status');
      if (installing || (automatic && !alive(revision))) return;
      if (local && compareVersions(local.version, manifest.version) > 0) {
        if (!automatic) note(session, '本机图鉴版本较新，云端目前是 ' + manifest.version + '。');
        return;
      }
      if (local && local.version === manifest.version && local.count === manifest.count
          && local.outfitsCount === manifest.outfitsCount) {
        if (!automatic) note(session, '已是最新版本。');
        return;
      }
      await runInstall('同步', async () => {
        if (manifest.format === 'sharded-v1') {
          await installShardedAtlas(manifest);
          return;
        }
        note(session, '正在下载图鉴压缩包…');
        await timedGet(
          '/api/fanwork-atlas/pack?file=' + encodeURIComponent(manifest.packFile),
          270000,
          (response) => installPack(response, manifest),
        );
      }, automatic);
    } catch (error) {
      if (!installing) reportFailure('同步', error, automatic);
    } finally {
      checkingCloud = false;
      updateBusy(session);
    }
  }

  function chooseLocalPack() {
    return new Promise((resolve) => {
      const input = make('input');
      input.type = 'file';
      input.accept = '.gz';
      input.hidden = true;
      const finish = () => {
        const file = input.files?.[0];
        input.remove();
        resolve(file);
      };
      input.addEventListener('cancel', finish, { once: true });
      input.addEventListener('change', finish, { once: true });
      document.body.append(input);
      input.click();
    });
  }

  function importPack() {
    if (installing) return;
    return runInstall('导入', async () => {
      if (!window.Pocket) {
        const file = await chooseLocalPack();
        if (!file) return;
        if (file.size > MAX_PACK) throw new Error('图鉴压缩包超过 40 MiB 限制');
        await installPack(file, null);
        return;
      }
      const result = await native('importFanworkAtlas');
      if (result == null) return;
      const url = result && typeof result.url === 'string' ? result.url : '';
      const uuid = /^\/api\/fanwork-atlas\/import\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      if (!uuid.test(url)) throw new Error('安卓返回的图鉴导入地址无效');
      note(session, '正在读取本地图鉴…');
      await timedGet(url, 120000, (response) => installPack(response, null));
    });
  }

  function filtersPayload(state) {
    return {
      query: state.query.trim(),
      work: state.workTag,
      category: state.category,
      region: state.region,
      year: state.year,
      gender: state.gender,
      hair: state.hair,
      eyes: state.eyes,
      taxonomy: Object.assign({}, state.taxonomy),
    };
  }

  function pager(owner, move) {
    const count = Math.ceil(owner.total / PAGE);
    const row = make('div');
    if (count > 1) row.append(pageSteps(owner.page, count, move), pageJump(owner.page, count, move));
    return row;
  }

  function searchCharacters(target, page = 0) {
    if (target !== session || !target.status || target.view !== 'list' || !alive(revision)) return;
    const token = revision;
    const request = ++target.char.searchSeq;
    target.char.loading = true;
    target.char.error = '';
    if (target.tab === 'character') renderCharacterResults(target);
    return call('search', { filters: filtersPayload(target.char), page }).then((data) => {
      if (target !== session || !alive(token) || request !== target.char.searchSeq) return;
      target.char.page = asCount(data && data.page);
      target.char.total = asCount(data && data.total);
      target.char.items = Array.isArray(data && data.items) ? data.items.slice(0, PAGE) : [];
      target.char.loading = false;
      renderCharacterResults(target);
    }).catch((error) => {
      if (target !== session || !alive(token) || request !== target.char.searchSeq) return;
      target.char.loading = false;
      target.char.error = '角色搜索失败：' + (error.message || '未知错误');
      renderCharacterResults(target);
    });
  }

  function debounce(target, key, callback) {
    clearTimeout(target.timers[key]);
    target.timers[key] = setTimeout(callback, 150);
  }

  function ensureWorkCandidates(target, owner) {
    if (!target.status || target.view !== 'list' || !alive(revision)) return;
    const request = ++owner.workSeq;
    call('works', { query: owner.workQuery.trim(), limit: 60 }).then((items) => {
      if (target !== session || !alive(revision) || request !== owner.workSeq) return;
      owner.workSuggestions = Array.isArray(items) ? items.slice(0, 6) : [];
      renderWorkCandidates(owner);
    }).catch(() => {
      if (target === session && alive(revision) && request === owner.workSeq) {
        owner.workSuggestions = [];
        renderWorkCandidates(owner);
      }
    });
  }

  function renderWorkCandidates(owner) {
    if (!owner.workList || !owner.workList.isConnected) return;
    const buttons = owner.workSuggestions.map((work) => buttonNode(
      (work.name || work.tag) + ' · ' + (CATEGORIES.find(([value]) => value === work.category)?.[1] || '其他'),
      () => {
        owner.workQuery = work.name || work.tag || '';
        owner.workInput.value = owner.workQuery;
        owner.workTag = work.tag || '';
        owner.workName = work.name || work.tag || '';
        owner.workSuggestions = [];
        owner.taxonomy = {};
        if (owner === session.char) {
          clearTaxonomy(owner);
          loadTaxonomy(session, owner);
        }
        owner.clearWork.hidden = false;
        renderWorkCandidates(owner);
        debounce(session, owner === session.char ? 'char' : 'outfit', () => {
          owner === session.char ? searchCharacters(session, 0) : searchOutfits(session, 0);
        });
      },
    ));
    owner.workList.replaceChildren(...buttons);
  }

  function workPicker(target, owner) {
    const wrap = make('div', 'field');
    wrap.append(make('span', 'muted', '作品搜索'));
    const input = make('input');
    input.setAttribute('aria-label', '作品搜索');
    input.placeholder = owner.workName || '输入作品名或 tag';
    input.value = owner.workQuery;
    owner.workInput = input;
    const list = make('div', 'list compact');
    owner.workList = list;
    input.addEventListener('input', () => {
      owner.workQuery = input.value;
      if (owner.workTag && owner.workQuery.trim() !== owner.workName) {
        owner.workTag = '';
        owner.workName = '';
        owner.taxonomy = {};
        owner.clearWork.hidden = true;
        if (owner === target.char) {
          clearTaxonomy(owner);
          renderTaxonomy(target, owner);
        }
      }
      debounce(target, owner === target.char ? 'char' : 'outfit', () => {
        owner === target.char ? searchCharacters(target, 0) : searchOutfits(target, 0);
      });
      debounce(target, owner === target.char ? 'charWork' : 'outfitWork', () => ensureWorkCandidates(target, owner));
    });
    input.addEventListener('focus', () => ensureWorkCandidates(target, owner));
    wrap.append(input, list);
    const clear = buttonNode('清除作品', () => {
      owner.workTag = '';
      owner.workName = '';
      owner.workQuery = '';
      input.value = '';
      owner.taxonomy = {};
      owner.workSuggestions = [];
      owner.workSeq++;
      clear.hidden = true;
      list.replaceChildren();
      if (owner === target.char) {
        clearTaxonomy(owner);
        renderTaxonomy(target, owner);
        searchCharacters(target, 0);
      } else {
        searchOutfits(target, 0);
      }
    });
    owner.clearWork = clear;
    clear.hidden = !owner.workTag;
    wrap.append(clear);
    return wrap;
  }

  function clearTaxonomy(owner) {
    owner.taxonomyFacets = [];
    if (owner.taxSlot) owner.taxSlot.replaceChildren();
  }

  function loadTaxonomy(target, owner) {
    const work = owner.workTag;
    const request = ++owner.taxSeq;
    if (!work) {
      clearTaxonomy(owner);
      return;
    }
    owner.taxonomyFacets = [];
    renderTaxonomy(target, owner, '正在读取作品分面…');
    call('taxonomy', { work }).then((data) => {
      if (target !== session || !alive(revision) || request !== owner.taxSeq || owner.workTag !== work) return;
      owner.taxonomyFacets = Array.isArray(data && data.facets) ? data.facets : [];
      renderTaxonomy(target, owner);
    }).catch(() => {
      if (target === session && alive(revision) && request === owner.taxSeq && owner.workTag === work) {
        renderTaxonomy(target, owner, '分面读取失败');
      }
    });
  }

  function renderTaxonomy(target, owner, message) {
    if (!owner.taxSlot || !owner.taxSlot.isConnected) return;
    if (message) {
      owner.taxSlot.replaceChildren(make('p', 'muted', message));
      return;
    }
    const nodes = owner.taxonomyFacets.map((facet) => selectField(
      facet.name || facet.id,
      optionList(facet.groups),
      owner.taxonomy[facet.id] || '',
      (value) => {
        if (value) owner.taxonomy[facet.id] = value;
        else delete owner.taxonomy[facet.id];
        debounce(target, 'char', () => searchCharacters(target, 0));
      },
    ));
    owner.taxSlot.replaceChildren(...nodes);
  }

  function renderCharacterFilters(target) {
    const owner = target.char;
    const options = (target.status && target.status.options) || {};
    const form = make('div', 'form');
    const facets = make('div', 'fanwork-atlas-facets');
    const query = make('input');
    query.placeholder = '角色名或 tag';
    query.value = owner.query;
    query.addEventListener('input', () => {
      owner.query = query.value;
      debounce(target, 'char', () => searchCharacters(target, 0));
    });
    form.append(field('角色搜索', query), workPicker(target, owner));
    facets.append(selectField('大类', CATEGORIES, owner.category, (value) => {
      owner.category = value;
      debounce(target, 'char', () => searchCharacters(target, 0));
    }));
    facets.append(selectField('地区', REGIONS, owner.region, (value) => {
      owner.region = value;
      debounce(target, 'char', () => searchCharacters(target, 0));
    }));
    facets.append(selectField('年份', optionList(options.years), owner.year, (value) => {
      owner.year = value;
      debounce(target, 'char', () => searchCharacters(target, 0));
    }));
    facets.append(selectField('性别', optionList(options.genders), owner.gender, (value) => {
      owner.gender = value;
      debounce(target, 'char', () => searchCharacters(target, 0));
    }));
    facets.append(selectField('发色', optionList(options.hair), owner.hair, (value) => {
      owner.hair = value;
      debounce(target, 'char', () => searchCharacters(target, 0));
    }));
    facets.append(selectField('瞳色', optionList(options.eyes), owner.eyes, (value) => {
      owner.eyes = value;
      debounce(target, 'char', () => searchCharacters(target, 0));
    }));
    form.append(facets);
    const tools = make('div', 'tool-actions');
    tools.append(buttonNode('按当前筛选随机', async () => {
      const token = revision;
      try {
        const character = await call('random', { filters: filtersPayload(owner) });
        if (target !== session || !alive(token) || target.tab !== 'character') return;
        if (!character) return toast('没有符合条件的角色');
        const outfit = owner.randomOutfit ? await call('randomOutfit') : null;
        if (target === session && alive(token) && target.tab === 'character') openCharacter(target, character, outfit);
      } catch (error) {
        if (target === session && alive(token)) toast(error.message || '随机角色失败');
      }
    }));
    if (target.status.outfitsCount) {
      tools.append(checkboxField('同时随机换装', owner.randomOutfit, (checked) => { owner.randomOutfit = checked; }));
    }
    form.append(tools);
    owner.taxSlot = make('div', 'form compact');
    form.append(owner.taxSlot);
    renderTaxonomy(target, owner);
    return form;
  }

  function characterCard(target, item) {
    const card = make('article', 'fanwork-atlas-card');
    card.append(
      make('strong', '', item.name || item.id),
      make('div', 'muted', [item.workName, item.gender].filter(Boolean).join(' · ')),
      make('div', 'reference-tag-row muted', [item.ctag, item.wtag].filter(Boolean).join(' · ')),
      buttonNode('查看角色', () => loadCharacter(target, item.id)),
    );
    return card;
  }

  function renderCharacterResults(target) {
    if (target !== session || !alive(revision) || !target.dom) return;
    const owner = target.char;
    if (target.view !== 'list' || target.tab !== 'character') return;
    const list = make('div', 'list');
    if (owner.loading) list.append(make('p', 'muted', '正在读取角色…'));
    else if (owner.error) list.append(make('p', 'muted', owner.error));
    else if (!owner.items.length) list.append(make('p', 'muted', '没有符合条件的角色'));
    else {
      list.append(make('p', 'muted', '共 ' + owner.total + ' 位角色'));
      owner.items.forEach((item) => list.append(characterCard(target, item)));
      list.append(pager(owner, (page) => searchCharacters(target, page)));
    }
    target.dom.results.replaceChildren(list);
  }

  function searchOutfits(target, page = 0) {
    if (target !== session || !target.status || target.view !== 'list' || !alive(revision)) return;
    const token = revision;
    const owner = target.outfit;
    const request = ++owner.searchSeq;
    owner.loading = true;
    owner.error = '';
    renderOutfitResults(target);
    call('outfits', {
      query: owner.query.trim(),
      work: owner.workTag,
      category: owner.category,
      page,
    }).then((data) => {
      if (target !== session || !alive(token) || request !== owner.searchSeq) return;
      owner.page = asCount(data && data.page);
      owner.total = asCount(data && data.total);
      owner.items = Array.isArray(data && data.items) ? data.items.slice(0, PAGE) : [];
      owner.loading = false;
      renderOutfitResults(target);
    }).catch((error) => {
      if (target !== session || !alive(token) || request !== owner.searchSeq) return;
      owner.loading = false;
      owner.error = '服装搜索失败：' + (error.message || '未知错误');
      renderOutfitResults(target);
    });
  }

  function outfitCard(item, choose) {
    const card = make('article', 'fanwork-atlas-card');
    card.append(
      make('strong', '', item.name || item.otag || item.id),
      make('div', 'muted', [item.workName, item.category].filter(Boolean).join(' · ')),
      make('div', 'reference-tag-row muted', [item.otag, tagText(item.tags)].filter(Boolean).join(' · ')),
    );
    const tools = make('div', 'tool-actions');
    tools.append(choose
      ? buttonNode('选择这套', () => choose(item))
      : buttonNode('复制服装 tag', () => copyPrompt(uniquePrompt([item.otag, tagText(item.tags)]))));
    card.append(tools);
    return card;
  }

  function renderOutfitResults(target, override) {
    if (target !== session || !alive(revision) || !target.dom || target.view !== 'list' || target.tab !== 'outfit') return;
    const owner = target.outfit;
    const list = make('div', 'list');
    if (owner.loading) list.append(make('p', 'muted', '正在读取独立服装…'));
    else if (owner.error) list.append(make('p', 'muted', owner.error));
    else if (!override && !owner.items.length) list.append(make('p', 'muted', '没有符合条件的独立服装'));
    else {
      list.append(make('p', 'muted', override ? '随机独立服装' : '共 ' + owner.total + ' 套独立服装'));
      (override ? [override] : owner.items).forEach((item) => list.append(outfitCard(item)));
      if (!override) list.append(pager(owner, (page) => searchOutfits(target, page)));
    }
    target.dom.results.replaceChildren(list);
  }

  function renderOutfitFilters(target) {
    const owner = target.outfit;
    const options = (target.status && target.status.options) || {};
    const form = make('div', 'form');
    const query = make('input');
    query.placeholder = '服装名或 tag';
    query.value = owner.query;
    query.addEventListener('input', () => {
      owner.query = query.value;
      debounce(target, 'outfit', () => searchOutfits(target, 0));
    });
    form.append(field('服装搜索', query), workPicker(target, owner));
    form.append(selectField('分类', optionList(options.outfitCategories), owner.category, (value) => {
      owner.category = value;
      debounce(target, 'outfit', () => searchOutfits(target, 0));
    }));
    const tools = make('div', 'tool-actions');
    tools.append(buttonNode('随机一套', async () => {
      try {
        const item = await call('randomOutfit', {
          query: owner.query.trim(),
          work: owner.workTag,
          category: owner.category,
        });
        if (target !== session || !alive(revision)) return;
        item ? renderOutfitResults(target, item) : toast('没有符合条件的独立服装');
      } catch (error) {
        if (target === session && alive(revision)) toast(error.message || '随机服装失败');
      }
    }));
    form.append(tools);
    return form;
  }

  function renderTab(target) {
    if (!target.dom || !alive(revision) || target.view !== 'list') return;
    target.dom.charTab.setAttribute('aria-pressed', String(target.tab === 'character'));
    target.dom.outfitTab.setAttribute('aria-pressed', String(target.tab === 'outfit'));
    if (!target.status) {
      target.dom.panel.replaceChildren();
      return;
    }
    const filters = target.tab === 'character' ? renderCharacterFilters(target) : renderOutfitFilters(target);
    const results = make('div');
    target.dom.results = results;
    target.dom.panel.replaceChildren(filters, results);
    target.tab === 'character' ? renderCharacterResults(target) : renderOutfitResults(target);
  }

  function refreshTab(target, page = 0) {
    renderTab(target);
    if (target.tab === 'character') searchCharacters(target, page);
    else searchOutfits(target, page);
  }

  function renderShell(target, back) {
    begin('同人图鉴', back, true);
    target.view = 'list';
    const root = make('section', 'form fanwork-atlas');
    const heading = make('div', 'reference-tag-row');
    const meta = make('div', 'resource-note muted');
    heading.append(meta);
    const installActions = make('div', 'tool-actions');
    const sync = buttonNode('同步图鉴', () => syncAtlas(), 'primary compact');
    const importButton = buttonNode('导入本地压缩包', importPack);
    installActions.append(sync, importButton);
    const noteRow = make('p', 'muted');
    noteRow.setAttribute('role', 'status');
    const tabs = make('div', 'tool-actions');
    const charTab = buttonNode('角色', () => {
      target.tab = 'character';
      refreshTab(target, target.char.page);
    });
    const outfitTab = buttonNode('独立服装', () => {
      target.tab = 'outfit';
      refreshTab(target, target.outfit.page);
    });
    tabs.append(charTab, outfitTab);
    const panel = make('div', 'list');
    root.append(heading, installActions, noteRow, tabs, panel);
    body.replaceChildren(root);
    target.dom = { meta, sync, importButton, note: noteRow, panel, charTab, outfitTab, results: null };
    updateMeta(target, target.status);
    updateBusy(target);
  }

  function buildDetailPrompt(detail) {
    const selection = detail.selection;
    const parts = [tagText(detail.ctag)];
    if (selection.includeWork) parts.push(tagText(detail.wtag));
    if (selection.includeAppearance) parts.push(tagText(detail.appearance));
    if (selection.includeBody) parts.push(tagText(detail.body));
    if (selection.outfitMode === 'original') parts.push(tagText(detail.outfit));
    if (selection.outfitMode === 'independent' && selection.outfit) {
      parts.push(tagText(selection.outfit.otag), tagText(selection.outfit.tags));
    }
    return uniquePrompt(parts);
  }

  function showDetail(target, detail) {
    session = target;
    const back = () => showList(target);
    begin('同人图鉴 · 角色详情', back, true);
    target.view = 'detail';
    target.detail = detail;
    const selection = detail.selection;
    const root = make('section', 'form fanwork-atlas');
    root.append(make('h2', '', detail.name || detail.id));
    const raw = make('div', 'prompt compact');
    [
      ['角色 tag', detail.ctag],
      ['作品', detail.workName],
      ['作品 tag', detail.wtag],
      ['外貌', tagText(detail.appearance)],
      ['身材', tagText(detail.body)],
      ['原作服装', tagText(detail.outfit)],
    ].forEach(([label, value]) => raw.append(make('div', '', label + '：' + (value || '—'))));
    root.append(raw);
    const choices = make('div', 'fanwork-atlas-options');
    choices.append(checkboxField('包含作品', selection.includeWork, (checked) => {
      selection.includeWork = checked;
    }));
    choices.append(checkboxField('包含外貌', selection.includeAppearance, (checked) => {
      selection.includeAppearance = checked;
    }));
    choices.append(checkboxField('包含身材', selection.includeBody, (checked) => {
      selection.includeBody = checked;
    }));
    root.append(choices);
    const outfitModes = make('div', 'fanwork-atlas-options');
    [['original', '原作服装'], ['independent', '独立服装'], ['none', '不带服装']].forEach(([value, label]) => {
      const input = make('input');
      input.type = 'radio';
      input.name = 'fanwork-outfit-mode';
      input.value = value;
      input.checked = selection.outfitMode === value;
      input.addEventListener('change', () => {
        if (input.checked) {
          selection.outfitMode = value;
          updateOutfit();
        }
      });
      const option = make('label', 'reference-tag-choice');
      option.append(input, make('span', '', label));
      outfitModes.append(option);
    });
    const outfitName = make('p', 'muted');
    const outfitTools = make('div', 'tool-actions');
    const updateOutfit = () => {
      outfitName.hidden = selection.outfitMode !== 'independent';
      outfitName.textContent = selection.outfit
        ? selection.outfit.name || selection.outfit.otag || selection.outfit.id
        : '请选择一套独立服装。';
    };
    updateOutfit();
    root.append(outfitModes, outfitName);
    outfitTools.append(buttonNode('选择独立服装', () => showOutfitPicker(target, detail)), buttonNode('随机独立服装', async () => {
      const token = revision;
      try {
        const item = await call('randomOutfit');
        if (target !== session || !alive(token)) return;
        if (!item) {
          toast('没有可用的独立服装');
          return;
        }
        selection.outfitMode = 'independent';
        selection.outfit = item;
        showDetail(target, detail);
      } catch (error) {
        if (target === session && alive(token)) toast(error.message || '随机服装失败');
      }
    }));
    if (target.status && target.status.outfitsCount) root.append(outfitTools);
    const prompt = make('p', 'prompt soft');
    const refreshPrompt = () => { prompt.textContent = buildDetailPrompt(detail); };
    refreshPrompt();
    root.addEventListener('change', refreshPrompt);
    root.append(prompt);
    const actionsRow = make('div', 'tool-actions');
    actionsRow.append(
      buttonNode('仅用角色 tag', () => {
        selection.includeWork = false;
        selection.includeAppearance = false;
        selection.includeBody = false;
        selection.outfitMode = 'none';
        showDetail(target, detail);
      }),
      buttonNode('加入试画风提示词', () => {
        const value = buildDetailPrompt(detail);
        if (!value) return toast('请选择有可用 tag 的角色或服装。');
        saveRolePrompt(value);
        if (target.onApply) target.onApply();
        else openArtistChainWorkbench({ back: () => showDetail(target, detail) });
      }, 'primary compact'),
      buttonNode('复制角色提示词', () => copyPrompt(buildDetailPrompt(detail))),
    );
    root.append(actionsRow);
    body.replaceChildren(root);
  }

  function openCharacter(target, detail, outfit = null) {
    detail.selection = {
      includeWork: true,
      includeAppearance: true,
      includeBody: false,
      outfitMode: outfit ? 'independent' : (tagText(detail.outfit) ? 'original' : 'none'),
      outfit,
    };
    showDetail(target, detail);
  }

  async function loadCharacter(target, id) {
    const token = revision;
    try {
      const detail = await call('character', { id });
      if (target !== session || !alive(token) || target.tab !== 'character') return;
      if (detail) openCharacter(target, detail);
      else toast('此角色已变更，请重新搜索。');
    } catch (error) {
      if (target === session && alive(token)) toast(error.message || '角色详情读取失败');
    }
  }

  function searchPickerOutfits(target, detail, page = 0) {
    if (target !== session || target.view !== 'picker' || !alive(revision)) return;
    const token = revision;
    const picker = target.picker;
    const request = ++picker.searchSeq;
    picker.loading = true;
    picker.results.replaceChildren(make('p', 'muted', '正在读取独立服装…'));
    call('outfits', {
      query: picker.query.trim(),
      work: picker.sameWork ? detail.wtag : '',
      category: picker.category,
      page,
    }).then((data) => {
      if (target !== session || !alive(token) || request !== picker.searchSeq) return;
      picker.loading = false;
      picker.page = asCount(data && data.page);
      picker.total = asCount(data && data.total);
      const items = Array.isArray(data && data.items) ? data.items.slice(0, PAGE) : [];
      const list = make('div', 'list');
      if (!items.length) list.append(make('p', 'muted', '没有符合条件的独立服装'));
      items.forEach((item) => list.append(outfitCard(item, (selected) => {
        detail.selection.outfitMode = 'independent';
        detail.selection.outfit = selected;
        showDetail(target, detail);
      })));
      list.append(pager(picker, (next) => searchPickerOutfits(target, detail, next)));
      picker.results.replaceChildren(list);
    }).catch((error) => {
      if (target === session && alive(token) && request === picker.searchSeq) {
        picker.results.replaceChildren(make('p', 'muted', '服装读取失败：' + (error.message || '未知错误')));
      }
    });
  }

  function showOutfitPicker(target, detail) {
    begin('选择独立服装', () => showDetail(target, detail), true);
    target.view = 'picker';
    target.picker = { query: '', category: '', page: 0, total: 0, searchSeq: 0, results: null };
    const root = make('section', 'form fanwork-atlas');
    const input = make('input');
    input.placeholder = '服装名或 tag';
    input.addEventListener('input', () => {
      target.picker.query = input.value;
      debounce(target, 'picker', () => searchPickerOutfits(target, detail, 0));
    });
    const options = (target.status && target.status.options) || {};
    const category = selectField('分类', optionList(options.outfitCategories), '', (value) => {
      target.picker.category = value;
      searchPickerOutfits(target, detail, 0);
    });
    const results = make('div');
    target.picker.results = results;
    root.append(field('服装搜索', input), category);
    if (detail.wtag) {
      root.append(checkboxField('仅看同一作品', false, (checked) => {
        target.picker.sameWork = checked;
        searchPickerOutfits(target, detail, 0);
      }));
    }
    root.append(results);
    body.replaceChildren(root);
    searchPickerOutfits(target, detail, 0);
  }

  function showList(target) {
    session = target;
    renderShell(target, target.back);
    refreshTab(target, target.tab === 'character' ? target.char.page : target.outfit.page);
  }

  function loadStatus(target) {
    const token = revision;
    call('status').then((status) => {
      if (target !== session) return;
      target.status = status;
      if (alive(token) && target.view === 'list') {
        updateMeta(target, status);
        refreshTab(target);
        syncAtlas(true);
      }
    }).catch((error) => {
      if (target === session && alive(token)) note(target, '图鉴状态读取失败：' + (error.message || '未知错误'));
    });
  }

  function open(options = {}) {
    const target = {
      back: options.back || null,
      onApply: typeof options.onApply === 'function' ? options.onApply : null,
      view: 'list',
      tab: 'character',
      status: null,
      detail: null,
      picker: null,
      dom: null,
      timers: {},
      char: {
        query: '', workQuery: '', workTag: '', workName: '', workSuggestions: [], taxonomyFacets: [],
        category: '', region: '', year: '', gender: '', hair: '', eyes: '', taxonomy: {},
        page: 0, total: 0, items: [], loading: false, searchSeq: 0, workSeq: 0, taxSeq: 0,
      },
      outfit: {
        query: '', workQuery: '', workTag: '', workName: '', workSuggestions: [], taxonomyFacets: [],
        category: '', page: 0, total: 0, items: [], loading: false, searchSeq: 0, workSeq: 0, taxSeq: 0,
      },
    };
    session = target;
    renderShell(target, target.back);
    renderTab(target);
    loadStatus(target);
  }

  function workbenchPanel({ getStylePrompt, reopen } = {}) {
    const section = make('section', 'form compact');
    section.append(make('strong', '', '试画风角色'));
    const actions = make('div', 'tool-actions');
    const input = make('textarea', 'prompt compact');
    input.setAttribute('aria-label', '试画风角色提示词');
    input.value = rolePrompt();
    const save = () => saveRolePrompt(input.value);
    input.addEventListener('change', save);
    const clear = buttonNode('清除', () => {
      input.value = '';
      save();
    });
    const openAtlas = buttonNode('从图鉴选角色', () => {
      open({
        back: typeof reopen === 'function' ? () => reopen() : null,
        onApply: reopen,
      });
    });
    const copyCombined = buttonNode('复制试画风提示词', () => {
      const style = typeof getStylePrompt === 'function' ? getStylePrompt() : '';
      const combined = [style, input.value].map((value) => String(value || '').trim()).filter(Boolean).join(', ');
      copyPrompt(combined);
    });
    actions.append(openAtlas, clear, copyCombined);
    section.append(actions, input);
    return section;
  }

  P.fanworkAtlas = { open, workbenchPanel };
})();
