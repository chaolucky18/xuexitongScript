import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
const coreSource=readFileSync(new URL('../quiz-core.cjs',import.meta.url),'utf8').replace('module.exports = createQuizCore();','');
const assistant=readFileSync(new URL('../review-assistant.js',import.meta.url),'utf8');
const submit=readFileSync(new URL('../submit-helper.cjs',import.meta.url),'utf8').replace('module.exports = createSubmissionHelper;','');
const flowPath=new URL('../learning-flow.cjs',import.meta.url);
let flow='';try {flow=readFileSync(flowPath,'utf8').replace('module.exports = createLearningFlow;','');} catch {}
function setup({tabs=true,pdf=false}={}) {
 const dom=new JSDOM(`${tabs?'<div class="prev_title" title="4.2 章节标题">4.2 章节标题</div><ul><li class="active"><div class="prev_white"><span>1</span><span>视频</span></div></li><li><div class="prev_white"><span>2</span><span>章节测验</span></div></li></ul>':''}<main>${pdf?'<div class="ans-attach-ct"><iframe class="ans-attach-online insertdoc-online-pdf"></iframe></div>':''}</main>`,{url:'https://mooc1.chaoxing.com/mycourse/studentstudy?chapterId=101',runScripts:'outside-only'});
 const w=dom.window;
 w.Element.prototype.getClientRects=()=>[{width:100,height:20}];
 let next=0,opens=0,plays=0;
 w.__xuexitongPlayerV3={_scriptRunning:true,_clearCheckInterval(){},play(){plays++;},nextUnit(){if(w.__xuexitongDeepSeekReview.beforeNext?.())return;next++;}};
 w.fetch=async url=>({ok:true,json:async()=>url.endsWith('/health')?{configured:true}:{answers:[{id:1,letters:['A']}]}});
 const tabElements=[...w.document.querySelectorAll('.prev_white')];
 tabElements.forEach((el,i)=>el.onclick=()=>{tabElements.forEach(t=>t.parentElement.classList.remove('active'));el.parentElement.classList.add('active');if(i===1)opens++;});
 w.eval(`(function(){${coreSource}\n${submit}\n${flow}\n${assistant}})()`);
 return {w,tabElements,stats:()=>({next,opens,plays}),close:()=>w.close(),grade(){w.document.querySelector('main').innerHTML='<p>章节测验 已完成 第1次作答 本次成绩 100 分 我的答案：A</p>';}};
}
{
 const p=setup();
 p.w.__xuexitongPlayerV3.nextUnit();
 assert.equal(p.stats().next,0,'Video end must not skip its quiz');
 assert.equal(p.stats().opens,1,'Video end must click the chapter quiz tab');
 p.w.__xuexitongPlayerV3.nextUnit();assert.equal(p.stats().opens,1,'Repeated end signals must not reopen quiz');
 p.w.__xuexitongDeepSeekReview.scan();assert.equal(p.stats().next,0,'Unloaded quiz must hold navigation');
 p.grade();p.w.__xuexitongDeepSeekReview.scan();
 assert.equal(p.stats().next,1,'Only confirmed quiz completion permits next section');
 p.w.__xuexitongDeepSeekReview.scan();assert.equal(p.stats().next,1,'Completed grade must not advance twice');
 p.w.__xuexitongPlayerV3.nextUnit();assert.equal(p.stats().next,1,'A delayed second end callback must not advance twice before the URL changes');
 p.close();
}
console.log('PASS: video end opens quiz once, waits for completion and advances once');
{
 const p=setup({tabs:false});p.w.__xuexitongPlayerV3.nextUnit();assert.equal(p.stats().next,1);p.close();
}
console.log('PASS: sections without a quiz keep ordinary next-section navigation');
{
 const p=setup();p.w.__xuexitongPlayerV3.nextUnit();p.w.__xuexitongDeepSeekReview.stop();p.grade();p.w.__xuexitongDeepSeekReview.scan();assert.equal(p.stats().next,0);p.close();
}
console.log('PASS: stop cancels pending quiz navigation');
{
 const p=setup();p.w.__xuexitongPlayerV3.nextUnit();p.grade();p.w.history.replaceState({},'', '?chapterId=102');p.tabElements[0].click();p.w.__xuexitongDeepSeekReview.scan();assert.equal(p.stats().next,0,'Old grade cannot advance a newly selected section');p.close();
}
console.log('PASS: a stale grade cannot advance another section');

