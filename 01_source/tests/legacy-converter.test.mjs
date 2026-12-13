import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import '../tools/legacy-converter/core.js';
const C=globalThis.KptcLegacyConverter;
function line({day='05',start='',end='',category='MEETING',title='Test',location='Room A',memo='',days='',flags='0000',colors=''}={}){
  const base=day+start.padEnd(5)+end.padEnd(5)+category.padEnd(14)+flags+title.padEnd(40)+location.padEnd(40);
  return Buffer.from(base+(memo||days||colors?(memo||'000'):'')+days+colors,'ascii');
}
const file=(path,...rows)=>({path,bytes:Buffer.concat(rows.flatMap(row=>[Buffer.from(row),Buffer.from('\r\n')]))});
const map={'user-A':'m6','user-B':'m7'};
test('category conversion keeps only the six specified names; everything else is その他',()=>{
  assert.deepEqual(C.allowedCategories,['休暇','機器点検','機器利用','キャンセル待ち','所内会議','出張・外出']);
  for(const category of C.allowedCategories)assert.equal(C.normalizeCategory(category),category);
  for(const category of ['お客様相談室','会議','出張','休暇機器点検','その他','','未知の分類'])assert.equal(C.normalizeCategory(category),'その他');
  const result=C.convert([file('user-A/202704.sch',line({category:'',title:'First'}),line({category:'UNKNOWN',title:'Second'}))],map);
  assert.deepEqual(result.errors,[]);assert.deepEqual(result.schedules.map(s=>s.category),['その他','その他']);
  assert.deepEqual(result.categoryConversions,[{from:'',to:'その他',count:1},{from:'UNKNOWN',to:'その他',count:1}]);
});
test('SHA-256 is stable for strings and original bytes',()=>{
  for(const value of ['', 'abc', '日本語', 'x'.repeat(1000), new Uint8Array([0,255,128,1])])assert.equal(C.sha256(value),createHash('sha256').update(value).digest('hex'));
});
test('folder/month matching, all-day, inclusive multi-day and year rollover',()=>{
  const files=[file('user-A/202712.sch',line({day:'31',days:'02',flags:'3000'})),file('user-B/202704.sch',line({start:'09:00',end:'12:00'}))];
  const result=C.convert(files,map);
  assert.deepEqual(result.errors,[]);assert.equal(result.schedules.length,2);
  const a=result.schedules.find(item=>item.memberId==='m6');assert.equal(a.date,'2027-12-31');assert.equal(a.endDate,'2028-01-01');assert.equal(a.timePreset,'all-day');assert.equal(a.start,'00:00');assert.equal(a.end,'23:59');
  const b=result.schedules.find(item=>item.memberId==='m7');assert.equal(b.location,'Room A');assert.equal(b.endDate,b.date);
  assert.deepEqual(C.convert([...files].reverse(),map).schedules,result.schedules);
  const renamed=[{...files[0],path:'another-folder/202712.sch'}];
  assert.equal(C.convert(renamed,{'another-folder':'m6'}).schedules[0].id,a.id,'ID independent of directory-selection root');
});
test('v2 IDs survive row insertion, deletion, blank lines and reordering',()=>{
  const first=line({title:'First'}),second=line({title:'Second',day:'06'}),added=line({title:'Added',day:'07'});
  const run=rows=>C.convert([file('user-A/202704.sch',...rows)],map);
  const original=run([first,second]);assert.deepEqual(original.errors,[]);
  const expected=new Map(original.schedules.map(s=>[s.title,s.id]));
  for(const rows of [[second,first],[added,first,second],[Buffer.alloc(0),second,Buffer.alloc(0),first],[second]]){
    const result=run(rows);assert.deepEqual(result.errors,[]);
    for(const item of result.schedules)if(expected.has(item.title))assert.equal(item.id,expected.get(item.title));
  }
  const item=original.schedules[0];
  assert.equal(item.id,'legacy-v2-'+createHash('sha256').update(JSON.stringify([item.memberId,item.date,item.endDate,item.start,item.end,item.title])).digest('hex'));
});
test('blank times normalize before ID generation; partial blanks preserve the entered side',()=>{
  const run=options=>C.convert([file('user-A/202704.sch',line(options))],map);
  const blank=run({}),explicit=run({start:'00:00',end:'23:59'});
  assert.deepEqual(blank.errors,[]);assert.deepEqual(explicit.errors,[]);
  assert.equal(blank.schedules[0].id,explicit.schedules[0].id);
  assert.equal(blank.schedules[0].timePreset,'all-day');assert.equal(blank.schedules[0].start,'00:00');assert.equal(blank.schedules[0].end,'23:59');
  assert.deepEqual(blank.warnings,[]);
  for(const [value,times,warning] of [[{start:'09:00'},['09:00','23:59'],/終了時刻を23:59/],[{end:'12:00'},['00:00','12:00'],/開始時刻を00:00/]]){
    const result=run(value);assert.deepEqual(result.errors,[]);
    assert.equal(result.schedules[0].start,times[0]);assert.equal(result.schedules[0].end,times[1]);assert.equal(result.schedules[0].timePreset,'custom');
    assert.equal(result.warnings.length,1);assert.match(result.warnings[0],warning);
    const filled=run({start:times[0],end:times[1]});assert.deepEqual(result.schedules,filled.schedules,'Filled and explicitly entered times yield identical schedules and IDs');
  }
  for(const value of [{start:'25:00'},{end:'25:00'},{start:'23:59'},{end:'00:00'}]){const bad=run(value);assert.ok(bad.errors.length);assert.equal(bad.schedules.length,0);}
});
test('each identity field changes the ID, while category, place, memo and flags do not',()=>{
  const base=line({start:'09:00',end:'12:00',memo:'001'});
  const id=(row,member='e001',memo='Original memo')=>C.convert([file('user-A/202704.sch',row),file('user-A/202704.dtl','001,'+memo)],{'user-A':member}).schedules[0].id;
  const original=id(base);
  for(const variation of [{day:'06'},{days:'02'},{start:'10:00'},{end:'11:00'},{title:'Changed'}])assert.notEqual(id(line({start:'09:00',end:'12:00',memo:'001',...variation})),original);
  assert.notEqual(id(base,'t001'),original);
  assert.equal(id(line({start:'09:00',end:'12:00',memo:'001',category:'OTHER',location:'Different room',flags:'3000'}),'e001','Different memo'),original);
});
test('identical identity fields fail safely instead of adding unstable suffixes',()=>{
  const result=C.convert([file('user-A/202704.sch',line(),line({location:'Different location',category:'OTHER'}))],map);
  assert.equal(result.schedules.length,0);assert.match(result.errors.join('\n'),/開始日.*終了日.*開始時刻.*終了時刻.*件名.*重複/);
  const separate=C.convert([file('user-A/202704.sch',line({start:'09:00',end:'12:00'}),line({start:'13:00',end:'17:00'}))],map);
  assert.deepEqual(separate.errors,[]);assert.equal(new Set(separate.schedules.map(s=>s.id)).size,2);
});
test('reordered conversion is skipped by the real importer, but changed metadata conflicts',()=>{
  const a=line({title:'First'}),b=line({title:'Second',day:'06'});
  const before=C.convert([file('user-A/202704.sch',a,b)],{'user-A':'e001'}).schedules;
  const after=C.convert([file('user-A/202704.sch',b,a)],{'user-A':'e001'}).schedules;
  const changed=C.convert([file('user-A/202704.sch',line({title:'First',location:'New room'}))],{'user-A':'e001'}).schedules;
  const helper=fileURLToPath(new URL('../origin/shared/public/schedule-import.php',import.meta.url));
  const output=execFileSync('php',['-r','require $argv[1]; $input=json_decode(stream_get_contents(STDIN),true); $state=["members"=>[["id"=>"e001","name"=>"test"]],"categories"=>[["name"=>"その他"]],"schedules"=>$input["before"]]; $plan=kptc_import_plan($input["after"],$state); if($plan["added"]!==0 || $plan["skipped"]!==2)exit(1); try{kptc_import_plan($input["changed"],$state);exit(2);}catch(InvalidArgumentException $error){} echo "ok";',helper],{input:JSON.stringify({before,after,changed}),encoding:'utf8'});
  assert.equal(output,'ok');
});
test('dtl references, quoted comma/newline modes and short lines',()=>{
  const sch=file('user-A/202704.sch',line({memo:'001'}));
  const dtl=file('user-A/202704.dtl',Buffer.from('001,"Hello, world",second line','ascii'));
  assert.equal(C.convert([sch,dtl],map).schedules[0].memo,'Hello, world,second line');
  assert.equal(C.convert([sch,dtl],map,{memoMode:'newline'}).schedules[0].memo,'Hello, world\nsecond line');
  const short=file('user-A/202705.sch',line().slice(0,76));
  assert.equal(C.convert([short],map).schedules[0].location,'Room A');
});
test('one invalid record blocks all JSON, references and unknown destinations fail',()=>{
  for(const bad of [line({day:'32'}),line({start:'25:00'}),line({start:'13:00',end:'09:00'}),line({days:'00'}),line({memo:'999'}),line({title:''}),line({days:'x2'}),line({day:'29'})]){
    const month=bad===undefined?'202704':'202702';
    const result=C.convert([file('user-A/'+month+'.sch',line(),bad)],map);assert.ok(result.errors.length);assert.equal(result.schedules.length,0);
  }
  assert.ok(C.convert([file('user-A/202704.sch',line())],{}).errors.length);
  assert.ok(C.convert([file('user-A/202704.sch',line())],map,{knownMembers:['m8']}).errors.length);
  assert.ok(C.convert([file('user-A/202704.dtl','001,test')],map).errors.length);
  assert.throws(()=>C.inventory([file('user-A/202704.sch',line()),file('user-A/202704.sch',line())]),/重複/);
  assert.throws(()=>C.inventory([file('user-A/202713.sch',line())]),/日付/);
  assert.throws(()=>C.lines(new Uint8Array([239,187,191,1])),/BOM/);
  const allowed=C.convert([file('user-A/202704.sch',line({days:'00'}))],map,{zeroAsSingle:true});assert.equal(allowed.schedules.length,1);assert.equal(allowed.warnings.length,1);
});
test('CP932 byte offsets, optional colors ignored and Japanese location preserved',()=>{
  const data=line({title:'Test',days:'02',colors:'$0000FF$EEEEEE'});
  Buffer.from('8f8a93e089ef8b63','hex').copy(data,12); // 所内会議
  Buffer.from('8e8e8cb18fea8250','hex').copy(data,70); // 試験場１
  const result=C.convert([file('user-A/202704.sch',data)],map);
  assert.deepEqual(result.errors,[]);assert.equal(result.schedules[0].category,'所内会議');assert.equal(result.schedules[0].location,'試験場１');assert.equal(result.schedules[0].endDate,'2027-04-06');
});
test('split output respects both KPTC limits and imports through PHP validator',()=>{
  const item=C.convert([file('user-A/202704.sch',line())],map).schedules[0];
  const exact=C.byteLength(JSON.stringify({schedules:[item]}));
  assert.equal(C.byteLength(C.chunks([item],exact)[0]),exact);
  assert.throws(()=>C.chunks([item],exact-1),/上限/);
  const many=Array.from({length:5001},(_,i)=>({...item,id:'test-'+i}));
  for(const json of C.chunks(many)){assert.ok(C.byteLength(json)<=1048576);assert.ok(JSON.parse(json).schedules.length<=5000);}
  const split=C.chunks(many.slice(0,10),1000,5000);assert.ok(split.length>1);assert.equal(split.reduce((n,s)=>n+JSON.parse(s).schedules.length,0),10);
  const helper=fileURLToPath(new URL('../origin/shared/public/schedule-import.php',import.meta.url));
  const output=execFileSync('php',['-r','require $argv[1]; $raw=stream_get_contents(STDIN); $items=kptc_import_document($raw); $state=["members"=>[["id"=>"m6","name"=>"room"]],"categories"=>[["name"=>"その他"]],"schedules"=>[]]; echo kptc_import_plan($items,$state)["added"];',helper],{input:C.chunks([item])[0],encoding:'utf8'});
  assert.equal(output,'1');
});
test('one-sided blank times and all-day output pass the real PHP importer',()=>{
  const result=C.convert([file('user-A/202704.sch',line({title:'No start',end:'12:00'}),line({title:'No end',start:'09:00'}),line({title:'All day'}))],{'user-A':'e001'});
  assert.deepEqual(result.errors,[]);assert.equal(result.warnings.length,2);
  assert.deepEqual(result.schedules.map(s=>[s.start,s.end,s.timePreset]),[['00:00','12:00','custom'],['09:00','23:59','custom'],['00:00','23:59','all-day']]);
  const helper=fileURLToPath(new URL('../origin/shared/public/schedule-import.php',import.meta.url));
  const output=execFileSync('php',['-r','require $argv[1]; $items=kptc_import_document(stream_get_contents(STDIN)); $state=["members"=>[["id"=>"e001","name"=>"test"]],"categories"=>[["name"=>"その他"]],"schedules"=>[]]; echo kptc_import_plan($items,$state)["added"];',helper],{input:C.chunks(result.schedules)[0],encoding:'utf8'});
  assert.equal(output,'3');
});
test('standalone distribution has no network resources and embeds both scripts',async()=>{
  const html=await readFile(new URL('../../02_release/converter/KPTC_既存データJSON変換ツール.html',import.meta.url),'utf8');
  assert.match(html,/connect-src 'none'/);assert.doesNotMatch(html,/<script[^>]+src=|<link[^>]+href=|fetch\(|XMLHttpRequest|localStorage|sessionStorage/);
  assert.match(html,/KptcLegacyConverter/);assert.match(html,/JSONへ変換して内容を確認/);assert.doesNotMatch(html,/CONVERTER_STYLE|CONVERTER_SCRIPT/);
  assert.match(html,/legacy-v2-/);assert.match(html,/旧版（行番号方式）からID生成方式が変わりました/);
  assert.doesNotMatch(html,/同一内容候補|予定IDは登録先ユーザー・年月・元の行位置/);
  assert.doesNotMatch(html,/category-options|id="categories"|categoryInputs|categoryMap/);
});

test('offline UI event flow reads files, accepts mapping and downloads valid JSON; errors suppress JSON',async()=>{
  class Element {
    constructor(tag){this.tag=tag;this.children=[];this.events={};this.value='';this.checked=false;this.textContent='';}
    append(...children){this.children.push(...children);}
    replaceChildren(...children){this.children=[...children];}
    setAttribute(name,value){this[name]=value;}
    addEventListener(name,callback){this.events[name]=callback;}
    remove(){}
    click(){downloads.push({name:this.download,blob:blobs.get(this.href)});}
  }
  const nodes=new Map(),downloads=[],blobs=new Map();
  const document={getElementById(id){if(!nodes.has(id))nodes.set(id,new Element(id));return nodes.get(id);},createElement:tag=>new Element(tag),body:new Element('body')};
  document.getElementById('memo-mode').value='comma';
  const app=await readFile(new URL('../tools/legacy-converter/app.js',import.meta.url),'utf8');
  vm.runInNewContext(app,{KptcLegacyConverter:C,document,Blob,URL:{createObjectURL(blob){const url='blob:test-'+blobs.size;blobs.set(url,blob);return url;},revokeObjectURL(url){blobs.delete(url);}},setTimeout(callback){callback();return 0;}});
  const bytes=file('202704.sch',line()).bytes;
  await nodes.get('files').events.change({target:{files:[{name:'202704.sch',size:bytes.length,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)}]}});
  const user=nodes.get('members').children[0].children[2].children[0];user.value='m6';
  await nodes.get('convert').events.click();
  assert.match(nodes.get('summary').textContent,/変換完了：1件/);
  await nodes.get('downloads').children[1].events.click();
  assert.equal(downloads[0].name,'kptc-schedules-001.json');
  const parsed=JSON.parse(await downloads[0].blob.text());assert.equal(parsed.schedules[0].memberId,'m6');assert.equal(parsed.schedules[0].location,'Room A');
  user.value='';user.events.input();await nodes.get('convert').events.click();
  assert.match(nodes.get('summary').textContent,/予定JSONは出力していません/);assert.equal(nodes.get('downloads').children.length,1,'Only report download on error');
});
