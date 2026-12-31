// Development only. The real plugin never creates a model client or launches a server.
import {mkdtempSync,rmSync,existsSync,writeFileSync} from 'node:fs';
import {execFileSync,spawn} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join,dirname,resolve,basename} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createServer} from 'node:http';
import {once} from 'node:events';

function desktopInstall(){
  const standard=[process.env.ProgramFiles,process.env['ProgramFiles(x86)'],
    process.env.LOCALAPPDATA&&join(process.env.LOCALAPPDATA,'Programs')].filter(Boolean)
    .map(dir=>join(dir,'DeepSeek Harness')).find(dir=>existsSync(join(dir,'DeepSeek Harness.exe')));
  if(standard||process.platform!=='win32')return standard;
  // Only look for this app's registered location. A path argument always takes precedence.
  try{
    const shell=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
    const query=String.raw`[Console]::OutputEncoding=[Text.Encoding]::UTF8
      Get-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*','HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*' -ErrorAction SilentlyContinue |
      Where-Object { $_.DisplayName -eq 'DeepSeek Harness' -and $_.InstallLocation } |
      Select-Object -First 1 -ExpandProperty InstallLocation`;
    return execFileSync(shell,['-NoProfile','-NonInteractive','-Command',query],
      {encoding:'utf8',windowsHide:true,timeout:6000,stdio:['ignore','pipe','ignore']}).trim();
  }catch{return undefined}
}

