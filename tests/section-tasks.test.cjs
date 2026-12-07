const {JSDOM}=require('jsdom');
const fs=require('node:fs');
const assert=require('node:assert/strict');
const {test}=require('node:test');
const source=fs.readFileSync(require('node:path').join(__dirname,'../deepseek-console/xuexitong-console.js'),'utf8');
const attach=source.slice(source.indexOf('function attachQuizAutomation(app)'),source.indexOf('function initializePlayer()'));
const quiz=`<section class="ans-attach-ct" id="quiz"><i class="ans-job-icon"></i><p>题量: 1 </p><article><h3>1【单选题】测试题干</h3><div class="option"><b>A</b><span>甲</span></div><div class="option"><b>B</b><span>乙</span></div></article><button>提交</button></section>`;
const link=`<section class="ans-attach-ct" id="link"><i class="ans-job-icon"></i><a href="https://mooc1.chaoxing.com/course-ans/outlink/redirect?linkUrl=https%3A%2F%2Fexample.com" target="_blank">资源</a></section>`;
async function waitFor(fn){for(let i=0;i<300;i++){if(fn())return;await new Promise(r=>setTimeout(r,5));}assert.fail('fixture timeout');}
function fixture(t,html,{complete=true,apiFail=false,delayed=false}={}){
 const dom=new JSDOM(html+'<button id="right1">下一节</button>',{url:'https://mooc1.chaoxing.com/mycourse/studentstudy?chapterId=1',runScripts:'outside-only'});
 const w=dom.window,d=w.document,s={api:0,submits:0,links:0,next:0,play:0,errors:[]};
 Object.defineProperty(w.HTMLElement.prototype,'innerText',{get(){return this.textContent;}});
 w.HTMLElement.prototype.getClientRects=function(){return this.isConnected&&!this.closest('[hidden]')?[{}]:[];};
 w.HTMLElement.prototype.scrollIntoView=function(){};
 w.setTimeout=fn=>setTimeout(fn,1);w.AbortSignal=AbortSignal;
 w.console={log(){},warn(){},error(...args){s.errors.push(args);}};
 w.fetch=async()=>{s.api++;if(delayed)await new Promise(r=>s.resolve=r);return {ok:!apiFail,status:502,json:async()=>apiFail?{error:'mock failure'}:{answers:[{id:1,letters:['B']}]}};};
 w.eval(`const PAGE=window;const LOCAL_URL='http://localhost';const LOCAL_TOKEN='test';${attach};window.attach=attachQuizAutomation;`);
 const app={destroy(){},_isChapterTest:()=>false,_clearCheckInterval(){},_currentStepTitle:()=> '视频',_getVideoEl:()=>({}),_initCellData(){},play(){s.play++;}};
 w.attach(app);
 d.querySelectorAll('.option').forEach(el=>el.onclick=()=>el.setAttribute('aria-checked','true'));
 if(d.querySelector('#quiz button'))d.querySelector('#quiz button').onclick=()=>{s.submits++;if(complete)d.querySelector('#quiz').classList.add('ans-job-finished');};
 if(d.querySelector('#link a'))d.querySelector('#link a').onclick=e=>{e.preventDefault();s.links++;if(complete)d.querySelector('#link').classList.add('ans-job-finished');};
 d.querySelector('#right1').onclick=()=>{s.next++;w.history.pushState({},'','?chapterId=2');};
 t.after(()=>{app.destroy();w.close();});return {app,s,d,w};
}
test('same-page quiz then external task then next video',async t=>{
 const {app,s}=fixture(t,quiz+link);assert.equal(app.inspectSectionTasks().length,2);
 app.nextUnit();app.nextUnit();await waitFor(()=>s.play);
 assert.deepEqual([s.api,s.submits,s.links,s.next],[1,1,1,1]);assert.equal(s.errors.length,0);
});
test('completed tasks are not repeated',async t=>{
 const {app,s}=fixture(t,(quiz+link).replaceAll('class="ans-attach-ct"','class="ans-attach-ct ans-job-finished"'));
 app.nextUnit();await waitFor(()=>s.play);assert.deepEqual([s.api,s.submits,s.links,s.next],[0,0,0,1]);
});
test('unknown task stops before next',async t=>{
 const {app,s}=fixture(t,'<section class="ans-attach-ct"><i class="ans-job-icon"></i>未知资源</section>');
 app.nextUnit();await waitFor(()=>s.errors.length);assert.equal(s.next,0);
});
test('click alone is not completion; no repeated external click',async t=>{
 const {app,s}=fixture(t,link,{complete:false});app.nextUnit();await waitFor(()=>s.errors.length);
 app.retrySectionTasks();await waitFor(()=>s.errors.length===2);assert.equal(s.links,1);assert.equal(s.next,0);
});
test('API failure does not submit or advance',async t=>{
 const {app,s}=fixture(t,quiz,{apiFail:true});app.nextUnit();await waitFor(()=>s.errors.length);
 assert.equal(s.submits,0);assert.equal(s.next,0);
});
test('changed question discards delayed response',async t=>{
 const {app,s,d}=fixture(t,quiz,{delayed:true});app.nextUnit();await waitFor(()=>s.resolve);
 d.querySelector('h3').textContent='1【单选题】新的题干';s.resolve();await waitFor(()=>s.errors.length);
 assert.equal(s.submits,0);assert.equal(s.next,0);
});
test('manual navigation discards delayed response',async t=>{
 const {app,s,w}=fixture(t,quiz,{delayed:true});app.nextUnit();await waitFor(()=>s.resolve);
 w.history.pushState({},'','?chapterId=3');s.resolve();await waitFor(()=>s.errors.length);assert.equal(s.submits,0);
});


test('unclassified confirmation dialog submits once without another API call',async t=>{
 const {app,s,d}=fixture(t,quiz);
 d.querySelector('#quiz button').onclick=()=>{
  s.submits++;
  const modal=d.createElement('div');modal.className='custom-confirm';
  modal.innerHTML='<h2>提示</h2><p>确认提交？</p><div><a>取消</a><a>提交</a></div>';
  modal.querySelectorAll('a')[1].onclick=()=>{s.confirmed=(s.confirmed||0)+1;d.querySelector('#quiz').classList.add('ans-job-finished');modal.remove();};
  d.body.append(modal);
 };
 app.nextUnit();await waitFor(()=>s.play);
 assert.deepEqual([s.api,s.submits,s.confirmed,s.next],[1,1,1,1]);
});

test('external click runs handler but suppresses default navigation and window.open',async t=>{
 const {app,s,d,w}=fixture(t,link);
 let opened=0,cancelled=false;
 const originalOpen=()=>{opened++;return null;};w.open=originalOpen;
 d.querySelector('#link a').onclick=e=>{
  cancelled=e.defaultPrevented;s.links++;
  w.open('https://example.com','_blank');
  d.querySelector('#link').classList.add('ans-job-finished');
 };
 app.nextUnit();await waitFor(()=>s.play);
 assert.equal(cancelled,true);assert.equal(opened,0);assert.equal(s.links,1);assert.equal(s.next,1);
 assert.equal(w.open,originalOpen);
});
