'use strict';
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),cp=require('node:child_process'),
  {join}=require('node:path'),crypto=require('node:crypto'),M=1048576;
const {run,defaults}=require('./mc0de-dependency-watch.cjs');
const write=fs.writeFileSync,read=fs.readFileSync,mkdir=p=>fs.mkdirSync(p,{recursive:true});
function fixture(t,files={}){
  const b=fs.mkdtempSync(join(require('node:os').tmpdir(),'qa-')),s=join(b,'left'),d=join(b,'right'),out=join(b,'report');
  t.after(()=>fs.rmSync(b,{recursive:true,force:true}));
  mkdir(s);mkdir(d);
  for(const [k,v] of Object.entries(files))write(join(s,k),v);
  return {b,s,d,out};
}
async function go(code,args,h={}){
  const x=await run([...args,'--json'],h);
  a.equal(x.code,code,x.text);a.ok(!x.text.includes('\x1b'));
  const r=JSON.parse(x.text);a.equal(r.product,'mc0de-dependency-watch');a.equal(r.version,'1.0.0');
  a.equal(r.counts.findings,r.findings.length);a.ok(!/healthy|score/i.test(x.text));
  if(!code)a.equal(r.complete,true);
  if(code===2)a.ok(!r.complete||r.findings.length);
  return r;
}
test('Packaging | metadata, offline imports, shebang, MIT and exact npm file list',()=>{
  const pkg=require('./package.json'),src=read(join(__dirname,pkg.main),'utf8');
  a.equal(pkg.name,'mc0de-dependency-watch');a.equal(pkg.version,'1.0.0');a.equal(pkg.main,pkg.name+'.cjs');
  a.equal(pkg.bin[pkg.name],'./'+pkg.main);a.equal(pkg.type,'commonjs');a.equal(pkg.license,'MIT');
  a.equal(pkg.author,'mC0de');a.equal(pkg.homepage,'https://mc0de.com/');a.equal(pkg.engines.node,'>=18');
  a.deepEqual(pkg.dependencies||{},{});a.equal(pkg.scripts.test,'node --test test.cjs');
  a.match(read(join(__dirname,'LICENSE.txt'),'utf8'),/MIT License/i);
  a.ok(src.startsWith('#!/usr/bin/env node'));a.doesNotMatch(src,/net-safety|node:(net|http|dns|tls|child_process)|fetch\(|unlinkSync|truncateSync/);
  const npm=process.env.npm_execpath?[process.execPath,process.env.npm_execpath]:['npm'];
  const pack=JSON.parse(cp.execFileSync(npm[0],[...npm.slice(1),'pack','--dry-run','--offline','--json'],{cwd:__dirname}))[0];
  a.deepEqual(pack.files.map(f=>f.path).sort(),['LICENSE.txt','README.md',pkg.main,'package.json']);
});
test('2 CLI | help, version, invalid flags, missing values and arguments',async()=>{
  for(const [flag,expected] of [['--help',/--json/],['--version',/^1\.0\.0$/]]){
    const x=await run([flag]);a.equal(x.code,0);a.match(x.text,expected);
  }
  for(const args of [['--overwrite'],['--unknown'],['--output'],[],['--json','--json']])
    a.equal((await run(args)).code,1);
});
test('2 CLI | direct quiet JSON, private marker fragments, no implicit file, exclusive matching export',async t=>{
  const marker='QA-MARKER-7f3k9x2p',f=fixture(t),args=clean(f,marker),out=join(f.b,marker);
  const old=fs.readdirSync(f.b);
  function cli(code,...v){
    const x=cp.spawnSync(process.execPath,[join(__dirname,'mc0de-dependency-watch.cjs'),...args,...v],{encoding:'utf8'});
    a.equal(x.status,code,x.stdout);a.ok(x.stdout.trim());
    for(const s of [x.stdout,x.stderr,...(fs.existsSync(out)?[read(out,'utf8')]:[])]){
      a.ok(!s.includes(f.b));for(let i=0;i<=marker.length-8;i++)a.ok(!s.includes(marker.slice(i,i+8)));
    }
    return x.stdout;
  }
  cli(0,'--quiet');a.deepEqual(fs.readdirSync(f.b),old);
  const x=JSON.parse(cli(0,'--json','--quiet','--output',out));
  a.deepEqual(JSON.parse(read(out)),x);
  const orig=read(out);cli(1,'--output',out);a.deepEqual(read(out),orig);
});
test('2 CLI | failed export closes descriptor, arbitrary exception hidden',async t=>{
  const f=fixture(t),args=clean(f,'marker');let fd;
  try{
    fs.writeFileSync=x=>{fd=x;throw Error('PRIVATE_MARKER');};
    const r=await go(1,[...args,'--output',f.out]);a.ok(!JSON.stringify(r).includes('PRIVATE_MARKER'));
  }finally{fs.writeFileSync=write;}
  a.throws(()=>fs.fstatSync(fd),{code:'EBADF'});
});
test('2 CLI | existing symlink report and target preserved',async t=>{
  const f=fixture(t),target=join(f.b,'target');write(target,'unchanged');
  try{fs.symlinkSync(target,f.out);}catch(e){if(e.code==='EPERM')return t.skip('Symlink unavailable');throw e;}
  await go(1,[...clean(f,'value'),'--output',f.out]);a.equal(read(target,'utf8'),'unchanged');a.ok(fs.lstatSync(f.out).isSymbolicLink());
});

test('3 Explicit input | defaults, missing root, identity, permissions, per-file, total and time bounds',async t=>{
  const f=fixture(t),args=clean(f,'abc');
  a.deepEqual(defaults,{entries:10000,depth:20,elapsed:60000,maxFile:8*M,maxTotal:64*M});
  await go(1,[join(f.b,'absent')]);
  for(const h of [{probe(x){x.s.ino+=1n;}},{probe(){throw Error('private');}},{limits:{maxFile:1}},{limits:{maxTotal:1}},{limits:{elapsed:0}}])
    a.equal((await go(2,args,h)).complete,false);
});

function project(f,pkg,entries,version=3){
  write(join(f.s,'package.json'),JSON.stringify(pkg));
  if(entries)write(join(f.s,'package-lock.json'),JSON.stringify({lockfileVersion:version,packages:entries}));
  return [f.s];
}
test('1 Offline | unsupported v1, missing lock, malformed JSON, network and subprocess traps',async t=>{
  const f=fixture(t),args=project(f,{license:'MIT'});
  a.equal((await go(2,args)).complete,false);
  project(f,{license:'MIT'},{},1);a.equal((await go(2,args)).complete,false);
  write(join(f.s,'package-lock.json'),'{');await go(1,args);
  write(join(f.s,'package.json'),'[');await go(1,args);
  clean(f,'abc');mkdir(join(f.s,'node_modules'));write(join(f.s,'node_modules','sentinel'),'x');
  const undo=[];let n=0;
  try{
    for(const [api,key] of [[require('node:http'),'request'],[require('node:https'),'request'],[require('node:net'),'connect'],[global,'fetch'],...[ 'exec','spawn','execSync','execFile','execFileSync','spawnSync'].map(k=>[cp,k])]){
      const old=api[key];undo.push(()=>api[key]=old);api[key]=()=>{n++;throw Error();};
    }
    const paths=[];await go(0,args,{probe:f=>paths.push(f.rel)});
    a.deepEqual(paths,['package.json','package-lock.json']);a.equal(n,0);
  }finally{for(const reset of undo)reset();}
});

function clean(f,k){
  const pkg={dependencies:{[k]:'1.0.0'}};
  return project(f,pkg,{'':pkg,['node_modules/'+k]:{}});
}
test('1 DW-001 through DW-004 | scoped names, optional, spec mismatch, conflicts, risky source once',async t=>{
  const f=fixture(t);
  async function check(pkg,expected,entry=true,locked=pkg){
    const entries={'':locked};if(entry)entries['node_modules/@a/b']={};
    const r=await go(expected.length?2:0,project(f,pkg,entries,2));
    a.deepEqual(r.findings.map(x=>x.ruleId),expected);return r;
  }
  const pkg={dependencies:{'@a/b':'1.0.0'}};
  await check(pkg,[]);await check(pkg,['DW-001'],false);
  await check(pkg,['DW-002'],true,{});
  a.equal((await check({optionalDependencies:pkg.dependencies},[],false)).counts.optionalMissing,1);
  await check({optionalDependencies:pkg.dependencies},['DW-001','DW-002'],false,{});
  await check({...pkg,devDependencies:{'@a/b':'2'}},['DW-004']);
  for(const spec of ['*','latest','1.x','git+https://test.invalid','file:local','https://test.invalid']){
    const map={'@a/b':spec};await check({dependencies:map,devDependencies:map},['DW-003']);
  }
});
test('1 Shrinkwrap precedence and malformed dependency maps',async t=>{
  const f=fixture(t);clean(f,'k');
  write(join(f.s,'npm-shrinkwrap.json'),read(join(f.s,'package-lock.json')));
  write(join(f.s,'package-lock.json'),'{');await go(0,[f.s]);
  for(const dependencies of [[],null,{a:1}])await go(1,project(f,{dependencies}));
});
