'use strict';
// Subject-independent statistics of one square preview. Trim the burned-in caption and borders.
// The function only measures pixels. No display images are generated, rewritten or saved.
function measureArtist(rgb, width, channels = 3) {
  const lum = new Float32Array(width * width);
  // The 768×768 pack previews have black side bars and a label on the last line.
  const x0 = Math.round(width * .125), x1 = width - x0, y0 = Math.round(width * .04), y1 = Math.round(width * .9);
  const gray = new Uint32Array(256), color = new Uint32Array(256), palette = new Float64Array(8);
  let n=0, sum=0, sq=0, tint=0, warmth=0, chroma=0, sat=0, rg2=0, yb2=0, muted=0, rich=0;
  let totalHue=0, low=0, high=0;
  for (let y=y0;y<y1;y++) for (let x=x0;x<x1;x++){
    const i=y*width+x, j=i*channels;
    const r=rgb[j], g=rgb[j+1], b=rgb[j+2];
    const v=(r*54+g*183+b*19+128)>>8;
    lum[i]=v; gray[v]++; sum+=v; sq+=v*v; low+=v<54; high+=v>221;
    const hi=Math.max(r,g,b), lo=Math.min(r,g,b), c=hi-lo, rg=r-g, yb=(r+g)*.5-b;
    color[c]++; tint+=rg; warmth+=yb; rg2+=rg*rg; yb2+=yb*yb;
    chroma+=c; sat+=c/(hi+32); rich+=c>92; muted+=c<20; n++;
    if(c>8){
      let h = hi===r ? (g-b)/c : hi===g ? 2+(b-r)/c : 4+(r-g)/c;
      if (h<0) h+=6;
      const p=h*8/6, k=p|0, f=p-k, w=c-8;
      palette[k&7]+=w*(1-f);palette[(k+1)&7]+=w*f;
      totalHue+=w;
    }
  }
  function quant(hist,p){let k=0;for(let i=0;i<256;i++){k+=hist[i];if(k>=p*n)return i}return 255}
  const sd=Math.sqrt(Math.max(0,sq/n-(sum/n)**2));
  const chromaticSpread=Math.sqrt(Math.max(0,(rg2+yb2)/n-(tint/n)**2-(warmth/n)**2));
  const result=[
    sum/n,sd,quant(gray,.1),quant(gray,.5),quant(gray,.9),low/n,high/n,
    chroma/n,sat/n,quant(color,.9),muted/n,rich/n,chromaticSpread,
    tint/n,warmth/n,...Array.from(palette,v=>Math.sqrt(v/(totalHue+9*n))),
  ];
  // Measure contrast at 3 scales. Sharp ridges and flat fills contribute separately.
  let count=0, g1=0, g3=0, g8=0, lap=0, edges=0, flat=0, ridges=0, sharp=0, dark=0;
  for (let y=y0+8;y<y1-8;y++) for (let x=x0+8;x<x1-8;x++) {
    const i=y*width+x, v=lum[i];
    const l=lum[i-1], r=lum[i+1], t=lum[i-width], b=lum[i+width];
    const a=(Math.abs(l-r)+Math.abs(t-b))*.5;
    const mid=(Math.abs(lum[i-3]-lum[i+3])+Math.abs(lum[i-width*3]-lum[i+width*3]))*.5;
    const broad=(Math.abs(lum[i-8]-lum[i+8])+Math.abs(lum[i-width*8]-lum[i+width*8]))*.5;
    const ridge=Math.max(Math.min(l,r)-v,Math.min(t,b)-v);
    const d=Math.abs(v-(l+r+t+b)*.25);
    g1+=a; g3+=mid;g8+=broad; lap+=d; edges+=a>32;
    flat+=a<3&&mid<6; ridges+=ridge>19; sharp+=d>24; dark+=v<88&&ridge>14; count++;
  }
  result.push(g1/count,lap/count,edges/count,flat/count,ridges/count,sharp/count,dark/count,
    g1/(g3+count),g3/(g8+count),g3/(count*(sd+8)),g8/(count*(sd+8)),lap/(g1+count),g1/(count*(sd+8)));
  return result;
}

