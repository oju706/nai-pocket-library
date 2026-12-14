'use strict';
// node tools/generate-artist-vision.cjs <folder containing the 3 original files>
// Requires sharp at build time only. Images stay outside the repository.
const fs = require('node:fs');
const path = require('node:path');
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');
const engine = require('../web/artist-similarity.js');
const web = path.resolve(__dirname, '../web');
const side = 160, dims = engine.dims;
const starts = ['rikudou5521','sukly','xijian','rusetsuksr','nyorotono','fu7','nitefise','yanana ua','deliciousorange'];

async function run() {
  if (!isMainThread) {
    const sharp = require('sharp');
    sharp.cache(false); sharp.concurrency(1);
    const { jobs, files, shared } = workerData;
    const vector = new Float32Array(shared);
    const handles = files.map(name => fs.openSync(name,'r'));
    try {
      for (const [pack,offset,length,i] of jobs) {
        const b = Buffer.alloc(length);
        if (fs.readSync(handles[pack], b, 0, length, offset) !== length) throw Error('Incomplete preview');
        const image = Buffer.from(b.toString('ascii'),'base64');
        const pixels = await sharp(image,{limitInputPixels:4000000}).resize(side,side,{fit:'fill',kernel:'linear'})
          .removeAlpha().toColourspace('srgb').raw().toBuffer();
        if (pixels.length !== side*side*3) throw Error('Unexpected dimensions');
        vector.set(engine.measure(pixels,side),i*dims);
      }
      parentPort.postMessage(jobs.length);
    } finally { handles.forEach(fd => fs.closeSync(fd)); }
    return;
  }
  if (!process.argv[2]) throw Error('Specify the path to the Korean packs');
  const rows = new Map(), files = [];
  for (const suffix of ['', '-33000', '-55000']) {
    const {source,artists} = JSON.parse(fs.readFileSync(path.join(web,'korean'+suffix+'-index.json'),'utf8'));
    const file = path.join(process.argv[2],path.basename(source.url));
    if (fs.statSync(file).size !== source.bytes) throw Error('Wrong pack version: '+file);
    const pack = files.push(file)-1;
    for (const [name,[[offset,len]]] of artists) {
      if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(len) || offset<1 || len<4 ||
          len>4000000 || offset+len>source.bytes) throw Error('Bad preview index');
      if (!rows.has(name)) rows.set(name,[pack,offset,len]);
    }
  }
  const names = engine.sortedNames(rows);
  if (starts.some(name=>!rows.has(name))) throw Error('Refresh opening samples for this catalog');
  const jobs = names.map((name,i)=>[...rows.get(name),i]).sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  const shared = new SharedArrayBuffer(names.length*dims*4);
  const workers = Math.min(10,Math.max(2,Math.floor(require('node:os').availableParallelism()*.4)));
  let finished = 0;
  await Promise.all(Array.from({length:workers},(_,i)=>new Promise((resolve,reject)=>{
    const slice=jobs.slice(Math.floor(jobs.length*i/workers), Math.floor(jobs.length*(i+1)/workers));
    const thread=new Worker(__filename,{workerData:{jobs:slice,files,shared}});
    thread.on('message',n=>{finished+=n});
    thread.on('error',reject);
    thread.on('exit',code=>code?reject(Error('Preview worker failed')):resolve());
  })));
  const raw=new Float32Array(shared), norm={mean:[],sd:[]};
  if(finished!==names.length||!raw.every(Number.isFinite)) throw Error('Incomplete measurements');
  for(let j=0;j<dims;j++){
    let sum=0, squares=0;
    for(let i=j;i<raw.length;i+=dims){sum+=raw[i];squares+=raw[i]*raw[i]}
    const m=sum/names.length;
    norm.mean.push(+m.toFixed(5));norm.sd.push(+Math.sqrt(squares/names.length-m*m).toFixed(5));
  }
  if (!norm.sd.every(v=>v>0)) throw Error('Invalid standard deviation');
  const data=Buffer.alloc(raw.length);
  for(let i=0;i<raw.length;i+=dims)data.set(engine.encode(raw.subarray(i,i+dims),norm),i);
  const asset={version:1,token:engine.catalogToken(names),starts,norm,vectors:data.toString('base64')};
  fs.writeFileSync(path.join(web,'artist-vision.json'),JSON.stringify(asset)+'\n');
  console.log('Generated',names.length,'profiles;',data.length,'bytes');
}
run().catch(e=>{console.error(e.message);process.exitCode=1});
