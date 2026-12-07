import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
const compiled=readFileSync(new URL('../dist/学习通-DeepSeek.user.js',import.meta.url),'utf8');
const jquery=readFileSync(new URL('../node_modules/jquery/dist/jquery.js',import.meta.url),'utf8');
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const scenario=process.argv[2] || 'normal';
const multiVideo=scenario.startsWith('multi-video');
const multiRetry=scenario.startsWith('inline-multi-');
const isLearningCheck=scenario.startsWith('learning-check') || multiVideo;
const manuallyOpened=scenario==='learning-check-manual';
const pollingEnd=scenario==='learning-check-poll';
const videoLabel=isLearningCheck?'安全知识':'视频';
const quizLabel=isLearningCheck?'学习检测':'章节测验';
let rejectPlay,resolvePlay;
const pendingPlay=new Promise((resolve,reject)=>{rejectPlay=reject;resolvePlay=resolve;});
const dom=new JSDOM(`<div id="coursetree"><ul><li><div class="posCatalog_select posCatalog_active" id="cur101"><span class="posCatalog_name" title="4.2">4.2</span></div><div class="posCatalog_select" id="cur102"><span class="posCatalog_name" title="4.3">4.3</span></div></li></ul></div><div class="prev_title" title="4.2 章节标题">4.2 章节标题</div><ul id="tabs"><li class="active"><div class="prev_white"><span class="num">1</span><span class="spanText">${videoLabel}</span></div></li><li><div class="prev_white"><span class="num">2</span><span class="spanText">${quizLabel}</span></div></li></ul><iframe id="cards"></iframe>`,{url:'https://mooc1.chaoxing.com/mycourse/studentstudy?chapterId=101',runScripts:'outside-only'});
const w=dom.window;
w.console={log(){},warn(){},error(){},info(){}};
w.Element.prototype.getClientRects=()=>[{width:100,height:20}];
const intervals=new Map();let id=0;
w.setInterval=(fn,ms)=>{intervals.set(++id,{fn,ms});return id;};w.clearInterval=id=>intervals.delete(id);
let plays=0,opened=0,submitted=0,confirmed=0,next=0,answers=0,ended=false,clickAttempts=0,clock=Date.now();
w.Date.now=()=>clock;
const docs=w.document.querySelector('#cards').contentDocument;
docs.body.innerHTML='<div class="ans-attach-ct videoContainer"><iframe id="video-frame" class="ans-insertvideo-online"></iframe></div>';
const videoDoc=docs.querySelector('iframe').contentDocument;
videoDoc.body.innerHTML='<video id="video_html5_api"></video>';
for(const doc of [docs,videoDoc]) doc.defaultView.Element.prototype.getClientRects=()=>[{width:100,height:20}];
const video=videoDoc.querySelector('video');
Object.defineProperty(video,'ended',{get:()=>ended});
if(pollingEnd) Object.defineProperty(video,'paused',{get:()=>ended});
video.play=()=>{plays++;if(pollingEnd)ended=false;video.dispatchEvent(new w.Event('play'));return scenario.startsWith('play-') && plays===1 ? pendingPlay : Promise.resolve();};video.pause=()=>{};
let secondVideo, secondPlays=0, secondEnded=false;
if(multiVideo) {
 docs.body.insertAdjacentHTML('beforeend','<div class="ans-attach-ct videoContainer"><iframe class="ans-insertvideo-online"></iframe></div>');
 const secondFrame=docs.querySelectorAll('iframe')[1];
 secondFrame.scrollIntoView=()=>{};
 const secondDoc=secondFrame.contentDocument;
 secondDoc.defaultView.Element.prototype.getClientRects=()=>[{width:100,height:20}];
 secondDoc.body.innerHTML='<video id="video_html5_api"></video>';
 secondVideo=secondDoc.querySelector('video');
 Object.defineProperty(video,'readyState',{value:4});
 Object.defineProperty(secondVideo,'ended',{get:()=>secondEnded});
 secondVideo.play=()=>{secondPlays++;return Promise.resolve();};
 if(scenario==='multi-video-completed') docs.querySelector('.videoContainer').classList.add('ans-job-finished');
}
const videoTab=w.document.querySelectorAll('.prev_white')[0],quizTab=w.document.querySelectorAll('.prev_white')[1];
function activate(el){[videoTab,quizTab].forEach(t=>t.parentElement.classList.remove('active'));el.parentElement.classList.add('active');}
quizTab.onclick=()=>{
 opened++;activate(quizTab);
 // The tab switches before the iframe arrives, as on the live site.
 docs.body.innerHTML=`<p>正在加载${quizLabel}…</p>`;
};
function loadQuiz(){
 docs.defaultView.Element.prototype.getClientRects=()=>[{width:100,height:20}];
 docs.body.innerHTML='<p>题量: 1</p><section id="question"><h3>判断题</h3><p>测试问题。</p><label><input type="radio" name="q" value="A">A、对</label><label><input type="radio" name="q" value="B">B、错</label></section><button id="submit">提交</button><div id="dialogs"></div>';
 docs.querySelector('#submit').onclick=()=>{
  submitted++;docs.querySelector('#dialogs').innerHTML='<div id="popcontent">确定提交吗？</div><button id="popok">确定</button>';
  docs.querySelector('#popok').onclick=()=>{confirmed++;docs.body.innerHTML=`<p>${quizLabel} 本次成绩 100 分</p>`;};
 };
}
w.document.querySelectorAll('.posCatalog_name')[1].onclick=()=>{clickAttempts++;if(scenario==='navigation-retry' && clickAttempts===1)return;next++;w.history.replaceState({},'', '?chapterId=102');activate(videoTab);docs.body.innerHTML='<p>下一小节视频正在加载</p>';};
w.fetch=async (url, options)=>({ok:true,json:async()=>{
 if(url.endsWith('/health'))return {configured:scenario!=='inline-single-recover'};
 answers++;
 if(multiRetry) {
  const question=JSON.parse(options.body).questions[0].question;
  assert.doesNotMatch(question,/真遗憾|已答对|共 1 题/,'Player feedback must not contaminate the question');
  if(answers>1 || scenario==='inline-multi-recover') assert.match(question,/判错.*A.*B/);
  if(scenario==='inline-multi-stop' && answers>1) w.__xuexitongDeepSeekReview.stop();
  return {answers:[{id:1,letters:answers===1 && scenario!=='inline-multi-recover'?['A','B']:
   scenario==='inline-multi-repeat'?['A','B']:
   scenario==='inline-multi-fails'?(answers===2?['A','C']:['B','C']):
   scenario==='inline-multi-replace'?['A','C']:['A','B','C']}]};
 }
 return {answers:[{id:1,letters:['A']}]};
}});