const StyleFinder = (() => {
  const dims = 36;
  const limits = [0,7,13,23,36];
  const mixes = {
    all: [0.22,0.17,0.13,0.48], palette:[0.14,0.30,0.49,0.07],
    ink:[0.09,0.03,0.02,0.86], light:[0.76,0.06,0.03,0.15],
  };
  const weights = Object.fromEntries(Object.entries(mixes).map(([key,values])=>{
    const w = new Float32Array(dims);
    values.forEach((v,i)=>w.fill(v/(limits[i+1]-limits[i])/(39*39), limits[i],limits[i+1]));
    return [key,w];
  }));
  function dist(a,b,w=weights.all){
    let sum=0;
    for(let i=0;i<dims;i++){const x=a[i]-b[i];sum+=x*x*w[i]}
    return sum;
  }
  function encode(values, norm) {
    return Uint8Array.from(values,(v,i)=>Math.min(255,Math.max(0,Math.round(128+39*(v-norm.mean[i])/norm.sd[i]))));
  }
  // Small, uniform candidate pool for farthest-first exploration. Cap outliers.
  function discover(available,count,anchors=[],random=Math.random){
    const pool=[];
    for(let i=0;i<available.length;i++){
      if(i<260)pool.push(available[i]);
      else{const pos=Math.floor(random()*(i+1));if(pos<260)pool[pos]=available[i]}
    }
    const used=anchors.slice(), out=[];
    while(out.length<count&&pool.length){
      let top=-1, choice=0;
      for(let k=0;k<pool.length;k++){
        const item=pool[k];
        let closest=2.5;
        for(const other of used)closest=Math.min(closest,dist(item.f,other.f));
        const score=(closest+.07)*(.74+.26*random());
        if(score>top){top=score;choice=k}
      }
      const item=pool.splice(choice,1)[0];
      used.push(item);out.push(item);
    }
    return out;
  }
  function suggest(rows,refs,mode='all',random=Math.random) {
    const omit = new Set(refs.map(t=>t.name));
    const eligible = rows.filter(r=>!omit.has(r.name));
    const w=weights[mode]||weights.all;
    if(!refs.length)return discover(eligible,9,[],random).map(item=>({item,kind:'new'}));
    // Round-robin neighbours preserve several directions instead of averaging incompatible styles.
    const choices=refs.slice(0,3).map(anchor=>{
      const best=[];
      for(const item of eligible){
        const d=dist(item.f,anchor.f,w);
        if(best.length>=28 && d>=best[27].d)continue;
        let pos=best.length;
        while(pos>0&&best[pos-1].d>d)pos--;
        best.splice(pos,0,{item,d});if(best.length>28)best.pop();
      }
      return best;
    });
    const batch=[];
    for(let i=0;i<Math.min(7,eligible.length);i++){
      const index=i%choices.length;
      let found=null,best=Infinity;
      for(const n of choices[index]){
        if(omit.has(n.item.name))continue;
        let near=1;
        for(const prior of batch)near=Math.min(near,dist(prior.item.f,n.item.f,w));
        const score=n.d+.14*Math.max(0,.5-near);
        if(score<best){found=n;best=score}
      }
      if(!found)break;
      omit.add(found.item.name);batch.push({item:found.item,kind:'near',ref:index});
    }
    const fresh=discover(eligible.filter(t=>!omit.has(t.name)),9-batch.length,[...refs,...batch.map(x=>x.item)],random);
    return batch.concat(fresh.map(item=>({item,kind:'new'})));
  }
  function traits(f){
    const axis=(i)=>(f[i]-128)/39;
    const scores=[
      [axis(0),'偏亮','偏暗'],[axis(1),'反差强','反差柔和'],
      [(axis(7)+axis(8)+axis(9))/3,'色彩浓','低饱和'],
      [(axis(14)+axis(13)*.32)/1.1,'偏暖','偏冷'],
      [(axis(27)+axis(28)+axis(30))/3,'线条密','线条柔和'],
      [axis(26),'平涂区域多','细节密']
    ];
    return scores.sort((a,b)=>Math.abs(b[0])-Math.abs(a[0])).slice(0,3)
      .filter(([v])=>Math.abs(v)>.38).map(([v,hi,lo])=>v>=0?hi:lo);
  }
  // Both the generator and app use raw UTF-16 order, independent of locale.
  function sortedNames(map){ return Array.from(map.keys()).sort(); }
  function catalogToken(names){
    let hash=2166136261;
    for(const name of names){
      for(let i=0;i<name.length;i++)hash=Math.imul(hash^name.charCodeAt(i),16777619);
      hash=Math.imul(hash,16777619);
    }
    return (hash>>>0).toString(16);
  }
  return {dims,encode,measure:measureArtist,suggest,traits,sortedNames,catalogToken};
})();
if (typeof module!=='undefined') module.exports = StyleFinder;
