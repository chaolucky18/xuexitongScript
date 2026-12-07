import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {JSDOM} from 'jsdom';
const require=createRequire(import.meta.url);
const core=require('../quiz-core.cjs');
const createSubmission=require('../submit-helper.cjs');

for(const scenario of ['button-cycle','button-sync','feedback-render','correct','unknown']) {
 const dom=new JSDOM('<video></video><div class="ans-videoquiz"><div class="tkTopic"><h3>单选题</h3><p>测试问题</p><label><input type="radio" name="q">A、甲</label><label><input type="radio" name="q">B、乙</label><div class="tkTopic_oper"><button>提交</button><a class="ans-videoquiz-continue" hidden>继续学习</a><span class="rightInfo" hidden>恭喜你，答对了！</span><span class="spanNotBack" hidden>真遗憾，再接再厉！</span></div></div></div>',
  {url:'https://mooc1.chaoxing.com/mycourse/studentstudy?chapterId=1'});
 const w=dom.window,doc=w.document;
 w.Element.prototype.getClientRects=()=>[{width:100,height:20}];
 // Keep the production polling path while making its timeout deterministic and fast.
 w.setTimeout=fn=>setTimeout(fn,1);
 const submit=doc.querySelector('button'),wrong=doc.querySelector('.spanNotBack');
 let clicks=0;
 submit.onclick=()=>{
  clicks++;
  if(clicks===1){wrong.hidden=false;return;}
  if(scenario==='button-cycle'||scenario==='correct') {
   submit.disabled=true;
   setTimeout(()=>{
    submit.disabled=false;
    if(scenario==='correct') {
     submit.hidden=true;
     doc.querySelector('.rightInfo').hidden=false;
     doc.querySelector('.ans-videoquiz-continue').hidden=false;
    }
   },10);
  } else if(scenario==='button-sync') {submit.disabled=true;submit.disabled=false;}
  else if(scenario==='feedback-render') wrong.textContent='真遗憾，再接再厉！';
 };
 const helper=createSubmission({root:doc,core,isEnabled:()=>true,onStatus(){}});
 const questions=core.extractQuestions(doc),answers=[{id:1,letters:['A']}];
 core.applyAnswers(questions,answers);
 try {
  if(scenario==='correct') assert.equal(await helper.submit(questions,answers,'q'),'inline-continue');
  else if(scenario==='unknown') {
   await assert.rejects(helper.submit(questions,answers,'q'),/等待 120 秒/);
   assert.equal(helper.hasUnconfirmedSubmission(),true,'A stale visible hint alone is not a new result');
  } else {
   await assert.rejects(helper.submit(questions,answers,'q'),/平台判定随堂题答错/);
   assert.equal(helper.hasUnconfirmedSubmission(),false,'A fresh rejection must release the uncertain-submit guard');
  }
  assert.equal(clicks,2,'A result update must not cause duplicate retries');
 } finally {w.close();}
}
console.log('PASS: fresh rejection is detected with a persistent hint, while stale or unknown results remain protected');
