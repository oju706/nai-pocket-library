'use strict';

// The regular Korean catalog owns names, tags, sample URLs and attribution.
// The visual index is a compact, local companion. Reference photos never leave this page.
window.PocketApp.discovery = (() => {
  const modes = { all:'综合', palette:'配色', ink:'线条', light:'明暗' };
  let loading;
  function loadLibrary() {
    if (loading) return loading;
    loading = Promise.all([
      window.PocketApp.artistVision || getJson('/artist-vision.json'),
      ...koreanPacks.map(([id]) => loadKoreanCatalog(id))
    ]).then(([data,...catalogs]) => {
      const map = new Map();
      for (const cards of catalogs) for (const card of cards) {
        if (!map.has(card.title)) map.set(card.title, card);
      }
      const names = StyleFinder.sortedNames(map), width = StyleFinder.dims;
      if (data.version !== 1 || data.token !== StyleFinder.catalogToken(names)) throw Error('Catalog mismatch');
      const raw = atob(data.vectors);
      if (raw.length !== names.length * width) throw Error('Incomplete index');
      const bytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
      const rows = names.map((name, i) => {
        const row = { name, card: map.get(name), f: bytes.subarray(i * width, (i + 1) * width) };
        map.set(name, row);
        return row;
      });
      const starts = data.starts.map(name => map.get(name)).filter(Boolean);
      if (starts.length !== 9) throw Error('Missing opening samples');
      window.PocketApp.artistVision = null;
      return { rows, map, starts, norm:data.norm };
    }).catch(error => { loading = null; throw error; });
    return loading;
  }

  function action(label, handler, glyph, className='') {
    const el = button(label, 'sd-button ' + className, handler);
    if (glyph) el.prepend(icon(glyph));
    return el;
  }

  function photo(host, row, full=false) {
    const img = node('img', row.custom || full ? '' : 'sd-crop');
    img.alt = row.custom ? '本机参考' : row.name;
    img.decoding = 'async';
    const wait = node('span','sd-wait',full ? '正在读取样图…' : '加载中');
    const src = row.custom ? row.preview : row.card.photos[0].url;
    img.onload = () => { wait.remove(); img.hidden = false; delete host.dataset.failed; };
    img.onerror = () => {
      img.hidden = true;
      wait.textContent = '点此重试';
      host.dataset.failed = 'true';
      if (!wait.isConnected) host.append(wait);
    };
    img.hidden = true;
    host.append(wait, img);
    host.addEventListener('click', e => {
      if (!host.dataset.failed) return;
      e.stopImmediatePropagation();
      wait.textContent = '重试中';
      img.src = src;
    },true);
    img.src = src;
  }

  // WebView uses Android's document picker. The desktop file is decoded locally.
  async function reference(norm) {
    let src;
    if (window.Pocket) src = await native('pickImage');
    else {
      const input = node('input');
      input.type = 'file';
      input.accept = 'image/jpeg,image/webp,image/png';
      const file = await new Promise(resolve => {
        input.onchange = () => resolve(input.files[0]);
        input.oncancel = () => resolve(null);
        input.click();
      });
      if (!file) return;
      if (!['image/jpeg','image/webp','image/png'].includes(file.type)) throw Error('请选择 PNG、JPEG 或 WebP 图片');
      src = URL.createObjectURL(file);
    }
    if (!src) return;
    try {
      const img = new Image();
      img.src = src;
      await img.decode();
      const canvas = node('canvas');
      canvas.width = canvas.height = 160;
      const c = canvas.getContext('2d', {willReadFrequently:true});
      c.fillStyle = '#888'; c.fillRect(0,0,160,160);
      const w = img.naturalWidth, h = img.naturalHeight, sw = Math.min(w,h*.8), sh = Math.min(h,w/.8);
      c.imageSmoothingQuality = 'high';
      c.drawImage(img,(w-sw)/2,(h-sh)/2,sw,sh,16,0,128,160);
      const values = StyleFinder.measure(c.getImageData(0,0,160,160).data,160,4);
      return { name:'local:'+Date.now()+Math.random(), custom:true, preview:canvas.toDataURL('image/jpeg',.8), f:StyleFinder.encode(values,norm) };
    } finally {
      if (src.startsWith('blob:')) URL.revokeObjectURL(src);
    }
  }

  function savedRow(card, map) {
    if (card.section !== 'artist') return;
    const original = card.from || card.id || '';
    return map.get(original.startsWith('korean:V5:') ? original.slice('korean:V5:'.length)
      : String(card.prompt || '').replace(/^artist:\s*/i,'').trim());
  }

  async function open(initial=null, back=null) {
    openScreen('看图找画师', back, true);
    const rev = screenRevision;
    body.append(node('p','resource-note','正在读取韩国主库的画风索引…'));
    let lib;
    try { lib = await loadLibrary(); }
    catch {
      if (screenRevision !== rev) return;
      body.replaceChildren(node('p','resource-note','画风索引和画师目录未能一起加载，请重试或更新应用。'),
        button('重试','soft',()=>open(initial,back)));
      return;
    }
    if (screenRevision !== rev) return;
    const seed = initial && savedRow(initial,lib.map);
    const seen = new Set(), history = [];
    let refs = seed ? [seed] : [], mode = 'all', round, view;
    if (seed) seen.add(seed.name);
    const fmt = n => number.format(n);
    const indexOf = row => refs.indexOf(row);
    const tags = () => refs.filter(r=>r.card).map(r=>'artist:'+artistChainEscapeCommas(r.name)).join(', ');
    function toggle(row) {
      if (indexOf(row) >= 0) refs = refs.filter(item=>item!==row);
      else {
        if (refs.length >= 3) { toast('最多选 3 张，点参考小图可移除'); return false; }
        refs = [...refs,row];
      }
      sync();
      return true;
    }
    async function upload() {
      if (refs.length>=3) return toast('先移除一张参考图');
      const current = screenRevision;
      try {
        const item = await reference(lib.norm);
        if (item && screenRevision === current) toggle(item);
      } catch {
        if (screenRevision === current) toast('无法读取参考图，请换一张 PNG、JPEG 或 WebP 图片');
      }
    }
    function next(use=refs, first=false) {
      if (round) {
        history.push({round,refs,mode});
        if (history.length>40) history.shift();
      }
      refs = use;
      const list = first && !refs.length ? lib.starts.map(item=>({item,kind:'start'}))
        : StyleFinder.suggest(lib.rows.filter(r=>!seen.has(r.name)), refs, mode);
      for (const entry of list) seen.add(entry.item.name);
      round = {list, mode, refs, n:(round?.n||0)+1};
      display();
    }
    function prior() {
      if (!history.length) return;
      ({ round,refs,mode } = history.pop());
      display();
    }
    function reset() {
      seen.clear(); history.length=0; round=null;
      next([]);
    }
    function detail(row, returnTo) {
      openScreen(row.name,returnTo);
      const big = button('查看完整画师资料','sd-full',()=>showCard(row.card,0,()=>detail(row,returnTo)));
      big.replaceChildren();
      big.setAttribute('aria-label','查看完整画师资料');
      photo(big,row,true);
      const traits = node('div','badges');
      for (const name of StyleFinder.traits(row.f)) traits.append(node('span','badge',name));
      const selected = indexOf(row)>=0;
      const controls = node('div','sd-tools');
      controls.append(favoriteControl(row.card), action('复制标签',()=>copy('artist:'+artistChainEscapeCommas(row.name)),'copy'),
        action('画师详情',()=>showCard(row.card,0,()=>detail(row,returnTo))));
      body.append(big,traits,node('div','prompt',row.card.prompt),controls,
        node('p','resource-note',row.card.source+' · bequiet / baqu2213 · 仅按此样图估算'));
      actions.append(button(selected?'取消参考':'选作参考','soft',()=>{ if (toggle(row)) returnTo(); }),
        button('只按这张找相似','primary',()=>next([row])));
    }
    function tile(entry, fromSaved=false) {
      const row = entry.item;
      const card = node('article','sd-tile');
      const pick = button('','sd-art',()=>toggle(row));
      photo(pick,row);
      const flag = node('span','sd-flag');
      const zoom = button('查看 '+row.name,'sd-zoom',()=>detail(row,fromSaved?favorites:display),'expand');
      const label = node('span','sd-caption',row.name);
      label.title = row.name;
      card.append(pick,flag,label,favoriteControl(row.card,true),zoom);
      card.update = () => {
        const pos = indexOf(row);
        card.classList.toggle('sd-selected',pos!==-1);
        pick.setAttribute('aria-pressed',String(pos!==-1));
        pick.setAttribute('aria-label',(pos!==-1?'取消参考 ':'选作参考 ')+row.name);
        if (pos>=0) flag.textContent = '✓ '+(pos+1);
        else if (entry.kind==='new' && round.refs.length) flag.textContent = '探索';
        else if (entry.kind==='near' && round.refs.length>1 && round.refs.every((r,i)=>refs[i]===r))
          flag.textContent = '像图 '+(entry.ref+1);
        else flag.textContent = '';
      };
      card.update();
      return card;
    }
    function favorites() {
      openScreen('从收藏选参考',display);
      const rows = [...new Set(state.personal.map(c=>savedRow(c,lib.map)).filter(Boolean))];
      body.append(node('p','resource-note',rows.length ? '仅显示在韩国主库能匹配的收藏，点图选择或取消。' : '还没有匹配韩国主库的收藏。点样图上的爱心即可收藏到「我的词库」。'));
      const grid = node('div','sd-grid sd-saved');
      let offset=0;
      const more = action('查看更多',append);
      function append() {
        for(const item of rows.slice(offset,offset+24)) grid.append(tile({item},true));
        offset+=24;
        more.hidden = offset>=rows.length;
      }
      append();
      body.append(grid,more);
      actions.append(button('完成选择','primary',display));
    }
    function sync() {
      for (const card of body.querySelectorAll('.sd-tile')) card.update();
      if (!view?.root.isConnected) return;
      const {strip,num,clear,find,different,focus,copyTags,send} = view;
      const same = mode===round.mode && refs.length===round.refs.length && refs.every((r,i)=>round.refs[i]===r);
      const empty = !round.list.length;
      num.textContent = '参考画风  '+refs.length+' / 3';
      clear.disabled = !refs.length;
      different.hidden = empty || (!refs.length && !round.refs.length);
      find.replaceChildren(icon(refs.length?'mark':'shuffle'),empty?'重新浏览':refs.length?(same?'再找相似':'找相似画风'):'换一批画师');
      strip.replaceChildren();
      for (let i=0;i<3;i++) {
        const row = refs[i];
        if (!row) { strip.append(button('添加本机参考图','sd-ref sd-empty',upload,'plus')); continue; }
        const small = button('','sd-ref',()=>toggle(row));
        small.setAttribute('aria-label','移除参考 '+(i+1));
        photo(small,row);
        small.append(node('span','sd-remove','×'));
        strip.append(small);
      }
      for (const b of focus.children) b.setAttribute('aria-pressed',String(mode===b.dataset.mode));
      copyTags.disabled = send.disabled = !refs.some(r=>r.card);
    }
    function display() {
      openScreen('看图找画师',back,true);
      screen.classList.add('finding-artists');
      const root = node('div','sd-layout'), left = node('section','sd-results');
      const heading = node('div','sd-heading');
      const similar = round.refs.length>0;
      const title = node('h2','',similar?'相近的画风':'挑几张喜欢的画风');
      const prev = action('上一批',prior,'back');
      prev.disabled = !history.length;
      const different = action('换方向',()=>next([]),'shuffle');
      heading.append(title,prev,different);
      const extra = round.list.filter(r=>r.kind==='new').length;
      const msg = similar ? modes[round.mode]+'匹配'+(extra?' · '+extra+' 位探索新方向':'') : '点图选 1–3 张，点爱心收藏';
      const hint = node('p','sd-hint','第 '+round.n+' 批 · '+msg);
      hint.setAttribute('role','status');
      const grid = node('div','sd-grid');
      for (const entry of round.list) grid.append(tile(entry));
      if (!round.list.length) grid.append(node('p','sd-end','已浏览完本次可推荐的画师，重新浏览会保留收藏。'));
      left.append(heading,hint,grid);
      const right = node('section','sd-panel'), head = node('div','sd-heading');
      const num = node('b'), clear = action('清空',()=>{ refs=[]; sync(); });
      head.append(num,node('span','sd-progress','已看 '+fmt(seen.size)+' / '+fmt(lib.rows.length)),clear);
      const focus = node('div','sd-modes');
      focus.setAttribute('aria-label','更看重什么');
      for (const [key,label] of Object.entries(modes)) {
        const b = action(label,()=>{mode=key;sync();}); b.dataset.mode=key; focus.append(b);
      }
      const strip = node('div','sd-refs');
      const find = action('',()=>round.list.length?next():reset(),null,'primary sd-go');
      const tools = node('div','sd-tools');
      const copyTags = action('复制画师串',()=>copy(tags()),'copy');
      const send = action('加入工作台',()=>PocketApp.chain.openArtistChainWorkbench({
        back:display, defaultModel:'V5', initialArtists:refs.filter(r=>r.card).map(r=>r.card)
      }),'chain');
      tools.append(action('用自己的图',upload,'image'),action('从收藏选',favorites,'heart'),copyTags,send);
      right.append(head,strip,focus,find,tools,node('p','sd-note',
        '韩国主库 · V5。选多张会分开找相似，另留两个位置探索。点击参考小图可移除。自选图片仅在本机分析，复制和加入工作台只使用已选画师。'));
      root.append(left,right); body.append(root);
      view = {root,strip,num,clear,find,different,focus,copyTags,send};
      sync();
    }
    next(refs,true);
    if (initial && !seed) toast('当前画师未匹配到主库，先试试其他图片');
  }
  return Object.freeze({ open });
})();
