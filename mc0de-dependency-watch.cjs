#!/usr/bin/env node
'use strict';
const fs=require('node:fs'), path=require('node:path'), crypto=require('node:crypto');
const {performance}=require('node:perf_hooks');
const product='mc0de-dependency-watch', version='1.0.0', MiB=1048576;
const help=product+' ROOT [--json] [--quiet] [--output PATH]\n--help | --version\nCompare direct dependency declarations with local npm lock metadata.';
function requireOK(value){if(!value)throw new Error('Invalid input');}
function parse(args){
  const o={inputs:[]}, seen=new Set();
  for(let i=0;i<args.length;i++){
    const k=args[i];
    if(!k.startsWith('-')){requireOK(k);o.inputs.push(k);continue;}
    requireOK(k.startsWith('--')&&!seen.has(k));seen.add(k);
    const name=k.slice(2);
    if(('json quiet ').trim().split(' ').includes(name))o[name]=true;
    else{
      requireOK(('output ').trim().split(' ').includes(name));
      const v=args[++i];requireOK(v&&!v.startsWith('-'));o[name]=v;
    }
  }
  return o;
}
function integer(v,min,max){
  requireOK(/^\d+$/.test(v)&&Number(v)>=min&&Number(v)<=max);
  return Number(v);
}
function fresh(file){
  const f=path.resolve(file);
  requireOK(!fs.lstatSync(f,{throwIfNoEntry:false}) && fs.lstatSync(path.dirname(f)).isDirectory());
  if(process.platform==='win32')requireOK(!path.basename(f).includes(':')&&!/[. ]$/.test(f));
  return path.join(fs.realpathSync.native(path.dirname(f)),path.basename(f));
}
function exportJSON(file,data){
  const fd=fs.openSync(file,'wx',0o600);
  try{fs.writeFileSync(fd,JSON.stringify(data)+'\n');}finally{fs.closeSync(fd);}
}
function finding(r,ruleId,id){r.findings.push({ruleId,id});}

const stat=f=>fs.lstatSync(f,{bigint:true});
const real=f=>fs.realpathSync.native(f);
function root(input,dir=true){
  const absolute=path.resolve(input),s=stat(absolute);
  requireOK(dir?s.isDirectory():s.isFile());
  const p=real(absolute);
  requireOK(identity(s,stat(p)));
  return {p,s,rel:''};
}
function inside(a,b){
  const d=path.relative(a,b);
  return !path.isAbsolute(d)&&d!=='..'&&!d.startsWith('..'+path.sep);
}
function identity(a,b){
  return a.dev===b.dev&&a.ino===b.ino&&a.mode===b.mode&&a.size===b.size&&a.mtimeNs===b.mtimeNs&&a.ctimeNs===b.ctimeNs;
}
function validate(f,fd){
  requireOK(real(f.p)===f.p && identity(f.s,stat(f.p)));
  if(fd!==undefined)requireOK(identity(f.s,fs.fstatSync(fd,{bigint:true})));
}
function opened(f,fn){
  validate(f);requireOK(f.s.isFile());
  const fd=fs.openSync(f.p,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0)|(fs.constants.O_NONBLOCK||0));
  try{
    validate(f,fd);
    const value=fn(fd);
    validate(f,fd);
    return value;
  }finally{fs.closeSync(fd);}
}
function context(o,r,h){
  const c={...defaults,...h.limits,r,h,now:h.now||(()=>performance.now()),used:0,seen:0};
  c.end=c.now()+c.elapsed;
  return c;
}


const defaults={entries:10000,depth:20,elapsed:60000,maxFile:8*MiB,maxTotal:64*MiB};
function readBytes(f,c){
  try{
    requireOK(c.now()<c.end&&f.s.size<=BigInt(Math.min(c.maxFile,c.maxTotal-c.used)));
    c.h.probe?.(f);
    return opened(f,fd=>{
      const b=Buffer.alloc(Number(f.s.size));
      let off=0;
      while(off<b.length){
        requireOK(c.now()<c.end);
        const n=fs.readSync(fd,b,off,Math.min(65536,b.length-off),null);
        requireOK(n);off+=n;c.used+=n;
      }
      requireOK(c.now()<c.end);
      return b;
    });
  }catch{c.r.complete=false;return null;}
}
function decode(b){return new TextDecoder('utf-8',{fatal:true}).decode(b);}