{
 const p=setup({pdf:true});
 const doc=p.w.document;
 const assistant=p.w.__xuexitongDeepSeekReview;
 const viewer=doc.querySelector('iframe.insertdoc-online-pdf').contentDocument;
 const scroller=viewer.documentElement;
 Object.defineProperty(viewer,'scrollingElement',{value:scroller});
 Object.defineProperties(scroller,{clientHeight:{value:500},scrollHeight:{value:1800}});
 let now=Date.now();
 p.w.Date.now=()=>now;
 assistant.scan();
 assert.ok(scroller.scrollTop > 0 && scroller.scrollTop < 1300,'The PDF should scroll one viewport at a time');
 assert.equal(p.stats().opens,0,'An unfinished document must not be skipped');
 for(let step=0;step<4;step++){now+=1500;assistant.scan();}
 assert.equal(scroller.scrollTop,1300);
 assert.equal(p.stats().opens,0,'Reaching the bottom must still wait for the platform');
 assert.match(doc.querySelector('#xuexitong-deepseek-review-panel').textContent,/已翻到末尾.*确认完成/);
 doc.querySelector('.ans-attach-ct').classList.add('ans-job-finished');
 assistant.scan();assistant.scan();
 assert.deepEqual(p.stats(),{next:0,opens:1,plays:0},'A completed document must open its quiz once');
 p.grade();assistant.scan();
 assert.deepEqual(p.stats(),{next:1,opens:1,plays:0},'After the grade the assistant must advance without replaying the content');
 p.close();
}
console.log('PASS: a confirmed PDF task opens its quiz once and advances after completion');

{
 const p=setup({pdf:true});
 const doc=p.w.document;
 doc.body.insertAdjacentHTML('beforeend','<div id="coursetree"><div id="cur101" class="posCatalog_active"><span class="icon_Completed prevTips">已完成</span></div></div>');
 const viewer=doc.querySelector('iframe.insertdoc-online-pdf').contentDocument;
 const scroller=viewer.documentElement;
 Object.defineProperty(viewer,'scrollingElement',{value:scroller});
 Object.defineProperties(scroller,{clientHeight:{value:500},scrollHeight:{value:1800}});
 const assistant=p.w.__xuexitongDeepSeekReview;
 assistant.scan();
 assert.equal(p.stats().next,0,'The PDF still needs to reach the bottom');
 scroller.scrollTop=1300;
 assistant.scan();assistant.scan();
 assert.deepEqual(p.stats(),{next:1,opens:0,plays:0},'The current completed chapter can advance without a separate PDF marker');
 p.close();
}
console.log('PASS: a PDF at the bottom can advance when the current chapter is already complete');

{
 const p=setup({pdf:true});
 const doc=p.w.document;
 const frame=doc.querySelector('iframe.insertdoc-online-pdf');
 frame.setAttribute('data',JSON.stringify({objectid:'supplemental-pdf',_jobid:'editor-id'}));
 p.w.mArg={attachments:[{type:'document',property:{objectid:'supplemental-pdf',_jobid:'editor-id'}}]};
 const scroller=frame.contentDocument.documentElement;
 Object.defineProperty(frame.contentDocument,'scrollingElement',{value:scroller});
 Object.defineProperties(scroller,{clientHeight:{value:500},scrollHeight:{value:1800}});
 const assistant=p.w.__xuexitongDeepSeekReview;
 assistant.scan();
 assert.equal(p.stats().opens,0,'Supplemental reading must reach its actual bottom first');
 scroller.scrollTop=1300;
 assistant.scan();assistant.scan();
 assert.deepEqual(p.stats(),{next:0,opens:1,plays:0},
  'Supplemental PDF reading must open the remaining quiz while the chapter is incomplete');
 p.grade();assistant.scan();assistant.scan();
 assert.deepEqual(p.stats(),{next:1,opens:1,plays:0},
  'The grade must complete the flow without waiting for the old PDF marker or advancing twice');
 p.close();
}
console.log('PASS: supplemental PDF at its bottom opens the remaining quiz before the chapter is complete');

