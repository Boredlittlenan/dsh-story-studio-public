// Build an unrelated Git history from audited, committed blobs only. Does not use a remote.
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {strict as assert} from 'node:assert';
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';

const root=fileURLToPath(new URL('.',import.meta.url));
const run=(cwd,file,args,encoding='utf8')=>execFileSync(file,args,{cwd,encoding,maxBuffer:16*1024*1024});
const git=(cwd,...args)=>run(cwd,'git',args).trim();
const npm=(cwd,...args)=>run(cwd,process.execPath,[process.env.npm_execpath,...args]);
assert.ok(process.env.npm_execpath,'Run npm run export:public');
assert.equal(git(root,'status','--porcelain','--untracked-files=no'),'','Commit changes first');
const ref=git(root,'rev-parse','HEAD');
const blob=file=>run(root,'git',['show',ref+':'+file],null);
const manifest=JSON.parse(blob('package.json'));
const {version}=manifest;
const manifestPrivate=Boolean(manifest.scripts['release:public']);
assert.match(version,/^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/);
const files=JSON.parse(blob('public-files.json'));
console.log(npm(root,'run','check:release','--silent').trim());
const snapshot=mkdtempSync(join(tmpdir(),'studio-src-'));
const prefix='dsh-story-studio-'+version;
for(const file of files){
  if(file!=='.github/workflows/release.yml')assert.match(file,/^(?:(?:ui|docs|assets)\/)?[a-zA-Z0-9._-]+$/);
  assert.ok(!['.git','.','..'].includes(file.toLowerCase()));
  const dest=join(snapshot,file);
  mkdirSync(dirname(dest),{recursive:true});
  // Do not copy either the configured lexicon or the private browser build.
  if(file==='client.js')continue;
  let data=file==='lexicon.json'?'{}\n':blob(file);
  if(file==='package.json'){
    delete manifest.scripts['release:public'];
    data=JSON.stringify(manifest,null,2)+'\n';
  }
  if(file==='.gitignore')data=data.toString().replace('!handoff/*.md','internal/');
  writeFileSync(dest,data,{flag:'wx'});
}
npm(snapshot,'ci','--ignore-scripts','--no-audit','--no-fund');
npm(snapshot,'run','build');
for(const file of files){
  if(file.endsWith('.png'))continue;
  const value=readFileSync(join(snapshot,file),'utf8');
  if(/(?:Boredlittlenan\/dsh-story-studio(?:[./'"]|$)|internal\/publish[.]mjs['"]?\s+--)/i.test(value))throw Error('Check private reference in '+file);

}
if(manifestPrivate)run(root,process.execPath,['internal/publish.mjs','--scan',snapshot]);
git(snapshot,'init','-q','-b','main');
git(snapshot,'add','-f','--',...files);
git(snapshot,'-c','user.name=Boredlittlenan','-c','user.email=80107121+Boredlittlenan@users.noreply.github.com',
  'commit','--no-gpg-sign','-qm','DSH Story Studio '+version);
assert.equal(git(snapshot,'rev-list','--count','HEAD'),'1');
assert.deepEqual(git(snapshot,'ls-tree','-r','--name-only','HEAD').split('\n').sort(),[...files].sort());
console.log(npm(snapshot,'run','check:release','--silent','--','--public').trim());
console.log(npm(snapshot,'test','--silent').trim().split('\n').slice(-8).join('\n'));
console.log(run(snapshot,process.execPath,['verify-long.mjs']).trim());
assert.equal(git(snapshot,'status','--porcelain','--untracked-files=no'),'');
console.log('Public tree',git(snapshot,'rev-parse','HEAD^{tree}'));
const parent=join(root,'dist');
mkdirSync(parent,{recursive:true});
const dest=mkdtempSync(join(parent,'public-'+version+'-'));
const zip=prefix+'-source.zip',bundle=prefix+'-clean.bundle';
git(snapshot,'archive','--format=zip','--prefix='+prefix+'/','--output='+join(dest,zip),'HEAD');
git(snapshot,'bundle','create',join(dest,bundle),'main');
git(snapshot,'bundle','verify',join(dest,bundle));
const [{filename}]=JSON.parse(npm(snapshot,'pack','--ignore-scripts','--json','--pack-destination',dest));
assert.equal(filename,'dsh-story-lab-'+version+'.tgz');
writeFileSync(join(dest,'SHA256SUMS'),[zip,bundle,filename].map(file=>{
  assert.ok(existsSync(join(dest,file)));
  return createHash('sha256').update(readFileSync(join(dest,file))).digest('hex')+'  '+file+'\n';
}).join(''));
console.log('Review the exported source before sharing. Files saved to',dest);
