'use strict';

// These bilingual labels describe the original NAIA A/B index. Artwork stays at the authors' HF revisions.
window.PocketApp.hf = (() => {
  const groups = {
    "质量": [
      ["best quality","最佳质量"],
      ["amazing quality","极佳质量"],
      ["great quality","高质量"],
      ["normal quality","普通质量"],
      ["bad quality","低质量"],
      ["worst quality","最低质量"]
    ],
    "审美": [
      ["masterpiece","杰作"],
      ["top aesthetic","顶级美感"],
      ["very aesthetic","高美感"],
      ["aesthetic","美感"],
      ["displeasing","不美观"],
      ["very displeasing","很不美观"]
    ],
    "复杂度": [
      ["low complexity","低"],
      ["medium complexity","中"],
      ["high complexity","高"],
      ["ultra complexity","极高"]
    ],
    "细节": [
      ["depthness","纵深感"]
    ],
    "年代": [
      ["year 2026","2026年"],
      ["year 2025","2025年"],
      ["year 2024","2024年"],
      ["year 2023","2023年"],
      ["year 2022","2022年"],
      ["year 2021","2021年"],
      ["year 2020","2020年"],
      ["year 2019","2019年"],
      ["year 2018","2018年"],
      ["year 2017","2017年"],
      ["year 2016","2016年"],
      ["year 2015","2015年"],
      ["year 2014","2014年"]
    ],
    "类型": [
      ["meta:novel era","新时代"],
      ["meta:golden era","黄金时代"],
      ["visual novel art","视觉小说插画"],
      ["visual novel bg","视觉小说背景"],
      ["visual novel cg","视觉小说事件图"],
      ["visual novel chibi","视觉小说Q版"],
      ["visual novel sprite","视觉小说立绘"],
      ["character image","角色图"],
      ["location","场景"],
      ["artist collaboration","多画师合作"],
      ["fur dataset","兽人数据集"],
      ["background dataset","背景数据集"],
      ["ai-assisted","AI辅助"],
      ["ai-generated","AI生成"],
      ["nai diffusion","NAI扩散"],
      ["stable diffusion","StableDiffusion"]
    ],
    "复古": [
      ["1930s (style)","1930年代"],
      ["1960s (style)","1960年代"],
      ["1970s (style)","1970年代"],
      ["1980s (style)","1980年代"],
      ["1990s (style)","1990年代"],
      ["2000s (style)","2000年代"],
      ["retro artstyle","复古画风"],
      ["faux retro artstyle","仿复古"],
      ["heisei retro","平成怀旧"],
      ["1950s (style)","1950年代"],
      ["1920s (style)","1920年代"],
      ["y2k (graphic design)","千禧设计"]
    ],
    "画材": [
      ["acrylic gouache (medium)","丙烯水粉"],
      ["acrylic paint (medium)","丙烯颜料"],
      ["airbrush (medium)","喷笔"],
      ["ballpoint pen (medium)","圆珠笔"],
      ["brush (medium)","画笔"],
      ["calligraphy brush (medium)","书法毛笔"],
      ["canvas (medium)","画布"],
      ["charcoal (medium)","木炭"],
      ["color ink (medium)","彩色墨水"],
      ["colored pencil (medium)","彩铅"],
      ["coupy pencil (medium)","酷比彩铅"],
      ["crayon (medium)","蜡笔"],
      ["engraving (medium)","版画"],
      ["gouache (medium)","水粉"],
      ["graphite (medium)","石墨"],
      ["ink (medium)","墨水"],
      ["marker (medium)","马克笔"],
      ["millipen (medium)","针管笔"],
      ["nib pen (medium)","蘸水笔"],
      ["oil painting (medium)","油画"],
      ["painting (medium)","绘画"],
      ["pastel (medium)","粉彩"],
      ["pen (medium)","钢笔"],
      ["watercolor (medium)","水彩"],
      ["watercolor pencil (medium)","水彩铅笔"],
      ["whiteboard (medium)","白板"],
      ["kirigami (medium)","切纸"],
      ["charm (medium)","挂件"],
      ["chalk (medium)","粉笔"],
      ["fudepen (medium)","软笔"]
    ],
    "媒介": [
      ["blueprint (medium)","蓝图"],
      ["collage (medium)","拼贴"],
      ["lego (medium)","乐高"],
      ["paper cutout (medium)","剪纸"],
      ["papercraft (medium)","纸艺"],
      ["mixed media","混合媒介"],
      ["photo (medium)","摄影"],
      ["traditional media","传统媒介"],
      ["faux traditional media","仿手绘"],
      ["unconventional media","非传统媒介"]
    ],
    "软件": [
      ["aseprite (medium)","Aseprite像素画"],
      ["flipnote studio (medium)","翻页笔记"],
      ["microsoft paint (medium)","微软画图"],
      ["picrew (medium)","Picrew捏人"],
      ["paint chat (medium)","绘图聊天室"],
      ["wigglypaint (medium)","WigglyPaint抖动绘画"],
      ["dotpict (medium)","Dotpict像素画"],
      ["nekopaint (medium)","NekoPaint"],
      ["drawpile (medium)","Drawpile协同绘画"],
      ["opencanvas (medium)","OpenCanvas"]
    ],
    "周边": [
      ["card (medium)","卡片"],
      ["dakimakura (medium)","抱枕"],
      ["sticker (medium)","贴纸"],
      ["calendar (medium)","日历"],
      ["tarot (medium)","塔罗牌"],
      ["poster (medium)","海报"],
      ["figure (medium)","手办"],
      ["movie poster (medium)","电影海报"],
      ["mousepad (medium)","鼠标垫"],
      ["playing card (medium)","扑克牌"],
      ["masking tape (medium)","纸胶带"],
      ["acrylic stand (medium)","亚克力立牌"],
      ["food art (medium)","食物艺术"],
      ["phonecard (medium)","电话卡"],
      ["clear file (medium)","透明文件夹"],
      ["map (medium)","地图"],
      ["postage stamp (medium)","邮票"],
      ["model kit (medium)","拼装模型"],
      ["print (medium)","印刷品"],
      ["halftone dot (medium)","网点印刷"],
      ["doll (medium)","玩偶"],
      ["shitajiki (medium)","垫板"],
      ["clay (medium)","黏土"],
      ["tapestry (medium)","挂画"],
      ["uchiwa (medium)","团扇"],
      ["latte art (medium)","咖啡拉花"],
      ["sticker sheet (medium)","贴纸页"],
      ["postcard (medium)","明信片"],
      ["diorama (medium)","微缩景观"],
      ["garage kit (medium)","树脂模型"],
      ["amigurumi (medium)","钩织玩偶"],
      ["id card (medium)","证件卡"]
    ],
    "三维": [
      ["3d","三维渲染"],
      ["blender (medium)","Blender"],
      ["cinema 4d (medium)","Cinema4D"],
      ["custom maid 3d 2","定制女仆3D2"],
      ["daz studio (medium)","DAZ工作室"],
      ["garry's mod (medium)","盖瑞模组"],
      ["koikatsu (medium)","恋活"],
      ["maya (medium)","Maya"],
      ["mikumikudance (medium)","MMD动画"],
      ["source filmmaker (medium)","起源电影制作器"],
      ["unreal engine (medium)","虚幻引擎"],
      ["vrchat (medium)","VRChat"],
      ["xnalara (medium)","XNALara"],
      ["zbrush (medium)","ZBrush"],
      ["autodesk 3ds max (medium)","3dsMax"],
      ["unity (medium)","Unity引擎"],
      ["marmoset toolbag (medium)","Marmoset渲染"],
      ["goo engine (medium)","Goo引擎"],
      ["keyshot (medium)","KeyShot"],
      ["modo (medium)","Modo"],
      ["blockbench (medium)","Blockbench方块模型"],
      ["gacha life (medium)","扭蛋人生"],
      ["3d background","三维背景"],
      ["live2d","Live2D"],
      ["game model","游戏模型"]
    ],
    "流派": [
      ["abstract","抽象"],
      ["art deco","装饰艺术"],
      ["art nouveau","新艺术运动"],
      ["cel rendering","赛璐璐渲染"],
      ["cel shading","赛璐璐上色"],
      ["chiaroscuro","明暗对照"],
      ["chinese paper-cut","中国剪纸"],
      ["cubism","立体主义"],
      ["dunhuang style","敦煌风"],
      ["egyptian art","埃及艺术"],
      ["frutiger aero","水晶拟物"],
      ["impressionism","印象派"],
      ["impasto","厚涂"],
      ["ink wash painting","水墨"],
      ["ligne claire","清线画风"],
      ["low poly","低多边形"],
      ["minimalism","极简主义"],
      ["nihonga","日本画"],
      ["painterly","绘画感"],
      ["photorealistic","照片级写实"],
      ["pinup (style)","海报女郎风"],
      ["pixel art","像素画"],
      ["pop art","波普艺术"],
      ["psychedelic","迷幻"],
      ["realistic","写实"],
      ["sprite art","游戏精灵图"],
      ["sumi-e","墨绘"],
      ["surreal","超现实"],
      ["ukiyo-e","浮世绘"],
      ["vaporwave","蒸汽波"],
      ["isometric","等距视角"],
      ["style parody","风格戏仿"],
      ["fine art parody","名画戏仿"],
      ["art shift","画风突变"],
      ["frutiger metro","都市矢量风"],
      ["rococo movement","洛可可"],
      ["greek painting style","希腊绘画"],
      ["alternate art style","其他画风"],
      ["soviet cartoon","苏联动画"],
      ["noir","黑色电影"],
      ["manga style","漫画画风"]
    ],
    "线条": [
      ["blending","混色"],
      ["brush stroke","笔触"],
      ["child's drawing","儿童画"],
      ["colored lineart","彩色线稿"],
      ["crosshatching","交叉排线"],
      ["flat color","平涂"],
      ["halftone","半调网点"],
      ["hatching (texture)","排线纹理"],
      ["lineart","线稿"],
      ["no lineart","无描线"],
      ["oekaki","涂鸦"],
      ["ornate","华丽装饰"],
      ["outline","轮廓线"],
      ["scribble","乱涂"],
      ["screentones","网点纸"],
      ["silhouette","剪影"],
      ["sketch","草图"],
      ["stippling (texture)","点描"],
      ["thick lineart","粗线稿"],
      ["thick outlines","粗轮廓"],
      ["linear hatching","平行排线"],
      ["black outline","黑色轮廓"],
      ["tegaki","手绘"],
      ["ben-day dots","本戴网点"],
      ["mob face","路人脸"],
      ["calligraphy","书法"],
      ["grey outline","灰色轮廓"],
      ["color trace","彩色描边"],
      ["cartoonized","卡通化"],
      ["stick figure","火柴人"],
      ["glitch art","故障艺术"],
      ["ascii art","字符画"],
      ["halftone outline","网点外轮廓"],
      ["mosaic art","马赛克艺术"],
      ["voxel art","体素艺术"],
      ["white outline","白色轮廓"],
      ["red outline","红色轮廓"]
    ],
    "造型": [
      ["chibi","Q版"],
      ["deformed","变形"],
      ["anime coloring","动画上色"],
      ["animification","动画化"],
      ["unfinished","未完成"],
      ["official style","官方风格"],
      ["screenshot redraw","截图重绘"]
    ],
    "上色": [
      ["realistic shading","写实明暗"],
      ["detailed shading","细致明暗"],
      ["shaded sketch","明暗素描"],
      ["inked","墨线描绘"],
      ["perspective-incorrect texturing","错位透视纹理"],
      ["painted background","手绘背景"],
      ["textured background","纹理背景"],
      ["silhouette background","剪影背景"]
    ],
    "配色": [
      ["analogous colors","邻近色"],
      ["colorful","多彩"],
      ["contrast","对比"],
      ["cool colored","冷色调"],
      ["greyscale","灰阶"],
      ["high contrast","高对比"],
      ["inverted colors","反色"],
      ["limited palette","限定色板"],
      ["monochrome","单色"],
      ["muted color","低饱和色"],
      ["negative","负片"],
      ["neon palette","霓虹配色"],
      ["pale color","浅色"],
      ["partially colored","局部上色"],
      ["pastel colors","柔和淡彩"],
      ["saturated","高饱和"],
      ["sepia","棕褐色"],
      ["spot color","局部点色"],
      ["warm colored","暖色调"]
    ],
    "色系": [
      ["black theme","黑色主题"],
      ["grey theme","灰色主题"],
      ["white theme","白色主题"],
      ["blue theme","蓝色主题"],
      ["pink theme","粉色主题"],
      ["red theme","红色主题"],
      ["purple theme","紫色主题"],
      ["green theme","绿色主题"],
      ["yellow theme","黄色主题"],
      ["orange theme","橙色主题"],
      ["brown theme","棕色主题"],
      ["aqua theme","水蓝主题"],
      ["split theme","分区配色"],
      ["muted colors","低饱和色组"],
      ["pale colors","浅色组"],
      ["warm colors","暖色组"],
      ["cool colors","冷色组"],
      ["greyscale with colored background","灰阶配彩色背景"],
      ["rainbow gradient","彩虹渐变"],
      ["multiple monochrome","多组单色"],
      ["monochrome background","单色背景"],
      ["complementary colors","互补色"],
      ["iridescent","虹彩"],
      ["imageboard colors","图站配色"],
      ["palette swap","调换色板"],
      ["gradient","渐变"],
      ["natural colors","自然色彩"],
      ["low contrast","低对比"]
    ],
    "光影": [
      ["backlighting","逆光"],
      ["sidelighting","侧光"],
      ["spotlight","聚光灯"],
      ["shade","背阴"],
      ["shadow","阴影"],
      ["colored shadow","彩色阴影"],
      ["dim lighting","昏暗光线"],
      ["complex lighting","复杂布光"],
      ["warm lighting","暖光"],
      ["realistic lighting","写实光照"],
      ["rim light","轮廓光"],
      ["cast shadow","投影"],
      ["dramatic lighting","戏剧光"],
      ["blacklight","黑光"],
      ["soft lighting","柔光"],
      ["bisexual lighting","蓝紫粉光"]
    ],
    "版式": [
      ["anime screenshot","动画截图"],
      ["concept art","概念设计"],
      ["cosplay photo","角色扮演照片"],
      ["game cg","游戏CG"],
      ["game screenshot","游戏截图"],
      ["key visual","主视觉"],
      ["novel illustration","小说插画"],
      ["official art","官方插画"],
      ["production art","制作设定图"],
      ["vector art","矢量插画"],
      ["vector trace","矢量描摹"],
      ["game asset","游戏素材"],
      ["4koma","四格漫画"],
      ["cover","封面"],
      ["doujin cover","同人封面"],
      ["promotional art","宣传图"],
      ["still life","静物"],
      ["novel cover","小说封面"],
      ["box art","包装盒插画"],
      ["fake photograph","仿照片"],
      ["character cutout","角色抠图"],
      ["fake box art","仿包装盒插画"]
    ],
    "输出": [
      ["absurdres","超高分辨率感"],
      ["absurdly detailed composition","极细致构图"],
      ["highres","高分辨率感"],
      ["incredibly absurdres","极高分辨率感"]
    ],
    "瑕疵": [
      ["lowres","低分辨率感"],
      ["aliasing","锯齿"],
      ["bleed through","透印"],
      ["color banding","色带"],
      ["crease","折痕"],
      ["gif artifacts","GIF压缩痕迹"],
      ["jpeg artifacts","JPEG压缩痕迹"],
      ["scan artifacts","扫描痕迹"],
      ["scan dust","扫描灰尘"]
    ],
    "镜头": [
      ["atmospheric perspective","空气透视"],
      ["colorized","后期上色"],
      ["glitch","故障"],
      ["rotoscoping","转描"],
      ["scanlines","扫描线"],
      ["soft focus","柔焦"],
      ["vhs artifacts","VHS录像痕迹"],
      ["vignetting","暗角"],
      ["afterimage","残像"],
      ["blurry","模糊"],
      ["blurry edges","边缘模糊"],
      ["bokeh","焦外光斑"],
      ["chromatic aberration","色差"],
      ["chromatic aberration abuse","过度色差"],
      ["heavy chromatic aberration","强烈色差"],
      ["depth of field","景深"],
      ["diffraction spikes","星芒"],
      ["distortion","畸变"],
      ["double exposure","双重曝光"],
      ["film grain","胶片颗粒"],
      ["heavy lens flare","强烈镜头光斑"],
      ["lens flare","镜头光斑"],
      ["lens flare abuse","过度光斑"],
      ["motion blur","运动模糊"],
      ["overexposure","过曝"],
      ["bloom","辉光"],
      ["drop shadow","投落阴影"],
      ["glowing","发光"],
      ["haze","薄雾"],
      ["light particles","光粒子"]
    ],
    "纹理": [
      ["anaglyph","红蓝立体"],
      ["color drain","褪色"],
      ["color switch","颜色切换"],
      ["dithering","抖色"],
      ["jaggy lines","锯齿线"],
      ["moire","摩尔纹"],
      ["noise","噪点"],
      ["pixelated","像素化"],
      ["pixels","像素"],
      ["reverse palettes","反转色板"],
      ["dots","圆点"],
      ["egasumi","绘霞"],
      ["halftone texture","半调纹理"],
      ["paper texture","纸张纹理"],
      ["smudge","晕染"],
      ["watercolor effect","水彩效果"]
    ],
    "特效": [
      ["emphasis lines","强调线"],
      ["motion lines","动态线"],
      ["smear frame","动画变形帧"],
      ["speed lines","速度线"],
      ["fading","淡出"],
      ["semi-transparent","半透明"],
      ["bishie sparkle","美型闪光"],
      ["glitter","闪粉"],
      ["sparkle","闪光"],
      ["negative space","留白"],
      ["shiny","光泽"],
      ["canvas texture","画布纹理"],
      ["border","边框"],
      ["white border","白色边框"],
      ["letterboxed","电影黑边"],
      ["glint","闪亮反光"],
      ["light trail","光轨"],
      ["sunburst","放射光"],
      ["split screen","分屏"],
      ["fading border","渐隐边框"],
      ["outer glow","外发光"],
      ["gradient filter","渐变滤镜"],
      ["recursion","递归画面"],
      ["fake transparency","伪透明"],
      ["night vision effect","夜视效果"],
      ["red-eye effect","红眼效果"],
      ["color filter","色彩滤镜"],
      ["dripping contour","滴落轮廓"]
    ]
  };
  const labels=new Map(Object.values(groups).flat());
  const api='/api/hf-study/';
  const authors={
    naia:'https://huggingface.co/baqu2213/PoemForSmallFThings/tree/main/NAIA/2026',
    community:'https://huggingface.co/datasets/okawaritsuika/nai-shared-styles/tree/main?not-for-all-audiences=true'
  };
  const sets={
    weights:['画风对照',430,'baqu2213 · 10 月 26 日 · 共 2,607 张，含两种基准图。'],
    roles:['V5 角色样图',18235,'baqu2213 · 10 月 22 日 · 可搜作品或角色，按原索引复制。'],
    b:['半身',343,'okawaritsuika · V5 Full · 按测试包的生成请求显示参数。'],
    f:['全身',317,'okawaritsuika · V5 Full · 按测试包的生成请求显示参数。'],
    m:['中景全身',317,'okawaritsuika · V5 Full Medium · 按测试包的生成请求显示参数。'],
    dictionary:['词典配图',1093,'okawaritsuika · 10 月 31 日 · 原目录只提供图片编号，尚无对应词条。']
  };
  const clean=s=>String(s).toLowerCase().trim().replace(/[_\s]+/g,' ');
  const sampling=k=>['b','f','m'].includes(k);
  const src=k=>['weights','roles'].includes(k)?authors.naia:authors.community;
  const btn=(name,run)=>button(name,'soft compact',run);
  function toolbar(...items){const b=node('div','tool-actions');b.append(...items);return b}
  async function get(key) {
    const r=await fetch(api+key,{mode:'same-origin'});
    if(!r.ok)throw Error('未能读取资源，请重试。');
    return r.json();
  }
  function photo(id,title,large=false) {
    const frame=node('div','hf-image'+(large?' hf-large':''));
    const load=()=>{
      const img=node('img'),status=node('span','muted','读取中…');
      img.alt=title;img.decoding='async';img.loading=large?'eager':'lazy';
      img.addEventListener('load',()=>status.remove());
      img.addEventListener('error',()=>frame.replaceChildren(btn('重试图片',e=>{e.stopPropagation();load()})));
      frame.replaceChildren(status,img);img.src=api+id;
    };
    load();return frame;
  }
  function comparison(box,entry,add) {
    const [tag,base,tests]=entry;
    const left=node('div','hf-ref'),right=node('div','hf-ref'),pair=node('div','hf-pair');
    const selected=node('div','hf-options'),footer=node('div','tool-actions');
    const addPlain=btn('添加原词',()=>add(tag));
    const title=node('strong','',labels.get(tag)+' · '+tag);
    pair.append(left,right);
    left.append(node('span','muted','基准图'),photo(base,'基准图',true));
    const start=Math.max(0,tests.findIndex(([p,w])=>p==='pos'&&w===1));
    function pick(i) {
      const [place,w,id]=tests[i];
      const where=place==='uc'?'负向':place==='front'?'正向开头':'正向';
      const prompt=w===1?tag:w+'::'+tag+'::';
      right.replaceChildren(node('span','muted',where+' × '+w),photo(id,tag,true));
      [...selected.children].forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)));
      footer.replaceChildren(btn('复制'+where+'写法',()=>copy(prompt)),btn('只复制原词',()=>copy(tag)),addPlain);
      const desc=node('p','hf-syntax',prompt);
      desc.title='只复制英文，正负向位置由你选择';
      footer.prepend(desc);
    }
    tests.forEach(([p,w],i)=>selected.append(btn((p==='uc'?'负向':p==='front'?'开头':'正向')+' '+w,()=>pick(i))));
    box.replaceChildren(title,pair,selected,footer,node('p','muted','作者样图 · 放置位置请按按钮标识选择。添加原词只带入未加权的英文标签。'));
    pick(start);
  }
  async function compareTag(tag,back){
    openScreen('画风效果对照',back,true);
    const rev=screenRevision,box=node('section','hf-study hf-compare');
    body.append(box);actions.append(btn('返回选词',back));
    box.append(node('p','muted','读取对照目录…'));
    try{
      const rows=await get('weights');
      if(rev!==screenRevision)return;
      const entry=rows.find(r=>r[0]===tag);
      if(!entry)throw Error();
      comparison(box,entry,t=>back(t));
    }catch{
      if(rev===screenRevision)box.replaceChildren(btn('重试读取',()=>compareTag(tag,back)));
    }
  }
  function hub(back=null,first='weights'){
    const label='韩国 HF 资源';
    let key=first, rows=[], term='', page=0, visible=false, cols=3;
    const revealed=new Set();
    function open(next=key,scroll=0) {
      const changed=next!==key;
      if(changed){key=next;page=0;term='';visible=false;revealed.clear();rows=[]}
      openScreen(label,back,true);
      const rev=screenRevision;
      const [heading,count,intro]=sets[key];
      const view=node('section','hf-study');
      const tabs=node('div','hf-options');
      for(const [k,[name]] of Object.entries(sets)){
        const b=btn(name,()=>{if(k!==key)open(k)});
        b.setAttribute('aria-pressed',String(k===key));tabs.append(b);
      }
      const search=node('input','hf-search');
      search.type='search';search.placeholder=key==='weights'?'搜中文或英文，例如 水彩、lighting':key==='roles'?'搜英文角色名或作品名':'输入编号'+(sampling(key)?'或原帖号':'');
      search.value=term;search.setAttribute('aria-label','搜索当前资源');
      const status=node('p','muted',heading+' · '+count.toLocaleString('en-US')+' 项 · '+intro);
      const list=node('div','hf-list');
      const tools=toolbar(search);
      view.append(tabs,status,tools);
      body.append(view);
      const gridMode=key!=='weights';
      if(gridMode){
        const expand=btn('展开本组图片',()=>{visible=!visible;revealed.clear();expand.textContent=visible?'折叠本组图片':'展开本组图片';render()});
        expand.textContent=visible?'折叠本组图片':'展开本组图片';
        const grid=btn(cols+' 列',()=>{cols=cols===4?2:cols+1;grid.textContent=cols+' 列';render()});
        tools.append(expand,grid);
        view.append(node('small','muted','图片未分级，默认折叠。可单张展开，或按当前页加载。'));
      }
      view.append(list);
      actions.append(btn('原作者目录',()=>openLink(src(key))),btn('返回',back||closeScreen));
      const pageSize=()=>gridMode?cols*4:18;
      function render(){
        if(rev!==screenRevision)return;
        const q=clean(term);
        const found=!q?rows:rows.filter(r=>clean(key==='weights'?labels.get(r[0])+' '+r[0]:key==='roles'?r[0]:r[0]+' '+(r[4]||'')).includes(q));
        const per=pageSize(), pages=Math.max(1,Math.ceil(found.length/per));
        page=Math.min(page,pages-1);
        const move=i=>{page=i;render();body.scrollTop=0};
        list.replaceChildren(node('small','muted',q?'匹配 '+found.length+' 项':'共 '+found.length+' 项'));
        if(pages>1)list.append(pageJump(page,pages,move));
        const grid=node('div',gridMode?'hf-grid hf-cols-'+cols:'hf-tags');
        list.append(grid);
        const slice=found.slice(page*per,(page+1)*per);
        for(const row of slice){
          const [id,pic]=row;
          const captured=()=>{const y=body.scrollTop;return ()=>open(key,y)};
          if(key==='weights'){
            const tile=node('div','hf-tile');
            const compare=btn(labels.get(id),()=>{
              const restore=captured();
              compareTag(id,t=>typeof t==='string'?openArtistChainWorkbench({initialWord:t,back:restore,defaultModel:'V5'}):restore());
            });
            compare.append(node('small','',id));
            tile.append(compare,btn('复制',()=>copy(id)));
            grid.append(tile);continue;
          }
          const [work,role]=key==='roles'?id.split('::'):['',''];
          const title=role||heading+' #'+id;
          const tile=node('div','hf-tile');
          const box=node('div'),openImage=btn('展开',toggle);
          function shown(){return visible!==revealed.has(id)}
          function toggle(){if(revealed.has(id))revealed.delete(id);else revealed.add(id);paint()}
          function paint(){
            const on=shown();
            openImage.textContent=on?'收起':'展开';
            const big=button('','hf-show',()=>on?showDetail(row,captured()):toggle());
            big.setAttribute('aria-label',(on?'查看 ':'展开 ')+title);
            if(on){
              const frame=photo(pic,title);
              const holder=node('div','hf-holder');
              holder.append(frame,big);big.classList.add('hf-over');
              box.replaceChildren(holder);
            }else{big.textContent='点此看图';box.replaceChildren(big)}
          }
          tile.append(box,node('strong','',title));
          if(work)tile.append(node('small','muted',work));
          const bar=toolbar(openImage);
          if(role)bar.append(btn('复制',()=>copy(role)));
          else if(sampling(key))bar.append(btn('参数',()=>parameters(row,captured())));
          tile.append(bar);paint();grid.append(tile);
        }
        if(!found.length)list.append(node('p','muted','没有匹配项，可换个关键词。'));
        if(pages>1)list.append(pageSteps(page,pages,move));
      }
      search.addEventListener('input',()=>{term=search.value;page=0;render()});
      if(rows.length){render();body.scrollTop=scroll;return}
      list.append(node('p','muted','正在读取本机目录…'));
      get(key).then(data=>{
        if(rev!==screenRevision)return;
        if(!Array.isArray(data)||data.length!==count)throw Error();
        rows=data;render();body.scrollTop=scroll;
      }).catch(()=>{if(rev===screenRevision)list.replaceChildren(btn('重试读取目录',()=>open()))});
    }
    function showDetail(row,restore){
      const [id,pic,original,,post]=row;
      const [work,role]=key==='roles'?id.split('::'):['',''];
      const title=role||sets[key][0]+' #'+id;
      openScreen(title,restore,true);
      const content=node('section','hf-study');
      content.append(photo(original??pic,title,true),node('p','muted',work||sets[key][2]));
      if(role)content.append(toolbar(btn('复制角色',()=>copy(role)),btn('复制作品',()=>copy(work)),
        btn('用此角色试画风',()=>openArtistChainWorkbench({back:restore,defaultModel:'V5',testRole:role}))));
      if(sampling(key)){
        if(post)content.append(btn('查看原帖',()=>openLink('https://arca.live/b/aiart/'+post)));
        actions.append(button('查看提示词与参数','primary',()=>parameters(row,()=>showDetail(row,restore))));
      }
      body.append(content);
      actions.append(btn('返回列表',restore));
    }
    async function parameters(row,restore){
      const [id,,image,request,post]=row;
      const title=sets[key][0]+' #'+id;
      openScreen(title,restore,true);
      const rev=screenRevision;
      body.append(node('p','muted','正在读取该图的生成请求…'));
      try{
        const payload=await get(request);
        if(rev!==screenRevision)return;
        const p=payload.parameters;
        if(!p||typeof payload.input!=='string')throw Error();
        const fields=new Map();
        addPromptField(fields,'Comment',JSON.stringify({...p,prompt:payload.input,model:payload.model}));
        addPromptField(fields,'Source',payload.model);
        const data=summarizeNovelAiFields(fields,'HF 测试包 · 生成请求');
        if(!data.found)throw Error();
        const preview=node('img');preview.alt=title;preview.src=api+image;
        showPromptImport(data,{back:restore,resourcePhoto:{title,label:sets[key][2].split(' · ')[1],source:'okawaritsuika',
          sourceUrl:post?'https://arca.live/b/aiart/'+post:'',preview}});
      }catch{
        if(rev===screenRevision)body.replaceChildren(node('p','muted','读取失败，请确认可以连接 Hugging Face。'),
          btn('重试读取参数',()=>parameters(row,restore)));
      }
    }
    open();
  }
  async function compareInline(box,tag,add){
    box.replaceChildren(node('p','muted','读取对照目录…'));
    try{
      const rows=await get('weights');
      if(!box.isConnected)return;
      const entry=rows.find(r=>r[0]===tag);
      if(!entry)throw Error();
      comparison(box,entry,add);
    }catch{
      if(box.isConnected)box.replaceChildren(btn('重试读取',()=>compareInline(box,tag,add)));
    }
  }
  return Object.freeze({groups,labels,hub,compareInline});
})();