{
 const p=setup({pdf:true});
 const doc=p.w.document;
 const frame=doc.querySelector('iframe.insertdoc-online-pdf');
 frame.setAttribute('data',JSON.stringify({objectid:'required-pdf'}));
 p.w.mArg={attachments:[{type:'document',jobid:'required-task',property:{objectid:'required-pdf'}}]};
 const scroller=frame.contentDocument.documentElement;
 Object.defineProperty(frame.contentDocument,'scrollingElement',{value:scroller});
 Object.defineProperties(scroller,{clientHeight:{value:500},scrollHeight:{value:1800}});
 scroller.scrollTop=1300;
 const assistant=p.w.__xuexitongDeepSeekReview;
 assistant.scan();
 assert.equal(p.stats().opens,0,'A registered document task must wait for platform confirmation');
 doc.querySelector('.ans-attach-ct').classList.add('ans-job-finished');
 assistant.scan();assistant.scan();
 assert.equal(p.stats().opens,1,'Platform completion permits opening the quiz');
 p.close();
}
console.log('PASS: registered PDF tasks still require the platform completion marker');

{
 const p=setup({pdf:true});
 const doc=p.w.document;
 const first=doc.querySelector('iframe.insertdoc-online-pdf');
 const second=doc.createElement('iframe');
 second.className='insertdoc-online-pdf';
 const card=doc.createElement('div');
 card.className='ans-attach-ct';
 card.appendChild(second);
 doc.querySelector('main').appendChild(card);
 p.w.mArg={attachments:[]};
 for(const [i,frame] of [first,second].entries()) {
  frame.setAttribute('data',JSON.stringify({objectid:'pdf-'+i}));
  p.w.mArg.attachments.push({type:'document',property:{objectid:'pdf-'+i}});
  const scroller=frame.contentDocument.documentElement;
  Object.defineProperty(frame.contentDocument,'scrollingElement',{value:scroller});
  Object.defineProperties(scroller,{clientHeight:{value:500},scrollHeight:{value:1800}});
 }
 first.contentDocument.scrollingElement.scrollTop=1300;
 const assistant=p.w.__xuexitongDeepSeekReview;
 assistant.scan();
 assert.equal(p.stats().opens,0,'All supplemental documents must be read before opening the quiz');
 second.contentDocument.scrollingElement.scrollTop=1300;
 const otherTask=doc.createElement('div');
 otherTask.className='ans-attach-ct';
 doc.querySelector('main').appendChild(otherTask);
 assistant.scan();
 assert.equal(p.stats().opens,0,'Another pending attachment must still hold navigation');
 otherTask.classList.add('ans-job-finished');
 assistant.scan();assistant.scan();
 assert.equal(p.stats().opens,1,'Open the quiz after all reading and the other task are complete');
 p.close();
}
console.log('PASS: all PDFs and other pending attachments are checked before opening the quiz');

