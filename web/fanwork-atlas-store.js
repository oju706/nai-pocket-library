(function (global) {
  'use strict';

  var worker = null;
  var workerUrl = null;
  var idleTimer = 0;
  var nextId = 0;
  var pending = new Map();

  function workerMain() {
    'use strict';

    var DB_NAME = 'nai-pocket-fanwork-atlas';
    var DB_VERSION = 1;
    var MAX_COMPRESSED = 40 * 1024 * 1024;
    var MAX_DECOMPRESSED = 192 * 1024 * 1024;
    var MAX_VALUE_CHARS = 16 * 1024 * 1024;
    var CHARACTER_BATCH = 250;
    var OUTFIT_BATCH = 500;
    var READ_BATCH = 12;
    var PAGE_SIZE = 40;
    var COLORS = new Set(('black blonde brown red white blue pink purple green orange yellow silver gray grey ' +
      'gold golden aqua cyan teal turquoise violet indigo magenta rose lavender mint peach scarlet crimson ruby ' +
      'sapphire emerald amber chocolate ebony ivory platinum auburn chestnut navy maroon olive beige lilac').split(' '));
    var dbPromise = null;
    var baseCache = null;
    var queue = Promise.resolve();
    var installInProgress = false;

    function enqueue(task) {
      var result = queue.then(task);
      queue = result.catch(function () {});
      return result;
    }

    function requestResult(request) {
      return new Promise(function (resolve, reject) {
        request.onsuccess = function () { resolve(request.result); };
        request.onerror = function () { reject(request.error || new Error('IndexedDB request failed')); };
      });
    }

    function transactionDone(tx) {
      return new Promise(function (resolve, reject) {
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { reject(tx.error || new Error('IndexedDB transaction failed')); };
        tx.onabort = function () { reject(tx.error || new Error('IndexedDB transaction aborted')); };
      });
    }

    function openDb() {
      if (dbPromise) return dbPromise;
      dbPromise = new Promise(function (resolve, reject) {
        var request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = function () {
          var db = request.result;
          if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'k' });
          if (!db.objectStoreNames.contains('characters')) db.createObjectStore('characters', { keyPath: 'k' });
          if (!db.objectStoreNames.contains('characterChunks')) db.createObjectStore('characterChunks', { keyPath: 'k' });
          if (!db.objectStoreNames.contains('outfits')) db.createObjectStore('outfits', { keyPath: 'k' });
        };
        request.onsuccess = function () {
          request.result.onversionchange = function () { request.result.close(); };
          resolve(request.result);
        };
        request.onerror = function () {
          dbPromise = null;
          reject(request.error || new Error('无法打开图鉴数据库'));
        };
      });
      return dbPromise;
    }

    function metaKey(installId) { return installId + '|meta'; }
    function rowPrefix(installId, type) { return installId + '|' + type; }
    function rowKey(installId, type, id) { return rowPrefix(installId, type) + String(id).padStart(9, '0'); }
    function chunkKey(installId, id) { return rowPrefix(installId, 'b') + String(id).padStart(9, '0'); }
    function endOf(prefix) { return prefix + '\uffff'; }

    async function getMeta(key) {
      var db = await openDb();
      var tx = db.transaction('meta', 'readonly');
      var value = await requestResult(tx.objectStore('meta').get(key));
      await transactionDone(tx);
      return value || null;
    }

    async function getActive() {
      return getMeta('active');
    }

    async function readPrefix(storeName, prefix, visitor) {
      var db = await openDb();
      var lastKey = null;
      while (true) {
        var tx = db.transaction(storeName, 'readonly');
        var store = tx.objectStore(storeName);
        var range = lastKey === null
          ? IDBKeyRange.bound(prefix + '\u0000', endOf(prefix))
          : IDBKeyRange.bound(lastKey, endOf(prefix), true);
        var rows = await requestResult(store.getAll(range, READ_BATCH));
        await transactionDone(tx);
        if (!rows.length) break;
        visitor(rows);
        lastKey = rows[rows.length - 1].k;
        if (rows.length < READ_BATCH) break;
      }
    }

    async function deletePrefix(storeName, prefix) {
      var db = await openDb();
      while (true) {
        var read = db.transaction(storeName, 'readonly');
        var keys = await requestResult(read.objectStore(storeName).getAllKeys(
          IDBKeyRange.bound(prefix + '\u0000', endOf(prefix)), 2000
        ));
        await transactionDone(read);
        if (!keys.length) return;
        var write = db.transaction(storeName, 'readwrite');
        var store = write.objectStore(storeName);
        keys.forEach(function (key) { store.delete(key); });
        await transactionDone(write);
      }
    }

    async function cleanupInstall(installId) {
      await deletePrefix('characters', rowPrefix(installId, 'c'));
      await deletePrefix('characterChunks', rowPrefix(installId, 'b'));
      await deletePrefix('outfits', rowPrefix(installId, 'o'));
      var db = await openDb();
      var tx = db.transaction('meta', 'readwrite');
      tx.objectStore('meta').delete(metaKey(installId));
      await transactionDone(tx);
    }

    function cursorSource(stream) {
      if (typeof DecompressionStream !== 'function') {
        throw new Error('当前浏览器或 Android System WebView 无法解压图鉴，请更新后再试。');
      }
      var reader = stream.pipeThrough(new DecompressionStream('gzip')).getReader();
      var decoder = new TextDecoder('utf-8');
      return {
        text: '',
        pos: 0,
        finished: false,
        bytes: 0,
        async more() {
          while (this.pos >= this.text.length) {
            if (this.finished) return false;
            var part = await reader.read();
            if (part.done) {
              this.text = decoder.decode();
              this.pos = 0;
              this.finished = true;
              if (!this.text) return false;
            } else {
              this.bytes += part.value.byteLength;
              if (this.bytes > MAX_DECOMPRESSED) throw new Error('解压数据超过大小上限');
              this.text = decoder.decode(part.value, { stream: true });
              this.pos = 0;
            }
          }
          return true;
        },
        async skip() {
          while (await this.more()) {
            var code = this.text.charCodeAt(this.pos);
            if (code !== 32 && code !== 9 && code !== 10 && code !== 13) return;
            this.pos++;
          }
        },
        async next() {
          if (!await this.more()) throw new Error('JSON 意外结束');
          return this.text[this.pos++];
        },
        async expect(expected) {
          await this.skip();
          var actual = await this.next();
          if (actual !== expected) throw new Error('JSON 结构不符合预期');
        },
        async readRaw(limit) {
          await this.skip();
          var parts = [];
          var total = 0;
          var started = false;
          var inString = false;
          var escaped = false;
          var primitive = false;
          var depth = 0;
          var done = false;
          while (!done) {
            if (!await this.more()) throw new Error('JSON 值意外结束');
            var source = this.text;
            var start = this.pos;
            var at = start;
            while (at < source.length) {
              var ch = source[at];
              if (!started) {
                started = true;
                if (ch === '{' || ch === '[') depth = 1;
                else if (ch === '"') inString = true;
                else primitive = true;
                at++;
                continue;
              }
              if (inString) {
                if (escaped) escaped = false;
                else if (ch === '\\') escaped = true;
                else if (ch === '"') {
                  inString = false;
                  if (depth === 0) {
                    at++;
                    done = true;
                    break;
                  }
                }
                at++;
                continue;
              }
              if (depth > 0) {
                if (ch === '"') inString = true;
                else if (ch === '{' || ch === '[') depth++;
                else if (ch === '}' || ch === ']') {
                  depth--;
                  if (depth === 0) {
                    at++;
                    done = true;
                    break;
                  }
                }
                at++;
                continue;
              }
              if (primitive && (ch === ',' || ch === ']' || ch === '}' ||
                  ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n')) {
                done = true;
                break;
              }
              at++;
            }
            if (at > start) {
              total += at - start;
              if (total > limit || total > MAX_VALUE_CHARS) throw new Error('单个 JSON 值超过大小上限');
              parts.push(source.slice(start, at));
              this.pos = at;
            }
          }
          return parts.join('');
        },
        async finish() {
          await this.skip();
          if (await this.more()) throw new Error('JSON 顶层对象后存在多余内容');
        },
        cancel() {
          return reader.cancel();
        }
      };
    }

    async function readArray(cursor, limit, visit) {
      await cursor.expect('[');
      await cursor.skip();
      if (await cursor.more() && cursor.text[cursor.pos] === ']') {
        cursor.pos++;
        return 0;
      }
      var count = 0;
      while (true) {
        if (count >= limit) throw new Error('JSON 数组条目过多');
        var raw = await cursor.readRaw(64 * 1024);
        await visit(JSON.parse(raw), count);
        count++;
        await cursor.skip();
        var mark = await cursor.next();
        if (mark === ']') return count;
        if (mark !== ',') throw new Error('JSON 数组分隔符无效');
      }
    }

    async function readAtlasObject(stream, visit) {
      var cursor = cursorSource(stream);
      var seen = Object.create(null);
      try {
        await cursor.expect('{');
        await cursor.skip();
        if (await cursor.more() && cursor.text[cursor.pos] === '}') {
          cursor.pos++;
        } else {
          while (true) {
            var key = JSON.parse(await cursor.readRaw(4096));
            if (typeof key !== 'string' || seen[key]) throw new Error('图鉴顶层字段无效或重复');
            seen[key] = true;
            await cursor.expect(':');
            await visit(key, cursor);
            await cursor.skip();
            var mark = await cursor.next();
            if (mark === '}') break;
            if (mark !== ',') throw new Error('JSON 顶层对象分隔符无效');
          }
        }
        await cursor.finish();
        return seen;
      } catch (error) {
        try { await cursor.cancel(); } catch (cancelError) { /* Reader already failed. */ }
        throw error;
      }
    }

    function textValue(value, fallback) {
      return typeof value === 'string' ? value : (fallback || '');
    }

    function stringList(value) {
      return Array.isArray(value) ? value.filter(function (v) { return typeof v === 'string'; }) : [];
    }

    function cleanField(value) {
      var text = String(value || '').trim();
      return /^(?:无|none)$/i.test(text) ? '' : text;
    }

    function captured(text, expression) {
      var match = expression.exec(text || '');
      return match ? cleanField(match[1]) : '';
    }

    function searchNorm(value) {
      return String(value == null ? '' : value).normalize('NFKC').toLowerCase()
        .replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
    }

    function colorTags(value, kind) {
      var found = new Set();
      String(value || '').split(/[,，]/).forEach(function (tag) {
        var text = searchNorm(tag).replace(/[()]/g, '');
        var match = text.match(/^(.+?)\s+(hair|eyes)$/);
        if (!match || match[2] !== kind) return;
        var words = match[1].split(/\s+/);
        if (!words.some(function (word) { return COLORS.has(word); })) return;
        found.add(words.join('_'));
      });
      return Array.from(found).sort();
    }

    function characterFromRow(row, id) {
      if (!Array.isArray(row) || row.length < 6) throw new Error('角色记录结构无效');
      var name = textValue(row[0]);
      var keys = stringList(row[1]);
      var aliases = stringList(row[2]);
      var text = textValue(row[3]);
      var appearance = captured(text, /角色的外貌tag是([^。\r\n]+)/);
      var body = captured(text, /角色的身材tag是([^。\r\n]+)/);
      var outfit = captured(text, /原作的服装tag是([^。\r\n]+)/);
      var ctag = captured(text, /角色的tag是([^，。\r\n]+)/);
      var workName = captured(text, /作品名是([^，。\r\n]+)/);
      var gender = captured(text, /角色性别[：:]([^。\r\n]+)/);
      var hair = colorTags(appearance, 'hair');
      var eyes = colorTags(appearance, 'eyes');
      var detail = {
        id: id,
        name: name,
        ctag: ctag,
        workName: workName,
        appearance: appearance,
        body: body,
        outfit: outfit,
        gender: gender
      };
      var summary = {
        id: id,
        name: name,
        ctag: ctag,
        workName: workName,
        gender: gender,
        hair: hair,
        eyes: eyes,
        termText: [name, ctag, workName].concat(keys, aliases).map(searchNorm).join(' ')
      };
      return { detail: detail, summary: summary };
    }

    function outfitFromRow(row, id) {
      if (!Array.isArray(row) || row.length < 8) throw new Error('服装记录结构无效');
      var name = textValue(row[0]);
      var keys = stringList(row[1]);
      var aliases = stringList(row[2]);
      var text = textValue(row[3]);
      var wtag = textValue(row[5]);
      var category = textValue(row[6]);
      var workName = textValue(row[7]);
      var otag = captured(text, /服装的tag是([^，。\r\n]+)/);
      var detailTags = captured(text, /服装细节tag是([^。\r\n]+)/);
      return {
        id: id,
        name: name,
        wtag: wtag,
        workName: workName,
        category: category,
        otag: otag,
        tags: detailTags,
        termText: [name, wtag, workName, category, otag, detailTags].concat(keys, aliases)
          .map(searchNorm).join(' ')
      };
    }

    function uniqueSorted(values) {
      return Array.from(new Set(Array.from(values).filter(function (v) { return v !== '' && v != null; })))
        .sort(function (a, b) { return String(a).localeCompare(String(b)); });
    }

    function workTuple(meta, tag) {
      var tuple = meta && meta.workMeta && meta.workMeta[tag];
      return Array.isArray(tuple) ? tuple : null;
    }

    function workTagFor(base, workName) {
      if (!workName) return '';
      return base.workTagByName.get(searchNorm(workName)) || workName;
    }

    function workDisplayName(base, tag, description) {
      var metadata = workTuple(base.meta, tag);
      return (metadata && metadata[3]) || description || tag;
    }

    function makeBase(install, storedMeta) {
      if (!storedMeta) throw new Error('图鉴索引元数据缺失');
      var meta = storedMeta.data || {};
      var base = {
        installId: install.installId,
        active: install,
        meta: meta,
        workMeta: meta.workMeta || {},
        workTaxonomy: meta.workTaxonomy || {},
        workAliases: meta.workAliases || {},
        workTagByName: new Map(),
        taxKeyByName: new Map(),
        lazyTaxonomy: new Map(),
        characters: null,
        outfits: null
      };
      Object.keys(base.workMeta).forEach(function (tag) {
        var tuple = base.workMeta[tag];
        base.workTagByName.set(searchNorm(tag), tag);
        if (Array.isArray(tuple) && tuple[3]) base.workTagByName.set(searchNorm(tuple[3]), tag);
      });
      Object.keys(base.workTaxonomy).forEach(function (tag) {
        base.taxKeyByName.set(searchNorm(tag), tag);
        var tuple = base.workMeta[tag];
        if (Array.isArray(tuple) && tuple[3]) base.taxKeyByName.set(searchNorm(tuple[3]), tag);
      });
      return base;
    }

    async function ensureBase() {
      var active = await getActive();
      if (!active) throw new Error('尚未安装同人图鉴');
      if (baseCache && baseCache.installId === active.installId) return baseCache;
      baseCache = null;
      var stored = await getMeta(metaKey(active.installId));
      baseCache = makeBase(active, stored);
      return baseCache;
    }

    async function ensureIndexes() {
      var base = await ensureBase();
      if (base.characters && base.outfits) return base;
      var characters = [];
      var outfits = [];
      function appendChunks(target, chunks) {
        chunks.forEach(function (chunk) {
          Array.prototype.push.apply(target, chunk.entries);
        });
      }
      await readPrefix('characters', rowPrefix(base.installId, 'c'), function (chunks) {
        appendChunks(characters, chunks);
      });
      await readPrefix('outfits', rowPrefix(base.installId, 'o'), function (chunks) {
        appendChunks(outfits, chunks);
      });
      base.characters = characters;
      base.outfits = outfits;
      return base;
    }

    function statusRecord(active) {
      if (!active) return null;
      return {
        version: active.version,
        count: active.count,
        outfitsCount: active.outfitsCount,
        worksCount: active.worksCount,
        taxonomyCount: active.taxonomyCount,
        options: active.options
      };
    }

    async function status() {
      return statusRecord(await getActive());
    }

    function workMatches(base, tag, workName, wanted) {
      if (!wanted) return true;
      var n = searchNorm(wanted);
      var actualTag = tag || workTagFor(base, workName);
      if (searchNorm(actualTag) === n || searchNorm(workName) === n) return true;
      return stringList(base.workAliases[actualTag]).some(function (alias) { return searchNorm(alias) === n; });
    }

    function workMetaFor(base, item) {
      var tag = item.wtag || workTagFor(base, item.workName);
      return workTuple(base.meta, tag) || [];
    }

    function rawTaxonomyFor(base, item) {
      var tag = item.wtag || workTagFor(base, item.workName);
      if (Object.prototype.hasOwnProperty.call(base.workTaxonomy, tag)) return base.workTaxonomy[tag];
      var byName = base.taxKeyByName.get(searchNorm(item.workName));
      return byName ? base.workTaxonomy[byName] : null;
    }

    function personaFacet(personas) {
      var groups = Object.create(null);
      if (Array.isArray(personas)) {
        personas.forEach(function (persona) {
          if (!persona || typeof persona !== 'object') return;
          var name = persona.name || persona.group || persona.id;
          var values = persona.match || persona.matches || persona.expressions || persona.tags || persona.values ||
            [persona.ctag || persona.tag];
          if (name) groups[name] = Array.isArray(values) ? values : [values];
        });
      } else if (personas && typeof personas === 'object') {
        Object.keys(personas).forEach(function (key) {
          groups[key] = Array.isArray(personas[key]) ? personas[key] : [personas[key]];
        });
      }
      return Object.keys(groups).length
        ? { id: 'personas', name: '角色变体', groups: groups }
        : null;
    }

    function parsedTaxonomy(raw) {
      var value = raw;
      if (typeof raw === 'string') {
        try { value = JSON.parse(raw); } catch (error) { value = null; }
      }
      if (!value || typeof value !== 'object') return { facets: [] };
      var source = Array.isArray(value.facets) ? value.facets : [];
      if (!Array.isArray(value.facets) && value.facets && typeof value.facets === 'object') {
        source = Object.keys(value.facets).map(function (id) {
          return Object.assign({ id: id, name: id }, value.facets[id]);
        });
      }
      var facets = source.filter(function (facet) {
        return facet && facet.groups && typeof facet.groups === 'object';
      }).map(function (facet, index) {
        return {
          id: String(facet.id || facet.name || ('facet_' + index)),
          name: String(facet.name || facet.id || ('分面 ' + (index + 1))),
          groups: facet.groups
        };
      });
      var personas = personaFacet(value.personas);
      if (personas) facets.push(personas);
      return { facets: facets };
    }

    function getParsedTaxonomy(base, item) {
      var raw = rawTaxonomyFor(base, item);
      if (raw == null) return null;
      var key = typeof raw === 'object' ? raw : String(raw);
      if (!base.lazyTaxonomy.has(key)) base.lazyTaxonomy.set(key, parsedTaxonomy(raw));
      return base.lazyTaxonomy.get(key);
    }

    function groupExpressions(group) {
      var values = Array.isArray(group) ? group : (group && (group.matches || group.expressions || group.tags)) || [];
      if (!Array.isArray(values)) values = [values];
      return values.map(function (value) {
        if (typeof value === 'string') return value;
        return value && (value.pattern || value.match || value.value || value.tag || value.ctag || '');
      }).filter(Boolean);
    }

    function compileExpression(expression) {
      if (expression.slice(0, 3) === 're:') {
        try {
          var regex = new RegExp(expression.slice(3), 'i');
          return function (item) {
            return regex.test(item.ctag || '') || regex.test(item.name || '');
          };
        } catch (error) {
          return function () { return false; };
        }
      }
      var prefix = expression.toLowerCase();
      return function (item) {
        var tag = item.ctag.toLowerCase();
        return tag === prefix || tag.startsWith(prefix + '_');
      };
    }

    function taxonomyPredicate(base, selected) {
      var entries = Object.keys(selected || {}).map(function (facetId) {
        return { facetId: facetId, groupName: String(selected[facetId]) };
      }).filter(function (entry) { return entry.groupName !== ''; });
      if (!entries.length) return function () { return true; };
      var cache = new WeakMap();
      return function (item) {
        var taxonomy = getParsedTaxonomy(base, item);
        if (!taxonomy) return false;
        var compiled;
        if (!cache.has(taxonomy)) {
          compiled = { facets: new Map(), groups: new Map() };
          taxonomy.facets.forEach(function (facet) { compiled.facets.set(facet.id, facet); });
          cache.set(taxonomy, compiled);
        } else {
          compiled = cache.get(taxonomy);
        }
        return entries.every(function (entry) {
          var facet = compiled.facets.get(entry.facetId);
          if (!facet || !Object.prototype.hasOwnProperty.call(facet.groups, entry.groupName)) return false;
          var cacheKey = entry.facetId + '\u0000' + entry.groupName;
          if (!compiled.groups.has(cacheKey)) {
            var matchers = groupExpressions(facet.groups[entry.groupName]).map(compileExpression);
            compiled.groups.set(cacheKey, function (candidate) {
              return matchers.some(function (matcher) { return matcher(candidate); });
            });
          }
          return compiled.groups.get(cacheKey)(item);
        });
      };
    }

    function characterFilter(base, filters) {
      filters = filters || {};
      var query = searchNorm(filters.query);
      var category = searchNorm(filters.category);
      var region = searchNorm(filters.region);
      var year = filters.year == null || filters.year === '' ? '' : String(filters.year);
      var gender = searchNorm(filters.gender);
      var hair = searchNorm(filters.hair).replace(/ /g, '_');
      var eyes = searchNorm(filters.eyes).replace(/ /g, '_');
      var taxonomy = taxonomyPredicate(base, filters.taxonomy);
      return function (item) {
        if (query && item.termText.indexOf(query) < 0) return false;
        if (!workMatches(base, item.wtag, item.workName, filters.work)) return false;
        if (category || region || year) {
          var tuple = workMetaFor(base, item);
          if (category && searchNorm(tuple[0]) !== category) return false;
          if (region && searchNorm(tuple[4]) !== region) return false;
          if (year && String(tuple[2] == null ? '' : tuple[2]) !== year) return false;
        }
        if (gender && searchNorm(item.gender) !== gender) return false;
        if (hair && !item.hair.includes(hair)) return false;
        if (eyes && !item.eyes.includes(eyes)) return false;
        return taxonomy(item);
      };
    }

    function publicCharacter(base, item) {
      var tag = item.wtag || workTagFor(base, item.workName);
      return {
        id: item.id,
        name: item.name,
        ctag: item.ctag,
        wtag: tag,
        workName: workDisplayName(base, tag, item.workName),
        gender: item.gender
      };
    }

    function pageBounds(page) {
      var safePage = Math.max(0, Math.floor(Number(page) || 0));
      return { page: safePage, start: safePage * PAGE_SIZE, end: safePage * PAGE_SIZE + PAGE_SIZE };
    }

    async function search(payload) {
      var base = await ensureIndexes();
      var predicate = characterFilter(base, payload && payload.filters);
      var bounds = pageBounds(payload && payload.page);
      var items = [];
      var total = 0;
      base.characters.forEach(function (item) {
        if (!predicate(item)) return;
        if (total >= bounds.start && total < bounds.end) items.push(publicCharacter(base, item));
        total++;
      });
      return { total: total, page: bounds.page, items: items };
    }

    async function readCharacter(base, item) {
      var db = await openDb();
      var tx = db.transaction('characterChunks', 'readonly');
      var chunk = await requestResult(tx.objectStore('characterChunks').get(
        chunkKey(base.installId, item.chunk)
      ));
      await transactionDone(tx);
      var detail = chunk && chunk.entries && chunk.entries[item.slot];
      if (!detail) throw new Error('角色正文分块缺失');
      var tag = workTagFor(base, detail.workName);
      return {
        id: detail.id,
        name: detail.name,
        ctag: detail.ctag,
        wtag: tag,
        workName: workDisplayName(base, tag, detail.workName),
        appearance: detail.appearance,
        body: detail.body,
        outfit: detail.outfit,
        gender: detail.gender
      };
    }

    async function random(payload) {
      var base = await ensureIndexes();
      var predicate = characterFilter(base, payload && payload.filters);
      var chosen = null;
      var seen = 0;
      base.characters.forEach(function (item) {
        if (!predicate(item)) return;
        seen++;
        if (Math.floor(Math.random() * seen) === 0) chosen = item;
      });
      return chosen ? readCharacter(base, chosen) : null;
    }

    async function character(payload) {
      var base = await ensureIndexes();
      var id = payload && payload.id;
      var found = base.characters.find(function (item) {
        return item.id === id || (item.ctag + '::' + item.name) === id;
      });
      return found ? readCharacter(base, found) : null;
    }

    function workAliasesFor(base, tag, tuple) {
      var aliases = [];
      if (Array.isArray(tuple[6])) aliases = aliases.concat(tuple[6]);
      if (base.workAliases[tag]) aliases = aliases.concat(base.workAliases[tag]);
      return aliases.filter(function (value) { return typeof value === 'string'; });
    }

    async function works(payload) {
      var base = await ensureBase();
      var query = searchNorm(payload && payload.query);
      var limit = Math.max(1, Math.min(60, Math.floor(Number(payload && payload.limit) || 60)));
      var rows = Object.keys(base.workMeta).map(function (tag) {
        var tuple = workTuple(base.meta, tag);
        if (!tuple) return null;
        var name = textValue(tuple[3], tag);
        var aliases = workAliasesFor(base, tag, tuple);
        return {
          tag: tag,
          name: name,
          category: textValue(tuple[0]),
          subcategory: textValue(tuple[1]),
          year: tuple[2] == null ? '' : tuple[2],
          region: textValue(tuple[4]),
          series: textValue(tuple[5]),
          aliases: aliases,
          count: base.meta.workCounts && base.meta.workCounts[tag] || 0
        };
      }).filter(function (row) {
        if (!row) return false;
        if (!query) return true;
        return [row.name, row.tag].concat(row.aliases).some(function (value) {
          return searchNorm(value).indexOf(query) >= 0;
        });
      }).sort(function (a, b) {
        return b.count - a.count || a.name.localeCompare(b.name);
      }).slice(0, limit);
      return rows.map(function (row) {
        return {
          tag: row.tag,
          name: row.name,
          category: row.category,
          subcategory: row.subcategory,
          year: row.year,
          region: row.region,
          series: row.series
        };
      });
    }

    async function taxonomy(payload) {
      var base = await ensureBase();
      var wanted = payload && payload.work;
      if (!wanted) return { facets: [] };
      var tag = base.workMeta[wanted] ? wanted : workTagFor(base, wanted);
      var raw = base.workTaxonomy[tag];
      if (raw == null) {
        var key = base.taxKeyByName.get(searchNorm(wanted));
        if (key) raw = base.workTaxonomy[key];
      }
      var parsed = parsedTaxonomy(raw);
      return {
        facets: parsed.facets.map(function (facet) {
          return { id: facet.id, name: facet.name, groups: Object.keys(facet.groups) };
        })
      };
    }

    function outfitMatches(base, item, filters) {
      filters = filters || {};
      var query = searchNorm(filters.query);
      var category = searchNorm(filters.category);
      if (query && item.termText.indexOf(query) < 0) return false;
      if (!workMatches(base, item.wtag, item.workName, filters.work)) return false;
      return !category || searchNorm(item.category) === category;
    }

    function publicOutfit(item) {
      return {
        id: item.id,
        name: item.name,
        wtag: item.wtag,
        workName: item.workName,
        category: item.category,
        otag: item.otag,
        tags: item.tags
      };
    }

    async function outfits(payload) {
      var base = await ensureIndexes();
      var bounds = pageBounds(payload && payload.page);
      var items = [];
      var total = 0;
      base.outfits.forEach(function (item) {
        if (!outfitMatches(base, item, payload)) return;
        if (total >= bounds.start && total < bounds.end) items.push(publicOutfit(item));
        total++;
      });
      return { total: total, page: bounds.page, items: items };
    }

    async function randomOutfit(payload) {
      var base = await ensureIndexes();
      var chosen = null;
      var seen = 0;
      base.outfits.forEach(function (item) {
        if (!outfitMatches(base, item, payload)) return;
        seen++;
        if (Math.floor(Math.random() * seen) === 0) chosen = item;
      });
      return chosen ? publicOutfit(chosen) : null;
    }

    async function writeCharacters(batch, counters) {
      if (!batch.length) return;
      var chunkNo = counters.chunk++;
      var details = batch.map(function (entry) { return entry.detail; });
      var db = await openDb();
      var tx = db.transaction(['characters', 'characterChunks'], 'readwrite');
      var chars = tx.objectStore('characters');
      var chunks = tx.objectStore('characterChunks');
      var summaries = batch.map(function (entry, slot) {
        var summary = entry.summary;
        summary.chunk = chunkNo;
        summary.slot = slot;
        return summary;
      });
      chars.put({ k: rowKey(counters.installId, 'c', chunkNo), entries: summaries });
      chunks.put({ k: chunkKey(counters.installId, chunkNo), entries: details });
      await transactionDone(tx);
    }

    async function writeOutfits(counters, batch) {
      if (!batch.length) return;
      var db = await openDb();
      var tx = db.transaction('outfits', 'readwrite');
      tx.objectStore('outfits').put({
        k: rowKey(counters.installId, 'o', counters.outfitChunk++),
        entries: batch
      });
      await transactionDone(tx);
    }

    function increment(object, key) {
      if (!key) return;
      object[key] = (object[key] || 0) + 1;
    }

    function validCount(value) {
      return Number.isSafeInteger(value) && value >= 0;
    }

    function sameManifestValue(manifest, key, expected) {
      if (!manifest || !Object.prototype.hasOwnProperty.call(manifest, key) || manifest[key] == null) return true;
      if (key === 'version') return String(manifest[key]) === String(expected);
      return Number(manifest[key]) === expected;
    }

    function compressedSource(payload, manifest) {
      var expected = manifest ? manifest.packSizeBytes : null;
      if (payload.stream instanceof ReadableStream) {
        var received = 0;
        return payload.stream.pipeThrough(new TransformStream({
          transform(chunk, controller) {
            received += chunk.byteLength;
            if (received > MAX_COMPRESSED) throw new Error('压缩数据超过大小上限');
            if (expected != null && received > expected) throw new Error('压缩包大小与清单不一致');
            controller.enqueue(chunk);
          },
          flush() {
            if (!received || (expected != null && received !== expected)) {
              throw new Error('图鉴压缩包为空或下载不完整');
            }
          }
        }));
      }
      var buffer = payload.buffer;
      if (!(buffer instanceof ArrayBuffer) || !buffer.byteLength) throw new Error('图鉴压缩包无效');
      if (buffer.byteLength > MAX_COMPRESSED) throw new Error('压缩数据超过大小上限');
      if (expected != null && buffer.byteLength !== expected) throw new Error('压缩包大小与清单不一致');
      return new Blob([buffer]).stream();
    }

    async function readCloudShard(port, index, shard, consume) {
      try {
        var source = await new Promise(function (resolve, reject) {
          port.onmessage = function (event) { resolve(event.data); };
          port.onmessageerror = function () { reject(new Error('无法接收分片流')); };
          port.postMessage(index);
        });
        if (source.error) throw new Error(source.error);
        // The native download route verifies SHA-256 before returning a stream.
        return await consume(compressedSource(source, { packSizeBytes: shard.bytes }));
      } catch (error) {
        throw new Error('图鉴分片 ' + shard.file + ' 读取失败：' + error.message);
      } finally {
        port.onmessage = null;
        port.onmessageerror = null;
      }
    }

    async function readShardRows(stream, shard, field, visit) {
      var header = Object.create(null);
      var count = 0;
      var seen = await readAtlasObject(stream, async function (key, cursor) {
        if (key === field) {
          count = await readArray(cursor, shard.count, visit);
        } else {
          header[key] = JSON.parse(await cursor.readRaw(MAX_VALUE_CHARS));
        }
      });
      if (!seen[field] || count !== shard.count || (seen.id && header.id !== shard.id)
          || (seen.start && header.start !== shard.start) || (seen.count && header.count !== shard.count)) {
        throw new Error('分片内容与清单不符');
      }
      return count;
    }

    async function install(payload, report) {
      var manifest = payload.manifest;
      var installId = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
      var counters = {
        installId: installId,
        characterId: 0,
        outfitId: 0,
        chunk: 0,
        outfitChunk: 0,
        workCounts: Object.create(null),
        genders: new Set(),
        hair: new Set(),
        eyes: new Set(),
        outfitCategories: new Set()
      };
      var header = Object.create(null);
      var seen;
      var charBatch = [];
      var outfitBatch = [];
      var charCount = 0;
      var outfitCount = 0;
      var totalHint = manifest && validCount(Number(manifest.count))
        ? Number(manifest.count) + (validCount(Number(manifest.outfitsCount)) ? Number(manifest.outfitsCount) : 0)
        : 0;
      var lastReport = -1;
      var switched = false;

      function progress() {
        if (typeof report !== 'function') return;
        var processed = counters.characterId + counters.outfitId;
        if (processed === lastReport && processed !== totalHint) return;
        lastReport = processed;
        report({ processed: processed, total: totalHint });
      }

      async function flushCharacters() {
        if (!charBatch.length) return;
        var batch = charBatch;
        charBatch = [];
        await writeCharacters(batch, counters);
        progress();
      }

      async function flushOutfits() {
        if (!outfitBatch.length) return;
        var batch = outfitBatch;
        outfitBatch = [];
        await writeOutfits(counters, batch);
        progress();
      }

      async function addCharacter(row) {
        var parsed = characterFromRow(row, counters.characterId++);
        counters.genders.add(parsed.summary.gender);
        parsed.summary.hair.forEach(function (color) { counters.hair.add(color); });
        parsed.summary.eyes.forEach(function (color) { counters.eyes.add(color); });
        increment(counters.workCounts, parsed.summary.workName);
        charBatch.push(parsed);
        if (charBatch.length >= CHARACTER_BATCH) await flushCharacters();
      }

      async function addOutfit(row) {
        var parsed = outfitFromRow(row, counters.outfitId++);
        counters.outfitCategories.add(parsed.category);
        increment(counters.workCounts, parsed.workName);
        outfitBatch.push(parsed);
        if (outfitBatch.length >= OUTFIT_BATCH) await flushOutfits();
      }

      async function readHeader(key, cursor) {
        var value = JSON.parse(await cursor.readRaw(MAX_VALUE_CHARS));
        header[key] = value;
        if (key === 'count' && validCount(value) && !totalHint) totalHint = value;
        if (key === 'outfitsCount' && validCount(value)) {
          totalHint = (validCount(header.count) ? header.count : charCount) + value;
        }
      }

      async function installShards() {
        var fileIndex = 0;
        var fileCount = 1 + manifest.charShards.length + manifest.outfitShards.length;
        var port = payload.shardPort;
        async function read(shard, consume) {
          var index = fileIndex++;
          if (typeof report === 'function') report({ fileIndex: fileIndex, fileCount: fileCount });
          return readCloudShard(port, index, shard, consume);
        }

        seen = await read(manifest.meta, function (stream) { return readAtlasObject(stream, readHeader); });
        if (!sameManifestValue(header, 'count', manifest.count)
            || !sameManifestValue(header, 'outfitsCount', manifest.outfitsCount)) {
          throw new Error('图鉴元数据与下载清单的条目数不一致');
        }
        header.version = manifest.version;
        header.updatedAt = manifest.updatedAt || header.updatedAt;
        header.count = manifest.count;
        header.outfitsCount = manifest.outfitsCount;
        for (var characterShard of manifest.charShards) {
          charCount += await read(characterShard, function (stream) {
            return readShardRows(stream, characterShard, 'records', addCharacter);
          });
        }
        for (var outfitShard of manifest.outfitShards) {
          outfitCount += await read(outfitShard, function (stream) {
            return readShardRows(stream, outfitShard, 'outfits', addOutfit);
          });
        }
        seen.records = true;
        seen.outfits = true;
      }

      try {
        if (manifest && manifest.format === 'sharded-v1') {
          try {
            await installShards();
          } finally {
            payload.shardPort.close();
          }
        } else {
          seen = await readAtlasObject(compressedSource(payload, manifest), async function (key, cursor) {
            if (key === 'records') {
              charCount = await readArray(cursor, 2000000, addCharacter);
            } else if (key === 'outfits') {
              outfitCount = await readArray(cursor, 2000000, addOutfit);
            } else {
              await readHeader(key, cursor);
            }
          });
        }
        await flushCharacters();
        await flushOutfits();

        if (header.schemaVersion !== 2 || header.idRule !== 'ctag::name') {
          throw new Error('图鉴 schema 或 idRule 不兼容');
        }
        if (!seen.records || !seen.workMeta || !seen.volumes) {
          throw new Error('图鉴顶层字段不完整');
        }
        if (!seen.workTaxonomy) header.workTaxonomy = {};
        if (!seen.outfits && !seen.outfitsCount) header.outfitsCount = 0;
        if (typeof header.version !== 'string' || !header.version.trim() || !validCount(header.count) ||
            !validCount(header.outfitsCount)) {
          throw new Error('图鉴版本或计数声明无效');
        }
        if (charCount !== header.count || outfitCount !== header.outfitsCount) {
          throw new Error('图鉴实际条目数与声明不一致');
        }
        if (!sameManifestValue(manifest, 'version', header.version) ||
            !sameManifestValue(manifest, 'count', charCount) ||
            !sameManifestValue(manifest, 'outfitsCount', outfitCount)) {
          throw new Error('下载清单与图鉴内容不一致');
        }
        if (!header.workMeta || typeof header.workMeta !== 'object' || Array.isArray(header.workMeta) ||
            !header.workTaxonomy || typeof header.workTaxonomy !== 'object' || Array.isArray(header.workTaxonomy)) {
          throw new Error('图鉴作品元数据结构无效');
        }

        var years = Object.keys(header.workMeta).map(function (tag) {
          var tuple = header.workMeta[tag];
          return Array.isArray(tuple) && Number.isFinite(Number(tuple[2])) ? Number(tuple[2]) : null;
        }).filter(function (year) { return year != null; });
        var workAliases = Object.assign(Object.create(null),
          header.workAliases && typeof header.workAliases === 'object' ? header.workAliases : {});
        Object.keys(header.workTaxonomy).forEach(function (tag) {
          var taxonomyValue = header.workTaxonomy[tag];
          if (taxonomyValue && !Array.isArray(taxonomyValue) && taxonomyValue.aliases) {
            workAliases[tag] = stringList(taxonomyValue.aliases);
          }
        });
        var countsByTag = Object.create(null);
        Object.keys(header.workMeta).forEach(function (tag) {
          var tuple = header.workMeta[tag];
          var name = Array.isArray(tuple) ? tuple[3] : '';
          countsByTag[tag] = counters.workCounts[name] || counters.workCounts[tag] || 0;
        });
        var storedData = {
          workMeta: header.workMeta,
          workTaxonomy: header.workTaxonomy,
          volumes: header.volumes,
          workCounts: countsByTag,
          workAliases: workAliases
        };
        var active = {
          k: 'active',
          installId: installId,
          version: header.version,
          updatedAt: header.updatedAt || '',
          count: charCount,
          outfitsCount: outfitCount,
          worksCount: Object.keys(header.workMeta).length,
          taxonomyCount: Object.keys(header.workTaxonomy).length,
          options: {
            years: uniqueSorted(years.map(Number)),
            genders: uniqueSorted(counters.genders),
            hair: uniqueSorted(counters.hair),
            eyes: uniqueSorted(counters.eyes),
            outfitCategories: uniqueSorted(counters.outfitCategories)
          }
        };
        await enqueue(async function () {
          var old = await getActive();
          var db = await openDb();
          var metaTx = db.transaction('meta', 'readwrite');
          metaTx.objectStore('meta').put({ k: metaKey(installId), data: storedData });
          metaTx.objectStore('meta').put(active);
          await transactionDone(metaTx);
          switched = true;
          baseCache = null;
          if (old && old.installId !== installId) {
            try { await cleanupInstall(old.installId); } catch (error) { /* The new atlas is active. */ }
          }
        });
        try { report && report({ processed: charCount + outfitCount, total: charCount + outfitCount }); }
        catch (reportError) { /* 进度回调不影响已激活安装 */ }
        return statusRecord(active);
      } catch (error) {
        if (!switched) {
          try { await cleanupInstall(installId); } catch (cleanupError) { /* 保留旧版 active */ }
        }
        throw error;
      }
    }

    function dispatch(action, payload, report) {
      if (action === 'status') return status();
      if (action === 'install') return install(payload || {}, report);
      if (action === 'search') return search(payload);
      if (action === 'random') return random(payload);
      if (action === 'character') return character(payload);
      if (action === 'works') return works(payload);
      if (action === 'taxonomy') return taxonomy(payload);
      if (action === 'outfits') return outfits(payload);
      if (action === 'randomOutfit') return randomOutfit(payload);
      return Promise.reject(new Error('未知图鉴操作'));
    }

    self.onmessage = function (event) {
      var message = event.data || {};
      async function respond() {
        try {
          var value = await dispatch(message.action, message.payload, function (progressValue) {
            self.postMessage({ id: message.id, progress: progressValue });
          });
          self.postMessage({ id: message.id, value: value });
        } catch (error) {
          self.postMessage({
            id: message.id,
            error: String(error && error.message || error || '图鉴操作失败')
          });
        }
      }
      if (message.action !== 'install') {
        enqueue(respond);
      } else if (installInProgress) {
        self.postMessage({ id: message.id, error: '已有一个图鉴正在安装' });
      } else {
        installInProgress = true;
        // Staging can run alongside queries against the current install.
        respond().finally(function () { installInProgress = false; });
      }
    };
  }

  function abandonWorker(error) {
    var callbacks = Array.from(pending.values());
    clearTimeout(idleTimer);
    pending.clear();
    if (worker) worker.terminate();
    if (workerUrl) URL.revokeObjectURL(workerUrl);
    worker = null;
    workerUrl = null;
    callbacks.forEach(function (entry) { entry.reject(error); });
  }

  function releaseWhenIdle() {
    clearTimeout(idleTimer);
    if (!pending.size) {
      idleTimer = setTimeout(function () { abandonWorker(new Error('图鉴已暂停')); }, 60000);
    }
  }

  function getWorker() {
    if (worker) return worker;
    try {
      var source = '(' + workerMain.toString() + ')();';
      workerUrl = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
      worker = new Worker(workerUrl);
      URL.revokeObjectURL(workerUrl);
      workerUrl = null;
      worker.onmessage = function (event) {
        var message = event.data || {};
        if (message.progress) {
          var progressEntry = pending.get(message.id);
          if (progressEntry && typeof progressEntry.onProgress === 'function') {
            try { progressEntry.onProgress(message.progress); } catch (error) { /* 页面回调错误不破坏 RPC */ }
          }
          return;
        }
        var entry = pending.get(message.id);
        if (!entry) return;
        pending.delete(message.id);
        if (Object.prototype.hasOwnProperty.call(message, 'error')) {
          entry.reject(new Error(String(message.error)));
        } else {
          entry.resolve(message.value);
        }
        releaseWhenIdle();
      };
      worker.onerror = function (event) {
        var error = new Error(event && event.message ? event.message : '图鉴 Worker 运行失败');
        abandonWorker(error);
      };
      worker.onmessageerror = function () {
        abandonWorker(new Error('图鉴 Worker 消息无法读取'));
      };
      return worker;
    } catch (error) {
      if (worker) worker.terminate();
      if (workerUrl) URL.revokeObjectURL(workerUrl);
      worker = null;
      workerUrl = null;
      throw new Error('无法创建图鉴 Worker：' + String(error && error.message || error));
    }
  }

  function call(action, payload, onProgress) {
    payload = payload || {};
    return new Promise(function (resolve, reject) {
      clearTimeout(idleTimer);
      var id = ++nextId;
      var activeWorker;
      try {
        activeWorker = getWorker();
      } catch (error) {
        reject(error);
        return;
      }
      pending.set(id, { resolve: resolve, reject: reject, onProgress: onProgress });
      var transfer = [];
      if (payload.buffer instanceof ArrayBuffer) transfer.push(payload.buffer);
      if (payload.stream) transfer.push(payload.stream);
      if (payload.shardPort) transfer.push(payload.shardPort);
      try {
        activeWorker.postMessage({ id: id, action: action, payload: payload }, transfer);
      } catch (error) {
        pending.delete(id);
        releaseWhenIdle();
        reject(error);
      }
    });
  }

  global.PocketApp = global.PocketApp || {};
  global.PocketApp.fanworkAtlasStore = { call: call };
}(typeof window !== 'undefined' ? window : this));
