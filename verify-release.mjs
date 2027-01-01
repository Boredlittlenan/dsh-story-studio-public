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
  ['assets/blue-dark.png','899d4ff1b2d8f2c892c6583a8ae14a33da7f305d51743e81a94a05e25783eb21'],
  ['assets/blue-light.png','2a4061efaa48a58f4311a976810770c7ca9dd3e4882cc39ffa3bfff05bcbe215'],
  ['assets/books.png','bb37275160e44bb07fc8347b236081a899a67be147c471fc0ac5584019adf7a0'],
  ['assets/branches.png','9f2dc29d2bc0d1c94dca5d074ed204c9f0b1d2d2ab79ce5b6430d2dbd76f3936'],
  ['assets/card-voice.png','69d7b50bf5c3bdb935b5bf03d3823f7ab49ccad176af1d37adcd20033e140080'],
  ['assets/design.png','01fefc206ed5308508481edbf9406faf67642a1b0e53d422027679941e210399'],
  ['assets/dialogue.png','8fc26464b325cf32acdc6516c2c2e5eb8cbbaa08194ced00c3c282d9eea39eb6'],
  ['assets/edit.png','a78493abb44aecc0568730927e017789cf2dcf87ce1b0bf7f942c495651f82f8'],
  ['assets/emotion.png','e47cffc19a2388ec67c4de1c927a194a93ac316f03cc1376c08fc186cb78dc07'],
  ['assets/perspectives.png','fc3bda6f70dff6747713da609b182b13959985f39ab45ff269781a867b504077'],
  ['assets/relations.png','beda5d552030a5fa8013b708283d80d7b3802632a7f16d66635d2160d9a72efe'],
  ['assets/space.png','3608fe019629ab1e998695848ee7c1af67f87ad017c4ec75d28170bc33bbdd16'],
  ['assets/voices.png','a0d8c472c213aca5d89d11530763841945e9defd298a10408f7268389f71fc83']
]);
const images=new Set(files.filter(file=>file.endsWith('.png')));
assert.deepEqual(images,new Set(pictures.keys()),'Only reviewed screenshots belong in the public tree');
const readme=readFileSync(join(root,'README.md'),'utf8');
assert.deepEqual(new Set(readme.match(/assets\/[\w-]+\.png/g)),images,'Check the README screenshot gallery');
function checkScreenshot(path,data){
  assert.equal(createHash('sha256').update(data).digest('hex'),pictures.get(path),'Review new screenshot before updating its digest');
  assert.equal(data.subarray(0,8).toString('hex'),'89504e470d0a1a0a',path);
  // Direct browser captures contain no text, EXIF, profiles or data after IEND.
  let pos=8;
  const chunks=[];
  while(pos+12<=data.length){
    const kind=data.toString('latin1',pos+4,pos+8);
    assert.ok(['IHDR','IDAT','IEND'].includes(kind),'Unexpected PNG chunk in '+path);
    chunks.push(kind);
    const size=data.readUInt32BE(pos);
    if(kind==='IEND')assert.equal(size,0,path);
    pos+=size+12;
  }
  assert.equal(pos,data.length,path);
  assert.match(chunks.join(''),/^IHDR(?:IDAT)+IEND$/,path);
}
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
const secret=/(?:-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----|gh[pousr]_[A-Za-z0-9_]{24,}|github_pat_[A-Za-z0-9_]{35,}|brz_[a-zA-Z0-9_-]{12,}|sk-[a-zA-Z0-9_-]{27,}|Bearer\s+[A-Za-z0-9_.-]{24,}|[A-Z]:[\\/]Users[\\/][^\\/\s]+[\\/]|\/(?:home|Users)\/[^/\s]+\/\.dsh\/)/i;
for(const path of new Set([...tracked,...shipped])){
  assert.ok(tracked.has(path),'Untracked release file');
  const file=join(root,path);
  assert.ok(lstatSync(file).isFile(),'Expected regular file');
  const data=readFileSync(file);
  if(pictures.has(path)){
    assert.ok(!shipped.has(path),'Keep screenshots out of the installer');
    checkScreenshot(path,data);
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
  const examples=readFileSync(join(root,doc),'utf8').match(/dsh-story-studio-[0-9.]+(?:-[a-zA-Z0-9.-]+)?[.]tgz/g);
  assert.deepEqual(new Set(examples),new Set([pkg.filename]),doc);
}
const instructions=readFileSync(join(root,'docs/authoring.md'),'utf8').replaceAll('\r\n','\n');
const json=JSON.parse(instructions.split('\x60\x60\x60json\n')[1].split('\n\x60\x60\x60')[0]);
const {prepareOpening}=await import('./openings.mjs');
assert.equal(prepareOpening(json).summary.characters,3);
console.log('Checked',allowed.size,'public files,',tracked.size-allowed.size,'private notes,',shipped.size,'package files and the example opening.');