for(const height of [600,400]) {
 const p=setup({pdf:true}), doc=p.w.document;
 const frame=doc.querySelector('iframe.insertdoc-online-pdf');
 frame.setAttribute('data',JSON.stringify({objectid:'short-pdf'}));
 p.w.mArg={attachments:[{type:'document',property:{objectid:'short-pdf'}}]};
 const viewer=frame.contentDocument;
 viewer.defaultView.Element.prototype.getClientRects=()=>[{width:500,height:500}];
 viewer.body.innerHTML='<img alt="Document page">';
 const image=viewer.querySelector('img'); let loaded=false;
 Object.defineProperties(image,{complete:{get:()=>loaded},naturalWidth:{value:500},naturalHeight:{value:500}});
 Object.defineProperty(viewer,'scrollingElement',{value:viewer.documentElement});
 Object.defineProperties(viewer.documentElement,{clientHeight:{value:600},scrollHeight:{value:height}});
 const assistant=p.w.__xuexitongDeepSeekReview;
 assistant.scan();
 assert.equal(p.stats().opens,0,'A short document must still wait for its page image to load');
 loaded=true;assistant.scan();assistant.scan();
 assert.equal(p.stats().opens,1,'A fully loaded document that fits the viewport can open its quiz');
 p.close();
}
console.log('PASS: loaded short PDFs continue while unloaded short PDFs wait');

{
 const p=setup({pdf:true}),doc=p.w.document;
 const frame=doc.querySelector('iframe.insertdoc-online-pdf');
 frame.setAttribute('data',JSON.stringify({objectid:'short-pages',pagenum:2}));
 p.w.mArg={attachments:[{type:'document',property:{objectid:'short-pages'}}]};
 const viewer=frame.contentDocument;
 viewer.defaultView.Element.prototype.getClientRects=()=>[{width:500,height:200}];
 viewer.body.innerHTML='<img><img><img>';
 const images=[...viewer.querySelectorAll('img')];let secondLoaded=false;
 for(const [index,image] of images.entries()) Object.defineProperties(image,{
  complete:{get:()=>index!==1||secondLoaded},naturalWidth:{value:index===2?24:500},naturalHeight:{value:index===2?24:500}});
 Object.defineProperty(viewer,'scrollingElement',{value:viewer.documentElement});
 Object.defineProperties(viewer.documentElement,{clientHeight:{value:600},scrollHeight:{value:600}});
 const assistant=p.w.__xuexitongDeepSeekReview;
 assistant.scan();assert.equal(p.stats().opens,0,'An icon and the first page cannot stand in for the second page');
 secondLoaded=true;assistant.scan();
 assert.equal(p.stats().opens,1,'Every short document page must be loaded');
 p.close();
}
console.log('PASS: short PDF readiness checks every page and excludes reader icons');

{
 const p=setup({pdf:true,tabs:false});
 const frame=p.w.document.querySelector('iframe.insertdoc-online-pdf');
 frame.className='ans-attach-online insertdoc-online-ppt';
 const wrapper=frame.contentDocument;
 wrapper.defaultView.Element.prototype.getClientRects=()=>[{width:900,height:546}];
 wrapper.body.innerHTML='<iframe id="panView"></iframe>';
 const viewer=wrapper.querySelector('#panView').contentDocument;
 const scroller=viewer.documentElement;
 Object.defineProperty(viewer,'scrollingElement',{value:scroller});
 Object.defineProperties(scroller,{clientHeight:{value:546},scrollHeight:{value:3200}});
 const assistant=p.w.__xuexitongDeepSeekReview;
 assert.equal(assistant.handleDocumentStep(),true,'A PPT in the document reader is handled by the reading flow');
 assert.equal(scroller.scrollTop,464,'Scroll the inner PPT reader, leaving the outer page in place');
 scroller.scrollTop=2654;
 assistant.scan();
 assert.equal(p.stats().next,0,'Reaching the end does not complete a required PPT by itself');
 frame.closest('.ans-attach-ct').classList.add('ans-job-finished');
 assistant.scan();
 assert.equal(p.stats().next,1,'A platform-confirmed PPT advances once');
 p.close();
}
console.log('PASS: PPTs scroll in the nested reader and wait for the platform completion marker');
