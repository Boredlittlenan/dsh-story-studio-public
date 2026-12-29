// Local checks only. Never read a private library, a profile or an untracked file.
import {execFileSync} from 'node:child_process';
import {readFileSync,lstatSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {strict as assert} from 'node:assert';
import {name,route,dataFolder} from './identity.mjs';

const root=fileURLToPath(new URL('.',import.meta.url));
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,encoding:'utf8',maxBuffer:16*1024*1024});
const manifest=JSON.parse(readFileSync(join(root,'package.json'),'utf8'));
assert.equal(name,'dsh-story-studio');
assert.equal(manifest.name,name);
assert.equal(route,'/api/'+name+'/v1/stage');
assert.equal(dataFolder,'story-studio');
assert.equal(manifest.icon,'./assets/story-studio.svg');
assert.equal(manifest.exports['./icon'],manifest.icon);
const icon=readFileSync(new URL(import.meta.resolve(name+'/icon')),'utf8');
assert.match(icon,/^<svg .*viewBox="0 0 128 128"/);
assert.doesNotMatch(icon,/<(?:script|image|foreignObject|metadata)\b|\bhref\s*=|\bon\w+\s*=|url\((?!#)/i);
assert.ok(Buffer.byteLength(icon)<=256*1024);
const patch=readFileSync(join(root,manifest.dsh.bundle.patch),'utf8');
assert.deepEqual([...patch.matchAll(/^\s*(?:- )?id: (\S+)\s*$/gm)].map(m=>m[1]),[name,'preset-'+name,name]);
assert.ok(patch.includes('name: '+name+'\n')||patch.includes('name: '+name+'\r\n'));
assert.ok(readFileSync(join(root,'client.js'),'utf8').includes("window.__ModuleLoader__.load({id:'"+name+"'"));
for(const language of ['en','zh']){
  const resource=name+'/locale/'+language+'.json';
  const {meta}=JSON.parse(readFileSync(new URL(import.meta.resolve(resource)),'utf8'));
  assert.equal(meta.title,'Story Studio',resource);
  assert.ok(meta.description.trim(),resource);
}
const tracked=new Set(run('git',['ls-files','-z']).split('\0').filter(Boolean));
const files=JSON.parse(readFileSync(join(root,'public-files.json'),'utf8'));
const allowed=new Set(files);
assert.ok(Array.isArray(files)&&files.length===allowed.size,'Duplicate release filenames');
const publicMode=process.argv.includes('--public');
if(publicMode){
  assert.deepEqual(JSON.parse(readFileSync(join(root,'lexicon.json'),'utf8')),{},'Remove local phrases before distributing');
  assert.ok(!manifest.scripts['release:public']);
}
const pictures=new Map([
  ['assets/branches.png','9e115fda4ddb98409a8e278d29eed8452187967dddbefe7c5f3c02e7a789dd79'],
  ['assets/perspectives.png','e9baf23a988156c4d2c9efd47e1cf97c8755b7406093ca85e846bc51d74b845e']
]);
const handoff=path=>/^handoff\/[^/]+\.md$/.test(path);
assert.ok(!files.some(p=>/^(handoff|internal)\//.test(p)),'Private notes in allowlist');
assert.deepEqual(new Set([...tracked].filter(path=>publicMode||!handoff(path)&&!/^internal\/(?:publish|parity)\.mjs$/.test(path))),allowed,'Review the exact list of public source files');
assert.ok(process.env.npm_execpath,'Use npm run check:release');
const [pkg]=JSON.parse(run(process.execPath,[process.env.npm_execpath,'pack','--ignore-scripts','--dry-run','--json']));
assert.equal(pkg.filename,name+'-'+manifest.version+'.tgz');
const shipped=new Set(pkg.files.map(f=>f.path));
const expected=new Set(['README.md','package.json',...manifest.files.filter(p=>p!=='docs'),
  ...files.filter(p=>/^docs\/[^/]+\.md$/.test(p))]);
assert.ok([...shipped].every(p=>allowed.has(p)),'Package contains a non-public path');
assert.deepEqual(shipped,expected,'Unexpected package inventory. Review files and the allowlist.');
assert.ok(shipped.has('LICENSE'));
const denied=/(?:^|\/)(?:sessions?|backups?|credentials?|library|director|exports?|private|saves?|imports?|\.dsh)(?:\/|$)|(?:^|\/)\.env(?:\.|$)|\.(?:sqlite\S*|db|tgz|pem|key|zip|log|dump|mp3|wav|png|jpe?g|webp|jsonl\S*|har|bundle|story\.json)$/i;
const secret=/(?:-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----|gh[pousr]_[A-Za-z0-9_]{24,}|github_pat_[A-Za-z0-9_]{35,}|sk-[a-zA-Z0-9_-]{27,}|Bearer\s+[A-Za-z0-9_.-]{24,}|[A-Z]:[\\/]Users[\\/][^\\/\s]+[\\/]|\/(?:home|Users)\/[^/\s]+\/\.dsh\/)/i;
for(const path of new Set([...tracked,...shipped])){
  assert.ok(tracked.has(path),'Untracked release file');
  const file=join(root,path);
  assert.ok(lstatSync(file).isFile(),'Expected regular file');
  const data=readFileSync(file);
  if(pictures.has(path)){
    assert.equal(createHash('sha256').update(data).digest('hex'),pictures.get(path),'Review new screenshot before updating its digest');
    continue;
  }
  if(denied.test(path)||data.includes(0)||secret.test(data.toString('utf8')))throw Error('Review local content in '+path);
}
const lock=JSON.parse(readFileSync(join(root,'package-lock.json'),'utf8'));
for(const entry of [lock,lock.packages['']]){
  assert.equal(entry.name,name);
  assert.equal(entry.version,manifest.version);
}
for(const doc of ['README.md','docs/install.md','docs/docker.md']){
  const examples=readFileSync(join(root,doc),'utf8').match(/dsh-story-studio-[0-9.]+[.]tgz/g);
  assert.deepEqual(new Set(examples),new Set([pkg.filename]),doc);
}
const instructions=readFileSync(join(root,'docs/authoring.md'),'utf8').replaceAll('\r\n','\n');
const json=JSON.parse(instructions.split('\x60\x60\x60json\n')[1].split('\n\x60\x60\x60')[0]);
const {prepareOpening}=await import('./openings.mjs');
assert.equal(prepareOpening(json).summary.characters,3);
console.log('Checked',allowed.size,'public files,',tracked.size-allowed.size,'private notes,',shipped.size,'package files and the example opening.');
