'use strict';
// Offline indexer for the pinned Korean publications. No original artwork or prompts are packaged.
// Run with Node 22+ and a directory containing the six published files, or range parts from those exact revisions.
const fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib');
const crypto = require('node:crypto'), assert = require('node:assert/strict');
const src = path.resolve(process.argv[2] || '.');
const out = path.join(__dirname, '../desktop/studies');
const files = {
  v:['NAIA_style_variants_261026.json',374610152,'90d19269f8cb9d09a1bd2a0497749312bb325bc826ade20ce6728eb4efd4a109'],
  c:['NAIA_character_pack_261022.json',439178778,'2b2f185eeddeb6dc68faa794f572d0949e011dd8cd13e7101c7454beb20205ac'],
  b:['style_test_d79b7ac88db758808a2cf316913635a6.zip',89203542,'ecfd1fcf2d75b36169da672c4e1d018b8ee8e96a43beb29cb70cdd862950be09'],
  f:['style_test_285f61b81a664dfd8ccbbbd0988d4a9c.zip',129311667,'106ab90e0311d66142d50e6a289dec63d1a64ba4f41d99caedbb13aa33204b1c'],
  m:['style_test_aa58a002e8df4e069aa1e0a9888db2c3.zip',120417411,'29b43cc6deb01e3aaa497cffdaccd7063cc677d11a594f32063ec50d1134921b'],
  d:['dictionary-images-webp-q90-v1.zip',139530777,'a4aad65a1020aa3dcd8762c46b5d7fa242326f86ccb6e352faaa57d23c3abd76']
};
const rows=[],docs={};
function span(key,type,offset,length,crc) {
  assert.ok(Number.isInteger(crc)&&offset>=0&&length>0&&length<=3*1024*1024&&offset+length<=files[key][1]);
  const row=Buffer.alloc(14); row.write(key);row[1]=type;
  row.writeUInt32BE(offset,2);row.writeUInt32BE(length,6);row.writeUInt32BE(crc,10);
  return rows.push(row)-1;
}
function inputs(key) {
  const [name,size,digest]=files[key], file=path.join(src,name);
  const chunks=fs.existsSync(file)?[[0,file]]:fs.readdirSync(src).filter(n=>new RegExp('^'+key+'-[0-9]+\\.dat$').test(n))
    .map(n=>[parseInt(n.slice(2)),path.join(src,n)]).sort((a,b)=>a[0]-b[0]);
  if(!'vc'.includes(key)) return chunks.map(([p,f])=>[p,fs.readFileSync(f)]);
  const all=Buffer.allocUnsafe(size);
  let end=0;
  for(const [p,f] of chunks){assert.equal(p,end);end+=fs.readFileSync(f).copy(all,p)}
  assert.equal(end,size);assert.equal(crypto.createHash('sha256').update(all).digest('hex'),digest);
  return all;
}
function thumbnails(key) {
  const data=inputs(key), start=data.indexOf('"thumbs":');
  assert.ok(start>0);
  const head=JSON.parse(data.toString('utf8',0,start).replace(/,\s*$/,'}')), map=new Map();
  let p=data.indexOf('{',start)+1;
  while(true) {
    while([32,44,10,13].includes(data[p]))p++;
    if(data[p]===125)break;
    assert.equal(data[p],34);
    const k=p++;
    while(p<data.length&&data[p]!==34)p+=data[p]===92?2:1;
    const tag=JSON.parse(data.toString('utf8',k,p+1));
    const a=data.indexOf(34,p+1)+1, b=data.indexOf(34,a);
    assert.ok(a>p&&b>a&&b-a<3145728&&!map.has(tag));
    const thumb=data.subarray(a,b);
    assert.equal(thumb.toString('ascii',0,5),'UklGR');
    map.set(tag,span(key,1,a,thumb.length,zlib.crc32(thumb)));
    p=b+1;
  }
  if(key==='c') {
    assert.equal(map.size,18235);
    docs.roles=Array.from(map);
  }else{
    docs.weights=Object.entries(head.index).map(([word,x])=>{
      const base=map.get(head.bases[x.base].gt);assert.ok(Number.isInteger(base));
      return [word,base,x.variants.map(v=>{
        const id=map.get(v.key);assert.ok(Number.isInteger(id)&&['uc','pos','front'].includes(v.place)&&Number.isFinite(v.weight));
        return [v.place,v.weight,id];
      })];
    });
    assert.equal(docs.weights.length,430);
  }
  console.log(key,map.size,'indexed');
}
function archives(key) {
  const parts=inputs(key),[start,last]=parts.at(-1);
  const end=last.length-22;assert.equal(last.readUInt32LE(end),0x06054b50);
  assert.equal(start+last.length,files[key][1]);
  const count=last.readUInt16LE(end+10), entries=new Map();
  let p=last.readUInt32LE(end+16)-start;
  for(let n=0;n<count;n++){
    assert.equal(last.readUInt32LE(p),0x02014b50);
    assert.equal(last.readUInt16LE(p+10),0);assert.equal(last.readUInt16LE(p+8),0);
    const nl=last.readUInt16LE(p+28), file=last.toString('utf8',p+46,p+46+nl);
    const offset=last.readUInt32LE(p+42)+30+nl, length=last.readUInt32LE(p+20), crc=last.readUInt32LE(p+16);
    assert.equal(length,last.readUInt32LE(p+24));assert.ok(!entries.has(file));
    entries.set(file,{offset,length,crc});
    p+=46+nl+last.readUInt16LE(p+30)+last.readUInt16LE(p+32);
  }
  assert.equal(p,end);
  const meta=entries.get(key==='d'?'index.json':'batch.json');
  const [base,part]=parts.find(([a,b])=>a<=meta.offset&&a+b.length>=meta.offset+meta.length);
  const raw=part.subarray(meta.offset-base,meta.offset-base+meta.length);
  assert.equal(zlib.crc32(raw),meta.crc);
  const doc=JSON.parse(raw);
  const image=name=>{const e=entries.get(name);assert.ok(e);return span(key,name.endsWith('.png')?4:name.endsWith('.jpg')?3:0,e.offset,e.length,e.crc)};
  if(key==='d') {
    assert.equal(doc.images.length,1093);
    assert.equal(crypto.createHash('sha256').update(raw).digest('hex'),'b8437c13b06971bfe9c987bbe2af5814f6fae80a373abd5d6d9ee4a693126f78');
    docs.dictionary=doc.images.map(i=>[i.id,image(i.file)]);
  }else{
    let next=0;
    docs[key]=doc.items.map((item,i)=>{
      const hit=raw.indexOf('"payload":',next);
      assert.ok(hit>=next);
      let a=raw.indexOf(123,hit+10), b=a, depth=0, quoted=false;
      do {
        const ch=raw[b++];
        if(ch===92&&quoted)b++;
        else if(ch===34)quoted=!quoted;
        else if(!quoted)depth+=ch===123?1:ch===125?-1:0;
      }while(depth&&b<raw.length);
      next=b;
      const payload=raw.subarray(a,b);
      assert.deepEqual(JSON.parse(payload),item.payload);
      assert.equal(item.payload.model,doc.model);
      const id=item.style_id;
      const post=String(item.style.source_url||'').match(/^https:\/\/arca\.live\/b\/aiart\/(\d+)/)?.[1]||'';
      return [i+1,image(id+'.jpg'),image(entries.has(id+'.webp')?id+'.webp':id+'.png'),
        span(key,2,meta.offset+a,payload.length,zlib.crc32(payload)),post];
    });
    assert.equal(doc.items.length,key==='b'?343:317);
  }
  console.log(key,count,'entries');
}
thumbnails('v');thumbnails('c');
for (const key of 'bfmd')archives(key);
fs.mkdirSync(out,{recursive:true});
fs.writeFileSync(path.join(out,'hf-map.bin'),Buffer.concat(rows));
for(const [name,list] of Object.entries(docs))fs.writeFileSync(path.join(out,'hf-'+name+'.json.gz'),zlib.gzipSync(JSON.stringify(list),{level:9}));
console.log('Indexed',rows.length,'ranges');
