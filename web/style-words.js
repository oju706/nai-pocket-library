'use strict';

// Positive modifiers only. Canonical English strings are kept separate from the UI labels.
// Official tag groups and automatic presets: https://docs.novelai.net/en/image/tags/
// https://docs.novelai.net/en/image/qualitytags/ . Other labels are empirical, not recommended defaults.
window.PocketApp.styleWords = (() => {
  const sections = [
    ['质量', '先试一个。低质量、最低质量用于减弱效果或负向对照，请按用途选择。', [
      ['best quality','最佳质量'],['amazing quality','极佳质量'],['great quality','高质量'],['normal quality','普通质量']
    ]],
    ['审美', 'V5 标准预设已经包含前两项。不美观类词请按需试验。', [
      ['very aesthetic','高美感'],['masterpiece','杰作'],['top aesthetic','顶级美感'],['aesthetic','美感']
    ]],
    ['复杂度', 'V5 专用。复杂度控制简繁，四档单选，再点一次取消。', [
      ['low complexity','低'],['medium complexity','中'],['high complexity','高'],['ultra complexity','极高']
    ]],
    ['年代', '按年代尝试画风。一次选一个，方便对照。', [
      ['year 2026','2026 年'],['year 2025','2025 年'],['year 2024','2024 年'],['year 2023','2023 年'],
      ['year 2020','2020 年'],['year 2010','2010 年'],['year 2000','2000 年'],['year 1990','1990 年']
    ]],
    ['线条', '社区用法。线条粗细、干净程度和有无线稿可以分开试。', [
      ['clean lineart','干净线稿'],['delicate lineart','细腻线稿'],['thin lines','细线'],['thick outlines','粗轮廓'],
      ['rough lines','粗糙线条'],['sketch','草图'],['no lineart','无描线'],['fine lineart','精细线稿']
    ]],
    ['上色', '社区用法。先选一种媒介，再调整颜色或光影。', [
      ['cel shading','赛璐璐上色'],['flat color','平涂'],['detailed shading','细致明暗'],['watercolors','水彩'],
      ['oil painting (medium)','油画媒介'],['digital illustration','数字插画'],['novel illustration','小说插画'],['clean illustration','简洁插画']
    ]],
    ['配色', '社区用法。对比度、饱和度和用色风格可单独试。', [
      ['pastel colors','柔和淡彩'],['vibrant colors','鲜明色彩'],['monochrome','单色'],['high contrast','高对比'],
      ['low contrast','低对比'],['balanced contrast','均衡对比']
    ]],
    ['光影', '社区用法。选择光线和镜头效果，效果随画师与场景而变。', [
      ['soft lighting','柔光'],['cinematic lighting','电影感布光'],['volumetric lighting','体积光'],['dim lighting','昏暗光线'],
      ['natural lighting','自然光'],['soft bloom','柔和辉光'],['light particles','光粒子'],['bokeh','焦外光斑'],
      ['depth of field','景深'],['film grain','胶片颗粒']
    ]],
    ['细节', '社区用法。指明想细化的位置，减少对整张图的干扰。', [
      ['detailed eyes','眼睛细节'],['detailed hair','头发细节'],['detailed costume','服饰细节'],['detailed background','背景细节'],
      ['detailed skin texture','皮肤纹理'],['ultra detailed','丰富细节'],['depthness','纵深感试验'],['best illustration','插画完成度试验']
    ]],
    ['输出', '社区用法。分辨率词不改输出像素。有对白、标题或招牌时慎用 no text。', [
      ['highres','高分辨率感'],['absurdres','超高分辨率感'],['incredibly absurdres','极高分辨率感'],['no text','不画文字']
    ]]
  ];
  const terms = new Map();
  const hf = window.PocketApp.hf;
  const known = new Set(sections.flatMap(([, ,list])=>list.map(([tag])=>tag)));
  for (const [group,words] of Object.entries(hf.groups)) {
    const help = group === '瑕疵' ? '以下为失真或压缩效果，用作反向对照时请放入负向栏。'
      : '来自韩国 NAIA 标签对照。点词添加，点「对照」查看不同倍率。';
    const existing=sections.find(([name])=>name===group);
    const extra=words.filter(([tag])=>!known.has(tag));
    if (existing) existing[2].push(...extra);
    else sections.push([group,help,extra]);
  }
  const exclusive = new Set(['复杂度','年代']);
  const tail = new Set(['质量','审美','输出']);
  for (const [group,, list] of sections) for (const [tag,label] of list) terms.set(tag,{group,tag,label});
  const recipes = [
    ['清爽动画',['clean lineart','cel shading','vibrant colors']],
    ['淡彩柔光',['delicate lineart','pastel colors','soft lighting']],
    ['电影光影',['cinematic lighting','depth of field','film grain']],
    ['黑白速写',['sketch','monochrome','rough lines']],
    ['精细插画',['fine lineart','detailed shading','detailed background']],
    ['简洁平涂',['flat color','clean illustration','low contrast']]
  ];
  const auto = {
    V5: [
      ['manual','手动选择',[]],
      ['standard','官网标准',['very aesthetic','masterpiece','no text']],
      ['light','官网轻量',['very aesthetic','amazing quality','no text']]
    ],
    'V4.5': [
      ['manual','手动选择',[]],
      ['full','官网 Full 已开',['location','very aesthetic','masterpiece','no text']],
      ['curated','官网精选已开',['location','masterpiece','no text']]
    ]
  };
  const canonical = s => String(s).trim().toLowerCase().replace(/[_\s]+/g,' ');
  function normalize(value,model) {
    const mode = auto[model].find(([key])=>key===value?.preset) || auto[model][0];
    let tags = [];
    for (const raw of (Array.isArray(value?.tags) ? value.tags.slice(0,terms.size) : [])) {
      if (typeof raw!=='string') continue;
      const tag=canonical(raw), word=terms.get(tag);
      if (!word || tags.includes(tag) || (word.group==='复杂度' && model!=='V5')) continue;
      if (exclusive.has(word.group)) tags=tags.filter(t=>terms.get(t).group!==word.group);
      tags.push(tag);
    }
    return {tags,preset:mode[0]};
  }
  function active(value,model,existing='') {
    const {tags,preset}=normalize(value,model);
    const suppressed=new Set(auto[model].find(([key])=>key===preset)[2]);
    if (existing) for (const part of existing.split(/[,，\n]/)) {
      const term=canonical(part.replace(/(?:^|\s)[+-]?(?:\d+\.?\d*|\.\d+)\s*::/g,'').replace(/::|[{}\[\]]/g,''));
      suppressed.add(term);
      const group=terms.get(term)?.group;
      if(exclusive.has(group)) for(const tag of tags) if(terms.get(tag).group===group) suppressed.add(tag);
    }
    return tags.filter(tag=>!suppressed.has(tag))
      .sort((a,b)=>Number(tail.has(terms.get(a).group))-Number(tail.has(terms.get(b).group)));
  }
  function combine(artists,value,model,character='') {
    const subject=String(character || '').trim();
    const words=active(value,model,subject);
    return [artists,subject,...words].filter(Boolean).join(', ');
  }

  function panel({current,change,artists,focusWord=''}) {
    const box=node('details','chain-extra sw-box');
    const title=node('summary');
    const chosen=node('div','sw-chosen'), filters=node('div','sw-filters'), categories=node('div','sw-groups');
    const search=node('input'); search.type='search';search.placeholder='搜中文或英文，如 柔光、lineart';search.setAttribute('aria-label','搜索画风质量词');
    const preset=node('select');preset.setAttribute('aria-label','跳过官网自动追加的词');
    const tip=node('p','sw-note'), help=node('p','sw-note'), results=node('div','sw-results');
    const nav=node('div','sw-actions');
    const copyWords=button('只复制词','soft compact',()=>{const s=current();copy(active(s.words,s.model).join(', '))});
    const copyArtists=button('只复制画师','soft compact',()=>copy(artists()));
    const clear=button('清空选词','text-button',()=>write({tags:[]}));
    filters.append(search,preset); nav.append(copyArtists,copyWords,clear);
    const compare=node('div','hf-inline');
    const groupPick=node('select','sw-more');
    groupPick.setAttribute('aria-label','全部画风分类');
    const categoryRow=node('div','sw-category-row');
    categoryRow.append(categories,groupPick);
    box.append(title,filters,tip,chosen,categoryRow,help,results,nav,compare);
    let group='搭配',lastModel='',lastCopy=null;
    function pickGroup(name){
      group=name;search.value='';compare.replaceChildren();render();results.scrollTop=0;
    }
    groupPick.addEventListener('change',()=>pickGroup(groupPick.value));
    function inspect(tag){
      const content=node('div','hf-study hf-compare');
      compare.replaceChildren(button('收起对照','soft compact',()=>compare.replaceChildren()),content);
      hf.compareInline(content,tag,t=>{
        const s=current(), selected=normalize(s.words,s.model).tags;
        if(!selected.includes(t))toggle(t);
        toast('已在当前草稿中选用 '+t);
      });
      compare.scrollIntoView({block:'nearest'});
    }
    function write(patch) {
      const s=current();
      change(normalize({...s.words,...patch},s.model));
    }
    function toggle(tag) {
      const s=current(), {tags}=normalize(s.words,s.model);
      write({tags:tags.includes(tag)?tags.filter(t=>t!==tag):[...tags,tag]});
    }
    function render() {
      const s=current(), model=s.model, {tags,preset:key}=normalize(s.words,model);
      if(model!==lastModel) {
        preset.replaceChildren(...auto[model].map(([value,name])=>{
          const opt=node('option','',name); opt.value=value; return opt;
        }));
        lastModel=model;
        if(group==='复杂度' && model!=='V5') group='搭配';
      }
      if (lastCopy!==s.id) {
        lastCopy=s.id;search.value=focusWord;focusWord='';compare.replaceChildren();
      }
      preset.value=key;
      const enabled=active(s.words,model);
      const ignored=tags.filter(t=>!enabled.includes(t));
      title.textContent='画风与质量词'+(tags.length?'  ·  输出 '+enabled.length+' 词':'  ·  点选添加');
      tip.textContent=key==='manual'
        ? '默认不加词。官网已开自动质量词时，选择对应预设可跳过重复项。'
        : '只过滤重复词，不改变官网设置。'+(ignored.length?'已跳过 '+ignored.join(', ')+'。':'');
      chosen.replaceChildren(...tags.map(tag=>{
        const b=button((ignored.includes(tag)?'跳过 · ':'')+terms.get(tag).label+' ×','sw-choice',()=>toggle(tag));
        b.setAttribute('aria-label','移除 '+tag);b.title=tag;b.classList.toggle('sw-skip',ignored.includes(tag));return b;
      }));
      const q=canonical(search.value);
      const all=sections.filter(([name])=>model==='V5'||name!=='复杂度');
      const names=['搭配',...all.map(x=>x[0])];
      groupPick.replaceChildren(...names.map(name=>{
        const option=node('option','',name==='搭配'?'全部分类 · 搭配':name);
        option.value=name;return option;
      }));
      groupPick.value=group;
      categories.replaceChildren(...names.filter(name=>['搭配','质量','审美','复杂度','线条','上色','光影','流派','配色','镜头',group].includes(name)).map(name=>{
        const b=button(name,'sw-tab',()=>pickGroup(name));
        b.setAttribute('aria-pressed',String(!q&&group===name));return b;
      }));
      results.replaceChildren();
      if(!q&&group==='搭配') {
        help.textContent='点一组追加三个词，保留原画师与倍率。可在上方逐个移除。';
        for(const [label,set] of recipes) {
          const on=set.every(t=>tags.includes(t));
          const b=button(label,'sw-option',()=>{if(!on)write({tags:[...tags,...set]})});
          b.append(node('small','',set.map(t=>terms.get(t).label).join(' · ')));
          b.disabled=on;b.setAttribute('aria-pressed',String(on));results.append(b);
        }
      } else {
        help.textContent=q?'搜索范围为当前模型的全部画风词。':all.find(([name])=>name===group)[1];
        for (const [tag,w] of terms){
          if (w.group==='复杂度'&&model!=='V5')continue;
          if (q ? !canonical(w.label+' '+w.group+' '+tag).includes(q) : w.group!==group) continue;
          const b=button(w.label,'sw-option',()=>toggle(tag));
          b.append(node('small','',tag));b.dataset.word=tag;
          b.setAttribute('aria-pressed',String(tags.includes(tag)));
          const item=node('div','sw-row');
          item.append(b);
          if(hf.labels.has(tag)&&(window.Pocket||desktopApp)){
            const test=button('对照','sw-study',()=>inspect(tag));
            test.setAttribute('aria-label','查看 '+tag+' 对照');item.append(test);
          }
          results.append(item);
        }
        if(!results.childElementCount)results.append(node('span','sw-note','未找到匹配词，换个关键词试试。'));
      }
      clear.disabled=!tags.length;copyWords.disabled=!enabled.length;copyArtists.disabled=!artists();
    }
    function update(){
      if (box.open) render();
      else{
        const s=current(),n=active(s.words,s.model).length;
        title.textContent='画风与质量词'+(n?'  ·  输出 '+n+' 词':'  ·  点选添加');
      }
    }
    box.addEventListener('toggle',update);
    search.addEventListener('input',()=>{compare.replaceChildren();render();results.scrollTop=0});
    preset.addEventListener('change',()=>write({preset:preset.value}));
    return {box,update};
  }
  return Object.freeze({ normalize,active,combine,panel });
})();