function lookup(top,rel,c){
  let p=top.p;
  try{
    validate(top);
    const parts=rel.split('/');
    requireOK(parts.length<=c.depth+1);
    for(const [i,part] of parts.entries()){
      requireOK(++c.seen<=c.entries&&c.now()<c.end&&part&&part!=='.'&&part!=='..'&&!/[\\:]/.test(part));
      p=path.join(p,part);
      requireOK(inside(top.p,p));
      const s=fs.lstatSync(p,{bigint:true,throwIfNoEntry:false});
      if(!s)return null;
      requireOK(!s.isSymbolicLink()&&real(p)===p);
      if(i===parts.length-1){requireOK(s.isFile());return {p,s,rel};}
      requireOK(s.isDirectory());
    }
  }catch{c.r.complete=false;}
}
function textFile(top,rel,c){
  const f=lookup(top,rel,c);
  if(!f)return f;
  const b=readBytes(f,c);
  if(b===null)return undefined;
  try{return decode(b);}catch{c.r.complete=false;}
}

const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
function packages(o,r,h){
  requireOK(o.inputs.length===1);
  const top=root(o.inputs[0]),c=context(o,r,h);
  const primary=textFile(top,'package.json',c);
  requireOK(primary!==null);
  if(primary===undefined)return;
  const pkg=JSON.parse(primary);requireOK(object(pkg));
  let raw=textFile(top,'npm-shrinkwrap.json',c);
  if(raw===null)raw=textFile(top,'package-lock.json',c);
  if(raw==null){r.complete=false;return {pkg};}
  const lock=JSON.parse(raw);
  if(!object(lock)||![2,3].includes(lock.lockfileVersion)||!object(lock.packages)){
    r.complete=false;return {pkg};
  }
  const entries=lock.packages;
  if(Object.keys(entries).length>c.entries||!Object.values(entries).every(object)){
    r.complete=false;return {pkg};
  }
  return {pkg,entries};
}

const fields=['dependencies','devDependencies','optionalDependencies'];
function declarations(pkg){
  const deps=new Map();
  for(const field of fields){
    if(!Object.hasOwn(pkg,field))continue;
    const map=pkg[field];requireOK(object(map));
    for(const [name,spec] of Object.entries(map)){
      requireOK(/^(?:@[^/\\\s]+\/)?[^/\\\s]+$/.test(name)&&typeof spec==='string');
      if(!deps.has(name))deps.set(name,new Map());
      deps.get(name).set(field,spec);
    }
  }
  return deps;
}
function risky(spec){
  return /(?:\*|(?:^|[.\s])x(?:$|[.\s])|^(?:latest$|git(?:[+:@]|hub:|lab:)|bitbucket:|https?:|file:|ssh:|\.{1,2}\/|\/|[^@/\s]+\/[^/\s]+$))/i.test(spec.trim());
}
async function execute(o,r,h){
  const data=packages(o,r,h);
  if(!data)return;
  const deps=declarations(data.pkg),entries=data.entries;
  if(!entries)return;
  if(!Object.hasOwn(entries,'')){r.complete=false;return;}
  const locked=declarations(entries['']);
  r.counts.dependencies=deps.size;r.counts.optionalMissing=0;
  for(const [i,name] of [...deps.keys()].sort().entries()){
    const id=i+1,decl=deps.get(name),specs=[...decl.values()];
    const matches=[...decl].every(([field,v])=>locked.get(name)?.get(field)===v);
    if(!Object.hasOwn(entries,'node_modules/'+name)){
      if(decl.has('optionalDependencies')&&matches)r.counts.optionalMissing++;
      else finding(r,'DW-001',id);
    }
    if(!matches)finding(r,'DW-002',id);
    if(specs.some(risky))finding(r,'DW-003',id);
    if(new Set(specs).size>1)finding(r,'DW-004',id);
  }
}

async function run(args,h={}){
  if(args.length===1&&['--version','--help'].includes(args[0]))
    return {code:0,text:args[0]==='--version'?version:help};
  const r={product,version,complete:true,findings:[],counts:{},results:[]};
  let code=1,error='Check arguments and input. See --help.';
  try{
    const o=parse(args);
    if(o.output){error='Choose a new output file in an existing directory.';o.output=fresh(o.output);}
    error='Check input, options and permissions. See --help.';
    await execute(o,r,h);
    r.counts.findings=r.findings.length;
    if(o.output){
      error='Could not create output. Check the destination.';
      exportJSON(o.output,r);
    }
    code=(!r.complete||r.findings.length)?2:0;
  }catch{
    r.complete=false;r.error=error;r.counts.findings=r.findings.length;
  }
  const lines=[product+' '+version, r.error||(r.complete?'Complete':'Incomplete'),
    ...Object.entries(r.counts).map(([k,v])=>k+' '+v),
    ...r.findings.map(x=>x.ruleId+' | ID '+x.id),
    ...r.results.map(x=>JSON.stringify(x))];
  return {code,text:args.includes('--json')?JSON.stringify(r):lines.join('\n')};
}
module.exports={run,defaults};
if(require.main===module)run(process.argv.slice(2)).then(({code,text})=>{
  process.exitCode=code;console.log(text);
}).catch(()=>{process.exitCode=1;console.error('Operation failed.');});