export async function preview(install=desktopInstall(),peers=[]){
  if(!install)throw Error('没有找到 DeepSeek Harness。请指定桌面应用安装目录或 @deepseek-ai/dsh 包目录。');
  install=resolve(install);
  const desktop=existsSync(join(install,'DeepSeek Harness.exe'));
  const bin=desktop?join(install,'DeepSeek Harness.exe'):process.execPath;
  const cli=desktop?join(install,'resources',existsSync(join(install,'resources/app/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js'))?'app':'app.asar','dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js'):join(install,'lib/bin.js');
  const npm=process.env.npm_execpath??join(dirname(process.execPath),process.platform==='win32'?'node_modules/npm/bin/npm-cli.js':'../lib/node_modules/npm/bin/npm-cli.js');
  if(!desktop&&!existsSync(cli)||!existsSync(npm))throw Error('本机试演需要 DSH 桌面版或 CLI 安装目录、Node 24 与 npm。');
  const base=mkdtempSync(join(tmpdir(),'dsh-story-preview-'));
  const args=['--expose-internals',cli];
  const opt={cwd:base,windowsHide:true,env:{SystemRoot:process.env.SystemRoot,PATH:process.env.PATH,
    HOME:base,USERPROFILE:base,TEMP:base,TMP:base,APPDATA:base,LOCALAPPDATA:base,
    DSH_HOME:join(base,'dsh'),ELECTRON_RUN_AS_NODE:'1'},encoding:'utf8',timeout:45000};
  function remove(){
    if(dirname(base)===resolve(tmpdir())&&basename(base).startsWith('dsh-story-preview-'))
      rmSync(base,{recursive:true,force:true,maxRetries:5});
  }
  try{
    if(process.platform==='linux'){
      // Keep the host's first-run workspace inside the disposable profile.
      opt.env.XDG_CONFIG_HOME=base;
      writeFileSync(join(base,'user-dirs.dirs'),'XDG_DOCUMENTS_DIR="$HOME/Documents"\n');
    }
    for(const cwd of [...peers,dirname(fileURLToPath(import.meta.url))]){
      const name=execFileSync(process.execPath,[npm,'pack','--silent','--ignore-scripts','--pack-destination',base],
        {cwd,windowsHide:true,encoding:'utf8'}).trim();
      const flags=peers.includes(cwd)?[]:['--offline'];
      execFileSync(bin,[...args,'plugin','--profile','web','add',...flags,'--ignore-scripts',join(base,name)],opt);
    }
  }catch(e){remove();throw e}
  const server=createServer(async(req,res)=>{
    const chunks=[];
    for await (const chunk of req)chunks.push(chunk);
    if(req.method!=='POST'){res.writeHead(404).end();return}
    let data;
    try{data=JSON.parse(Buffer.concat(chunks).toString())}catch{res.writeHead(400).end();return}
    const raw=JSON.stringify(data);
    const directing=raw.includes('多人故事的导演'),acting=raw.includes('你只演资料指定');
    const text=raw.includes('正在私下通讯的角色')?JSON.stringify({text:'我在站外等你，到了告诉我。等交接铃响起，我会通知你。'}):
      raw.includes('独自行动的角色')?JSON.stringify({place:'放映室',action:'我从旧片盒里找出了那张存根，把编号抄在手心。',seek:true}):
      directing&&raw.includes('秦禾')?JSON.stringify({version:1,scene:'门厅只亮着一盏黄灯。',cast:['秦禾'],newActors:[],elsewhere:'方理',changes:[]}):
      acting&&raw.includes('秦禾')?'对白｜第一排还空着，先进去坐吧。':
      directing?JSON.stringify({version:1,scene:'暮色落在老车站的玻璃窗上。',newActors:[
      {name:'宁珂',card:'车站值班员，熟悉末班车时刻。'},{name:'周扬',card:'末班车司机，刚刚检完票。'}
    ].filter(a=>!raw.includes(a.name)),cast:['宁珂','周扬'],changes:[]}):acting?
      raw.indexOf('周扬')<raw.indexOf('宁珂')?'动作｜他扶住车门。\n对白｜还有五分钟。':
        '动作｜她合上值班簿。\n内心｜那张车票原来还在。\n情绪｜紧张\n对白｜末班车还没开，先在里面等吧。':'末班车';
    const msg=req.url.includes('messages');
    res.writeHead(200,{'content-type':'text/event-stream'});
    const write=(type,props)=>res.write('event: '+type+'\ndata: '+JSON.stringify({type,...props})+'\n\n');
    if(msg){
      write('message_start',{message:{id:'demo',type:'message',role:'assistant',model:data.model,content:[],usage:{input_tokens:60,cache_read_input_tokens:180,output_tokens:0}}});
      write('content_block_start',{index:0,content_block:{type:'text',text:''}});
      for(let i=0;i<text.length;i+=6){write('content_block_delta',{index:0,delta:{type:'text_delta',text:text.slice(i,i+6)}});await new Promise(r=>setTimeout(r,45))}
      write('content_block_stop',{index:0});
      write('message_delta',{delta:{stop_reason:'end_turn',stop_sequence:null},usage:{output_tokens:10}});
      write('message_stop',{});
    }else{
      for(const chunk of [{delta:{role:'assistant',content:text},finish_reason:null},{delta:{},finish_reason:'stop'}]){
        res.write('data: '+JSON.stringify({id:'demo',created:1,object:'chat.completion.chunk',model:data.model,choices:[{index:0,...chunk}],
          usage:{prompt_tokens:240,completion_tokens:32,total_tokens:272,prompt_tokens_details:{cached_tokens:180}}})+'\n\n');
      }
      res.write('data: [DONE]\n\n');
    }
    res.end();
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');


  // Dummy credentials belong only to this disposable Web profile and loopback fixture.
  const child=spawn(bin,[...args,'--profile','web','--no-open','--host','127.0.0.1','--port','0'],{
    ...opt,timeout:0,env:{...opt.env,DEEPSEEK_BASE_URL:'http://127.0.0.1:'+server.address().port,DEEPSEEK_API_KEY:'local-test-only'}});
  const stopped=once(child,'close').finally(()=>{server.closeAllConnections();server.close();remove()});
  const close=()=>{child.kill();return stopped};
  const url=await new Promise((ok,fail)=>{
    const timeout=setTimeout(()=>{child.kill();fail(Error('DSH 试演启动超时'))},45000);
    const read=data=>{
      const match=String(data).match(/http:\/\/127\.0\.0\.1:\d+[^\s]*/);
      if(match){clearTimeout(timeout);ok(match[0])}
    };
    child.stdout.on('data',read);child.stderr.on('data',read);
    child.once('close',()=>{clearTimeout(timeout);fail(Error('DSH 启动失败'))});
  });
  return {url,close,stopped};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])){
  const {url,close,stopped}=await preview(process.argv.slice(2).find(a=>!a.startsWith('--')));
  console.log('临时 DSH 试演，使用本机模拟回复。退出后清除试演数据。打开地址后点击输入框旁的书本，在此会话启用故事。');
  console.log(url);
  if(process.argv.includes('--open')&&process.platform==='win32')spawn('rundll32.exe',['url.dll,FileProtocolHandler',url],{windowsHide:true,stdio:'ignore'}).unref();
  process.once('SIGINT',close);process.once('SIGTERM',close);
  await stopped;
}