w.eval(jquery);
// jsdom has no layout; the app's jQuery :visible selector needs the same visibility fixture.
w.jQuery.expr.pseudos.visible=el=>w.getComputedStyle(el).display!=='none';
w.eval(compiled);
try {
 const boot=[...intervals.values()].find(t=>t.ms===1000);assert.ok(boot);boot.fn();await sleep(20);
 assert.equal(plays,scenario==='multi-video-completed'?0:1,'Only the first unfinished video should start');
 if(multiVideo) {
  if(scenario!=='multi-video-completed') {
   assert.equal(secondPlays,0);
   docs.querySelector('.videoContainer').classList.add('ans-job-finished');
   assert.equal(w.__xuexitongPlayerV3._getVideoEl(),video,'Do not interrupt a playing video when the task is marked complete');
   ended=true;
   video.dispatchEvent(new w.Event('ended'));
   video.dispatchEvent(new w.Event('ended'));
   await sleep(1100);
  }
  assert.deepEqual({opened,next,secondPlays},{opened:0,next:0,secondPlays:1},
   'Play the second video without opening the quiz');
  secondEnded=true;
  secondVideo.dispatchEvent(new w.Event('ended'));
  await sleep(1100);
  assert.deepEqual({opened,next},{opened:1,next:0},'Only the last video end opens the quiz');
  console.log(`PASS: ${scenario} plays the remaining videos before opening 学习检测`);
 }else if(scenario.startsWith('inline-')) {
  const modern=scenario.startsWith('inline-modern-');
  const modernRecover=scenario==='inline-modern-recover';
  const alreadyAnswered=scenario==='inline-answered';
  const wrong=scenario==='inline-wrong';
  const retryFailed=scenario==='inline-retry-fails';
  const multipleFailed=scenario==='inline-multi-repeat'||scenario==='inline-multi-fails';
  const stoppedDuringRetry=scenario==='inline-multi-stop';
  const failed=wrong||retryFailed||multipleFailed||stoppedDuringRetry;
  const singleRetry=scenario==='inline-single-retry' || scenario==='inline-single-recover';
  const recover=modernRecover || scenario==='inline-single-recover' || scenario==='inline-multi-recover';
  const retry=modern || scenario==='inline-retry' || retryFailed;
  let continued=0,paused=true;
  const submittedLetters=[];
  Object.defineProperty(video,'paused',{get:()=>paused});
  video.pause=()=>{paused=true;};
  videoDoc.body.insertAdjacentHTML('beforeend',`
   <div class="ans-videoquiz"><div class="tkTopic"><h3>${wrong||multiRetry?"多选题":singleRetry?"单选题":"判断题"}</h3><p>测试随堂题。</p>
   <label><input type="${wrong||multiRetry?'checkbox':'radio'}" name="inline" value="A">A、对</label>
   <label><input type="${wrong||multiRetry?'checkbox':'radio'}" name="inline" value="B">B、错</label>
   ${singleRetry||multiRetry?'<label><input type="'+(multiRetry?'checkbox':'radio')+'" name="inline" value="C">C、第三项</label>':''}
   <div class="tkTopic_oper"><a href="#" class="ans-videoquiz-submit">提交</a>
   <a href="#" class="ans-videoquiz-continue" hidden>${modern?'继续':'继续学习'}</a>
   <span class="rightInfo ${modern?'spanHas':''}" hidden>${modern?'回答正确':'恭喜你，答对了！'}</span>
   <span class="spanNotBack" hidden>真遗憾，再接再厉！回看 分钟</span><span class="${modern?'spanNot':'spanNotBack'}" hidden>${modern?'回答错误':'真遗憾，再接再厉！'}</span></div></div></div>`);
  const overlay=videoDoc.querySelector('.ans-videoquiz');
  const submit=overlay.querySelector('.ans-videoquiz-submit');
  const proceed=overlay.querySelector('.ans-videoquiz-continue');
  const good=overlay.querySelector('.rightInfo');
  if(modern)good.classList.remove('rightInfo');
  const rejection=overlay.querySelector(modern?'.spanNot':'.spanNotBack:last-child');
  function showResult(){
   const selected=overlay.querySelector('input:checked').value;
   const multiSelection=[...overlay.querySelectorAll('input:checked')].map(e=>e.value).join('');
   const rejected=scenario==='inline-multi-fails' || (multiRetry && multiSelection!==(scenario==='inline-multi-replace'?'AC':'ABC')) || wrong || retryFailed || (retry && selected==='A') || (singleRetry && selected!=='C');
   submit.hidden=!rejected;
   proceed.hidden=rejected;
   good.hidden=rejected;
   rejection.hidden=!rejected;
  }
  submit.onclick=event=>{
   event.preventDefault();submitted++;
   submittedLetters.push(overlay.querySelector('input:checked').value);
   if((retryFailed && submitted===2) || singleRetry || multiRetry){
    rejection.hidden=true;
    w.setTimeout(showResult,20);
   }else showResult();
  };
  proceed.onclick=event=>{
   event.preventDefault();continued++;paused=false;
   // The result can stay visible for another scan during dismissal.
  };
  if(alreadyAnswered || recover){overlay.querySelector('input').checked=true;if(multiRetry)overlay.querySelectorAll('input')[1].checked=true;showResult();}
  if(modernRecover) {
   const url=new URL(w.location.href);
   const receipt=[url.origin,url.pathname,...['courseId','clazzid','cpi','chapterId'].map(name=>url.searchParams.get(name)||'')].join('|');
   w.sessionStorage.setItem('xuexitong-submit-v1:'+receipt,'pending');
  }
  w.__xuexitongDeepSeekReview.scan();
  const panel=w.document.querySelector('#xuexitong-deepseek-review-panel');
  for(let i=0;i<85 && !(failed ? stoppedDuringRetry?!w.__xuexitongDeepSeekReview.active:/已停止：.*平台判定随堂题答错/.test(panel.textContent) : continued);i++)await sleep(30);
  w.__xuexitongDeepSeekReview.scan();
  if(wrong || retryFailed || multipleFailed) assert.match(panel.textContent,/平台判定随堂题答错/);
  assert.equal(continued,failed?0:1,'Only a confirmed correct inline result should continue, once');
  assert.equal(answers,multiRetry?(recover?1:scenario==='inline-multi-fails'?3:2):wrong?2:alreadyAnswered||recover?0:1,'An existing result must not be sent to DeepSeek again');
  assert.equal(submitted,multiRetry?(recover||scenario==='inline-multi-repeat'||stoppedDuringRetry?1:scenario==='inline-multi-fails'?3:2):alreadyAnswered?0:modernRecover?1:recover?2:singleRetry?3:retry?2:1);
  if(multiRetry && !failed) assert.equal([...overlay.querySelectorAll('input:checked')].map(e=>e.value).join(''),
   scenario==='inline-multi-replace'?'AC':'ABC','Retry must apply the complete replacement combination');
  if(stoppedDuringRetry) assert.equal([...overlay.querySelectorAll('input:checked')].map(e=>e.value).join(''),'AB',
   'Stopping during model review must not apply a late replacement');
  if(singleRetry) assert.deepEqual(submittedLetters,recover?['B','C']:['A','B','C'],
   'Retry must wait for rejection and submit each option at most once');
  if(retry) assert.equal(overlay.querySelector('input:checked').value,'B');
  if(modern) assert.deepEqual(submittedLetters,modernRecover?['B']:['A','B']);
  assert.equal(paused,Boolean(failed),'Continue should resume the same video only after a correct answer');
  assert.equal(next,0,'Continuing an inline quiz must not switch chapters');
  console.log(`PASS: ${scenario} handles the player result without skipping the video`);
 }else if(scenario==='media-error') {
  const lineSource={src:'https://s2.cldisk.com/sv-s1/video/34/example/sd.mp4?token=test',type:'video/mp4',res:360};
  const lines=[{label:'公网1',net:'p1',prefix:'s2'},{label:'公网2',net:'p2',prefix:'s1'},{label:'本校',net:'s0',url:'http://219.231.0.15'}];
  let switched=null;
  const player={currentSource:()=>switched||lineSource,currentSources:()=>[switched||lineSource],currentPlayline:()=>lines[0],
   options_:{playlines:lines},getGroupedSrc:()=>({label:{'高清':[lineSource]}}),
   selectCDN(index){switched={...lineSource,src:lineSource.src.replace('s2.cldisk.com','s1.cldisk.com')};video.error=null;return this},
   src(next){switched=next;video.error=null;return this},play(){plays++;return Promise.resolve()}};
  videoDoc.defaultView.videojs={players:{video:player}};
  video.error={code:4,message:'PIPELINE_ERROR_READ'};
  videoDoc.body.insertAdjacentHTML('beforeend','<div class="vjs-error-display vjs-modal-dialog"><div class="ans-vjserrdisplay"><p>无法播放媒体。</p><label><input type="radio" name="ans-vjserrdisplay-opt" disabled>公网1</label><label><input type="radio" name="ans-vjserrdisplay-opt">公网2</label><label><input type="radio" name="ans-vjserrdisplay-opt">本校</label></div></div>');
  assert.equal(w.__xuexitongDeepSeekReview.recoverVideoLine(),true);
  assert.equal(switched.src,'https://s1.cldisk.com/sv-s1/video/34/example/sd.mp4?token=test','Media error must switch to the next enabled line');
  assert.equal(video.error,null,'Recovered source should clear the failed media state');
  Object.defineProperty(video,'paused',{get:()=>false});
  Object.defineProperty(video,'readyState',{value:4});
  const playsAfterSwitch=plays;
  w.__xuexitongDeepSeekReview.scan();
  assert.match(w.document.querySelector('#xuexitong-deepseek-review-panel').textContent,/视频已恢复播放/);
  w.__xuexitongDeepSeekReview.scan();
  assert.doesNotMatch(w.document.querySelector('#xuexitong-deepseek-review-panel').textContent,/视频播放失败/);
  assert.equal(plays,playsAfterSwitch,'Retained error markup must not restart a recovered video');
  console.log('PASS: built userscript clears failure status after media recovery');
 }else if(scenario==='iframe-replaced') {
  // A retired iframe document can keep connected video nodes even after navigation.
  const retired=w.document.implementation.createHTMLDocument('retired');
  const stale=retired.createElement('video');stale.id='video_html5_api';retired.body.appendChild(stale);
  stale.play=()=>Promise.resolve();stale.pause=()=>{};
  assert.equal(stale.isConnected,true);
  const app=w.__xuexitongPlayerV3;app._videoEl=stale;app._videoEventHandle();
  assert.equal(app._getVideoEl(),video,'Player must reacquire the current reachable video instead of a cached retired document');
  assert.equal(app._eventVideoEl,video,'End handlers must follow the live video');
  ended=true;video.dispatchEvent(new w.Event('ended'));await sleep(1100);
  assert.equal(opened,1,'The actual visible video end must open the quiz after iframe replacement');
  console.log('PASS: iframe replacement refreshes cached video and end handlers');
 }else if(scenario==='watchdog-video') {
  const assistant=w.__xuexitongDeepSeekReview;
  assistant.watchdog.observe();
  for(let i=0;i<12;i++){clock+=5000;assistant.watchdog.observe();}
  assert.equal(plays,2,'A stalled video should be resumed after 60 seconds');
  for(let i=12;i<60;i++){clock+=5000;assistant.watchdog.observe();}
  assert.equal(next,1,'Five minutes without progress should navigate to the next section');
  assert.equal(assistant.watchdog.pending()[0].id,'101');
  assert.match(w.document.querySelector('#xuexitong-watchdog-status').textContent,/待补/);
  console.log('PASS: built watchdog resumes a stalled video and persists the deferred chapter before navigation');
 }else if(scenario==='watchdog-unconfirmed') {
  ended=true;video.dispatchEvent(new w.Event('ended'));await sleep(1100);
  loadQuiz();
  docs.querySelector('#submit').onclick=()=>{submitted++;};
  w.__xuexitongDeepSeekReview.scan();await sleep(250);
  const assistant=w.__xuexitongDeepSeekReview;
  assert.equal(submitted,1);
  assistant.watchdog.observe();
  for(let i=0;i<120;i++){clock+=5000;assistant.watchdog.observe();}
  assert.equal(next,0);
  assert.equal(submitted,1);
  assert.match(w.document.querySelector('#xuexitong-watchdog-status').textContent,/提交结果尚未确认/);
  console.log('PASS: built watchdog preserves an unconfirmed submission without reloading, resubmitting or skipping');
 }else if(scenario.startsWith('play-')) {
  quizTab.click();w.__xuexitongDeepSeekReview.scan();
  if(scenario==='play-success')resolvePlay();else rejectPlay(new Error('The play() request was interrupted by pause()'));await sleep(30);
  assert.equal(plays,1,'A late AbortError must not restart cached video on the quiz tab');
  assert.equal([...intervals.values()].filter(t=>t.ms===1000).length,0,'Quiz must stay free of video monitoring');
  console.log(`PASS: late video ${scenario} does not resume video while a quiz is active`);
 }else{
 if(manuallyOpened) {
  docs.querySelector('.videoContainer').classList.add('ans-job-finished');
  w.__xuexitongDeepSeekReview.scan();
  assert.equal(opened,0,'A completed task point alone must not interrupt playback');
  quizTab.click();
 }else{
  ended=true;
  if(pollingEnd) {
   const monitor=[...intervals.values()].find(t=>t.ms===1000);
   assert.ok(monitor);
   monitor.fn();
   assert.equal(plays,1,'The playback guard must not restart a finished video');
  }else video.dispatchEvent(new w.Event('ended'));
  await sleep(1100);
 }
 assert.equal(opened,1,'The quiz must open exactly once');assert.equal(next,0,'The actual ended handler must not skip quiz');
 w.__xuexitongDeepSeekReview.scan();assert.equal(next,0,'Loading quiz must not advance');
 await w.__xuexitongPlayerV3.play();assert.equal(plays,1,'Cached old video must not restart while quiz is active');
 loadQuiz();w.__xuexitongDeepSeekReview.scan();
 if(scenario==='chapter-race') {
  await sleep(30);w.history.replaceState({},'', '?chapterId=102');w.__xuexitongDeepSeekReview.scan();await sleep(220);
  assert.equal(submitted,0,'Switching chapter during the initial submit delay must cancel the old click');
  assert.equal(confirmed,0);assert.equal(next,0);
  console.log('PASS: changing chapter cancels a pending submission before its initial click');
 }else{
 for(let i=0;i<70 && !(scenario==='navigation-retry'?clickAttempts:next);i++){await sleep(30);w.__xuexitongDeepSeekReview.scan();}
 if(scenario==='navigation-retry') {
  assert.equal(clickAttempts,1);assert.equal(next,0);clock+=8000;w.__xuexitongDeepSeekReview.scan();
  assert.equal(clickAttempts,2,'Failed initial click must retry exactly the same destination');
  const destination=docs.createElement('video');destination.id='video_html5_api';let paused=true;
  Object.defineProperty(destination,'paused',{get:()=>paused});destination.play=()=>{paused=false;return Promise.resolve()};destination.pause=()=>{paused=true};docs.body.replaceChildren(destination);
  w.__xuexitongDeepSeekReview.scan();await sleep(20);
  assert.equal(paused,false,'Arrival must start the destination video without an old loadedmetadata event');
 }
 assert.deepEqual({opened,answers,submitted,confirmed,next},{opened:1,answers:1,submitted:1,confirmed:1,next:1});
 if(manuallyOpened) assert.equal(plays,1,'Finishing the manually opened quiz must not replay a completed video');
 w.__xuexitongDeepSeekReview.scan();
 assert.equal(w.__xuexitongDeepSeekReview.signature,'','A new section must reset old question state');
 assert.equal(w.document.querySelector('#xuexitong-deepseek-review-panel').textContent.includes('第 1 题'),false,'Old answers must not remain on next video');
 console.log(`PASS: built userscript opens ${quizLabel} after video and advances exactly once after the grade`);
}}}finally{w.__xuexitongPlayerV3?.destroy();w.close();}
