'use strict';

const $ = id => document.getElementById(id);
const labels = {'Rest':uiText('静息', 'Resting'),'Locomotion':uiText('移动', 'Moving'),'Feed':uiText('进食', 'Eating'),'Galloping':uiText('疾跑', 'Galloping'),'Lying chest':uiText('俯卧', 'Lying down'),'Sitting':uiText('坐姿', 'Sitting'),'Sniffing':uiText('嗅闻', 'Sniffing'),'Standing':uiText('站立', 'Standing'),'Trotting':uiText('小跑', 'Trotting'),'Walking':uiText('行走', 'Walking')};
const colors = ['#5794f4','#eaa36c','#63bba1'];
const signalColors = ['#447ed1','#ce8a48','#42957a'];
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const state = {data:null, capture:null, selected:0, species:'dog', captureProgress:1, capturePlaying:false, captureStarted:0, behaviorProgress:199, behaviorPlaying:false, behaviorStarted:0, hover:null};
let toastTimer;

function toast(message) {
  $('toast').textContent = message;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {$('toast').hidden = true;}, 4500);
}

function setupCanvas(canvas) {
  const box = canvas.getBoundingClientRect();
  if (!box.width || !box.height) return null;
  const ratio = Math.min(devicePixelRatio || 1, 2);
  const w = Math.round(box.width * ratio), h = Math.round(box.height * ratio);
  if (canvas.width !== w || canvas.height !== h) {canvas.width = w; canvas.height = h;}
  const ctx = canvas.getContext('2d');
  ctx.setTransform(ratio,0,0,ratio,0,0);
  ctx.clearRect(0,0,box.width,box.height);
  return {ctx,width:box.width,height:box.height};
}

function download(content, filename) {
  const url = URL.createObjectURL(new Blob([content], {type:'text/csv;charset=utf-8'}));
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function captureRows() {return device.hasSession ? device.samples : state.capture?.samples || [];}
function captureDuration() {const rows = captureRows(); return rows.length > 1 ? Math.max(0,(rows.at(-1)[0]-rows[0][0])/1000) : 0;}

function drawCapture(canvas, offset) {
  const surface = setupCanvas(canvas);
  if (!surface || !state.capture) return;
  const {ctx,width,height} = surface;
  const rows = captureRows();
  const l=35, r=width-9, t=13, b=height-23;
  const duration = Math.max(captureDuration(), 1);
  // The replay axis remains fixed, while the USB view shows the latest 15 seconds.
  const end = duration, start = device.hasSession ? Math.max(0,end-15) : 0;
  const origin = rows[0]?.[0] || 0;
  const visibleRows = device.hasSession ? rows.filter(row => (row[0]-origin)/1000 >= start) : rows;
  let lo = Infinity, hi = -Infinity;
  visibleRows.forEach(row => row.slice(offset,offset+3).forEach(v => {lo=Math.min(lo,v);hi=Math.max(hi,v);}));
  if (!Number.isFinite(lo)) {lo=-1;hi=1;}
  const pad = Math.max((hi-lo)*.2, offset===1 ? .08 : .3); lo-=pad; hi+=pad;
  const x = value => l+(value-start)/(end-start)*(r-l);
  const y = value => b-(value-lo)/(hi-lo)*(b-t);
  ctx.font='9px -apple-system, sans-serif'; ctx.lineWidth=1;
  for (let i=0;i<=3;i++) {
    const yy=t+(b-t)*i/3;
    ctx.strokeStyle='#edf0f4'; ctx.beginPath();ctx.moveTo(l,yy);ctx.lineTo(r,yy);ctx.stroke();
    ctx.fillStyle='#9ea7b3';ctx.textAlign='right';ctx.fillText((hi-(hi-lo)*i/3).toFixed(1),l-7,yy+3);
  }
  for (let i=0;i<=4;i++) {
    const xx=l+(r-l)*i/4;
    ctx.strokeStyle='#f3f5f8';ctx.beginPath();ctx.moveTo(xx,t);ctx.lineTo(xx,b);ctx.stroke();
    ctx.fillStyle='#a7afba';ctx.textAlign='center';ctx.fillText(((start+(end-start)*i/4)).toFixed(1)+'s',xx,height-7);
  }
  const progress = device.hasSession ? 1 : state.captureProgress;
  const limit = progress*duration;
  const current = visibleRows.filter(row => (row[0]-origin)/1000<=limit);
  ctx.save();ctx.beginPath();ctx.rect(l,t,r-l,b-t);ctx.clip();
  colors.forEach((color,axis) => {
    ctx.strokeStyle=color;ctx.lineWidth=1.5;ctx.lineJoin='round';ctx.beginPath();
    current.forEach((row,i)=>{const xx=x((row[0]-origin)/1000),yy=y(row[offset+axis]); i ? ctx.lineTo(xx,yy) : ctx.moveTo(xx,yy);});ctx.stroke();
    const last=current.at(-1);
    if(last){ctx.fillStyle=color;ctx.beginPath();ctx.arc(x((last[0]-origin)/1000),y(last[offset+axis]),2.2,0,Math.PI*2);ctx.fill();}
  });
  if(progress<1){ctx.strokeStyle='#b4c8ec';ctx.setLineDash([3,3]);ctx.beginPath();ctx.moveTo(x(limit),t);ctx.lineTo(x(limit),b);ctx.stroke();}
  ctx.restore();
  if (!rows.length) {ctx.fillStyle='#9aa8ba';ctx.textAlign='center';ctx.fillText(uiText('等待开发板数据…', 'Waiting for sensor data…'),(l+r)/2,(t+b)/2);}
}

function renderCapture() {
  updateDeviceButtons();
  if(!state.capture) return;
  const rows=captureRows(), duration=captureDuration();
  $('capture-count').innerHTML=rows.length.toLocaleString()+uiText('<span> 组</span>', '<span> samples</span>');
  $('capture-duration').innerHTML=duration.toFixed(2)+'<span> s</span>';
  $('capture-rate').innerHTML=(duration>0?(rows.length-1)/duration:0).toFixed(1)+'<span> Hz</span>';
  $('capture-time').textContent=(device.hasSession?duration:duration*state.captureProgress).toFixed(2)+' / '+duration.toFixed(2)+' s';
  $('capture-seek').value=Math.round(state.captureProgress*1000);
  $('capture-play').textContent=(device.hasSession?device.recording:state.capturePlaying)?'Ⅱ':'▶';
  $('capture-play').setAttribute('aria-label',device.hasSession?(device.recording?uiText('暂停采集', 'Pause recording'):uiText('继续采集', 'Resume recording')):(state.capturePlaying?uiText('暂停采集回放', 'Pause playback'):uiText('播放采集记录', 'Play recording')));
  $('capture-download').disabled=rows.length===0;
  $('capture-seek').disabled=device.hasSession;
  $('capture-play').disabled=device.hasSession;
  $('capture-reset').textContent=device.hasSession?uiText('返回示例 ↺', 'Back to sample ↺'):uiText('重置 ↺', 'Reset ↺');
  $('capture-mode').textContent=device.hasSession?`${device.sessionKind==='ble'?'BLE':'USB'}${uiText('记录', ' recording')}${device.status?' · '+device.status:''}`:device.ready?`${device.kind==='ble'?'BLE':'USB'}${uiText('已连接 · 示例回放', ' connected · Sample replay')}`:uiText('真实采集回放', 'Recorded sample');
  $('capture-loss').innerHTML=device.hasSession?`${device.parser.dropped}${uiText('<span> 点</span>', '<span> samples</span>')}`:'—';
  $('capture-detail').textContent=device.hasSession?`${uiText('目标 ', 'Target ')}${device.hz} Hz · ${device.count?`${device.count}${uiText('点批次', ' samples per batch')}`:uiText('连续采集', 'Continuous')} · ${uiText('板端漏采 / 溢出 ', 'Board losses / overflow ')}${device.parser.missed}${uiText(' · 数据保留在本页，请及时导出。', ' · Export before leaving this page.')}`:uiText('连接开发板后点击「开始记录」。', 'Connect a board, then select Record.');
  showCaptureError(device.error);
  drawCapture($('capture-acc'),1);drawCapture($('capture-gyro'),4);
}

function currentSet() {return state.data?.sets[state.species];}
function currentSamples() {return currentSet()?.samples || [];}
function currentSample() {return currentSamples()[state.selected];}
function sampleTiming() {
  const samples=currentSample().signal.length;
  const hz=currentSet().hz;
  return {last:samples-1,hz,seconds:samples/hz};
}
function updateBehaviorPosition() {
  const {last,hz,seconds}=sampleTiming();
  const finished=state.behaviorProgress>=last;
  $('behavior-seek').value=Math.floor(state.behaviorProgress);
  $('signal-position').textContent=finished?`0.00 — ${seconds.toFixed(2)} s`:
    `${(state.behaviorProgress/hz).toFixed(2)} / ${seconds.toFixed(2)} s`;
}

function setBehaviorPlaying(playing, completed=false) {
  state.behaviorPlaying=playing;
  if(playing){
    const {last,hz}=sampleTiming();
    if(state.behaviorProgress>=last)state.behaviorProgress=0;
    state.behaviorStarted=performance.now()-state.behaviorProgress/hz*1000;
  }
  $('behavior-play').textContent=playing?'Ⅱ':'▶';
  $('behavior-play').setAttribute('aria-label',playing?uiText('暂停行为信号', 'Pause signal'):uiText('播放当前行为信号', 'Play signal'));
  $('ai-pipeline').classList.toggle('processing',playing);
  $('ai-pipeline').classList.toggle('inference-complete',completed);
  $('prediction-label').closest('.prediction-panel').setAttribute('aria-busy',String(playing));
  $('run-inference').innerHTML=playing?uiText('正在读取信号 <span aria-hidden="true">· · ·</span>', 'Reading signal <span aria-hidden="true">· · ·</span>'):uiText('播放识别过程 <span aria-hidden="true">→</span>', 'Play prediction <span aria-hidden="true">→</span>');
  $('inference-status-text').textContent=playing?uiText('读取信号…', 'Reading signal…'):completed?uiText('行为概率已生成', 'Prediction ready'):uiText('准备就绪', 'Ready');
}

function renderSamples() {
  const list=$('sample-list');list.replaceChildren();
  const species=state.species==='dog'?uiText('犬', 'Dog'):uiText('猫', 'Cat');
  $('sample-total').textContent=`${species} · ${currentSamples().length}${uiText(' 个样本', ' samples')}`;
  currentSamples().forEach((s,i) => {
    const button=document.createElement('button');button.className='sample-button';button.type='button';
    button.setAttribute('aria-pressed',String(i===state.selected));
    button.setAttribute('aria-label',`${species}${uiText('样本 ', ' sample ')}${i+1}${uiText('，', ', ')}${labels[s.label]}`);
    button.innerHTML=`<span class="sample-number">${String(i+1).padStart(2,'0')}</span><span><strong>${labels[s.label]}</strong><small>${s.label}</small></span><span class="sample-status ${s.prediction===s.label?'':'error'}" aria-hidden="true"></span>`;
    button.addEventListener('click',()=>{selectSample(i);state.behaviorProgress=0;setBehaviorPlaying(true);});
    list.append(button);
  });
}

function selectSample(index) {
  state.selected=index;state.hover=null;setBehaviorPlaying(false);
  const alternatePage = new URL(document.querySelector('.switch').href);
  alternatePage.searchParams.set('species', state.species);
  alternatePage.searchParams.set('sample', String(index));
  document.querySelector('.switch').href = alternatePage.href;
  $('signal-tooltip').hidden=true;
  const s=currentSample();if(!s)return;
  const {last,hz}=sampleTiming();
  const channels=s.signal[0].length;
  state.behaviorProgress=last;
  renderSamples();
  // Reveal the chosen sample without moving the page vertically.
  const list = $('sample-list');
  if (list.scrollWidth > list.clientWidth) {
    const bounds = list.getBoundingClientRect();
    const item = list.children[index].getBoundingClientRect();
    const left = Math.min(0, item.left - bounds.left) + Math.max(0, item.right - bounds.right);
    list.scrollBy({left, behavior: reducedMotion ? 'instant' : 'smooth'});
  }
  const species=state.species==='dog'?uiText('犬只', 'Dog'):uiText('猫咪', 'Cat');
  $('signal-title').textContent=`${species}${uiText('样本 ', ' sample ')}${String(index+1).padStart(2,'0')}`;
  $('signal-kind').textContent=`${hz} Hz · ${channels===3?uiText('三轴加速度', '3-axis acceleration'):uiText('六轴 IMU', '6-axis IMU')}`;
  $('signal-caption').textContent=`${channels}${uiText(' 轴 IMU 波形', '-axis IMU signal')}`;
  $('behavior-signal').setAttribute('aria-label',`${species}${uiText('的 ', ' · ')}${channels}${uiText(' 通道 IMU 信号', '-channel IMU signal')}`);
  $('model-spec').textContent=`${currentSet().classes.length}${uiText(' 类行为', ' behaviors')}`;
  $('truth-label').textContent=labels[s.label];
  window.GoCollarsBehaviors.select(state.species,s.label);
  $('prediction-label').textContent=labels[s.prediction];$('prediction-en').textContent=s.prediction;
  const match=s.prediction===s.label;
  $('prediction-match').textContent=match?uiText('✓ 与真实标签一致', '✓ Matches label'):uiText('↔ 与真实标签有差异', '↔ Differs from label');
  $('prediction-match').className='match-badge'+(match?'':' mismatch');
  const classes=currentSet().classes;
  const container=$('probabilities');
  if(container.children.length!==classes.length){
    container.replaceChildren(...classes.map(()=>{
      const row=document.createElement('div');
      row.innerHTML='<div><span></span><b></b></div><div class="probability-track"><i></i></div>';
      return row;
    }));
  }
  classes.forEach((label,i)=>{
    const value=s.probabilities[label],row=container.children[i];
    row.dataset.label=label;
    row.className='probability-row'+(label===s.prediction?' top-probability':'');
    const pct=value*100;const number=pct>0&&pct<.01?'<0.01':pct.toFixed(2);
    row.querySelector('span').textContent=labels[label];
    row.querySelector('b').textContent=number+'%';
    row.querySelector('i').style.width=pct+'%';
    row.title=`${label}: ${pct.toPrecision(6)}%`;
  });
  $('model-comparison').replaceChildren(...[['GPT‑6.1 Sol',s.solPrediction],['Qwen4-Max',s.qwenPrediction]]
    .filter(([,prediction])=>prediction!==undefined).map(([name,prediction])=>{
      const row=document.createElement('p');
      const result=document.createElement('strong');
      result.textContent=labels[prediction] || uiText('无有效标签', 'No valid label');
      row.append(name+' ',result);
      return row;
    }));
  $('sample-download').href=s.csv;
  $('behavior-seek').max=last;
  updateBehaviorPosition();
  drawBehavior();
}

function drawBehavior() {
  const s=currentSample(),surface=setupCanvas($('behavior-signal'));
  if(!s||!surface)return;
  const {ctx,width,height}=surface;
  const {last,seconds}=sampleTiming();
  const channels=s.signal[0].length;
  const gapY=12,left=29,right=8,top=5,bottom=21;
  const rowH=(height-top-bottom-gapY*(channels-1))/channels;
  const end=Math.floor(state.behaviorProgress);
  const axes=['AX','AY','AZ','GX','GY','GZ'];
  for(let channel=0;channel<channels;channel++){
    const row=channel%3,x0=left,y0=top+channel*(rowH+gapY),x1=width-right,y1=y0+rowH;
    const values=s.signal.map(v=>v[channel]);let lo=Math.min(...values),hi=Math.max(...values);
    const pad=Math.max((hi-lo)*.14,.001);lo-=pad;hi+=pad;
    const xx=i=>x0+i/last*(x1-x0),yy=v=>y1-(v-lo)/(hi-lo)*rowH;
    ctx.font='9px ui-monospace, monospace';ctx.textAlign='left';ctx.fillStyle=signalColors[row];ctx.fillText(axes[channel],0,y0+rowH/2+3);
    ctx.strokeStyle='#e2e8f1';ctx.lineWidth=.6;ctx.beginPath();ctx.moveTo(x0,y0+rowH/2);ctx.lineTo(x1,y0+rowH/2);ctx.stroke();
    for(let tick=0;tick<=2;tick++){
      const x=x0+(x1-x0)*tick/2;ctx.strokeStyle='#edf1f6';ctx.beginPath();ctx.moveTo(x,y0);ctx.lineTo(x,y1);ctx.stroke();
      if(channel===channels-1){
        ctx.textAlign=tick===0?'left':tick===2?'right':'center';
        ctx.fillStyle='#8b99ad';ctx.fillText((seconds*tick/2).toFixed(2)+' s',x,y1+15);
      }
    }
    ctx.save();ctx.beginPath();ctx.rect(x0,y0,x1-x0,rowH);ctx.clip();
    ctx.strokeStyle=signalColors[row];ctx.lineWidth=1.25;ctx.lineJoin='round';ctx.beginPath();
    values.slice(0,end+1).forEach((v,i)=>i?ctx.lineTo(xx(i),yy(v)):ctx.moveTo(xx(i),yy(v)));ctx.stroke();
    const cursor=state.hover!==null?state.hover:(end<last?end:null);
    if(cursor!==null){ctx.setLineDash([2,3]);ctx.strokeStyle='#839fc288';ctx.beginPath();ctx.moveTo(xx(cursor),y0);ctx.lineTo(xx(cursor),y1);ctx.stroke();ctx.setLineDash([]);ctx.fillStyle=signalColors[row];ctx.beginPath();ctx.arc(xx(cursor),yy(values[cursor]),2.2,0,Math.PI*2);ctx.fill();}
    ctx.restore();
  }
}

let lastPaint=0;
function frame(time) {
  if(!document.hidden&&time-lastPaint>32){
    if(state.capturePlaying&&!device.hasSession&&state.capture){state.captureProgress=Math.min(1,(time-state.captureStarted)/(captureDuration()*1000));if(state.captureProgress>=1)state.capturePlaying=false;renderCapture();}
    if(device.recording)renderCapture();
    if(state.behaviorPlaying){
      const {last,hz}=sampleTiming();
      state.behaviorProgress=Math.min(last,(time-state.behaviorStarted)/1000*hz);
      updateBehaviorPosition();
      const progress=state.behaviorProgress/last;
      $('inference-status-text').textContent=progress<.35?uiText('读取信号…', 'Reading signal…'):progress<.73?uiText('提取运动模式…', 'Analyzing motion…'):uiText('生成行为分布…', 'Computing probabilities…');
      if(state.behaviorProgress>=last)setBehaviorPlaying(false,true);
      drawBehavior();
    }
    lastPaint=time;
  }
  requestAnimationFrame(frame);
}

// Browser-local capture; USB and BLE share the same firmware stream parser.
const device=new GoCollarsDevice.Connection(()=>{state.capturePlaying=false;renderCapture();});
function showCaptureError(message){$('capture-error').textContent=message;$('capture-error').hidden=!message;}
function exportCapture(){
  if(device.hasSession){download(device.csv(),`gocollars_${device.sessionKind}_${device.hz}hz.csv`);device.dirty=false;}
  else download(state.capture.columns.join(',')+'\n'+state.capture.samples.map(row=>row.join(',')).join('\n'),'gocollars_usb_demo.csv');
  toast(uiText('CSV 已导出', 'CSV exported'));
}
async function startCapture(){
  if(device.dirty&&!confirm(uiText('开始新记录会替换当前记录。请先导出需要保留的数据，是否继续？', 'A new recording will replace the current one. Export any data you wish to keep first. Continue?')))return;
  try{await device.start(Number($('capture-hz').value),$('capture-type').value==='batch'?Number($('capture-points').value):0);}
  catch(error){showCaptureError(error.message);}
}
async function connectDevice(kind, options){
  try{
    if(device.connected){await device.disconnect();return;}
    await device.connect(kind, options);
  }catch(error){showCaptureError(error.message);}
}
function updateDeviceButtons(){
  const bleSupported=window.isSecureContext&&Boolean(navigator.bluetooth);
  const usbSupported=window.isSecureContext&&Boolean(navigator.serial);
  const locked=device.busy||device.closing;
  $('ble-connect').disabled=locked||(!device.connected&&!bleSupported);
  $('ble-connect').textContent=device.connected?uiText('断开设备', 'Disconnect'):device.lastBle?uiText('重新连接蓝牙', 'Reconnect BLE'):uiText('连接蓝牙', 'Connect BLE');
  $('usb-connect').disabled=locked||device.connected||!usbSupported;
  $('ble-choose').hidden=!bleSupported||device.connected||!device.lastBle;
  $('ble-choose').disabled=locked;
  const transport=device.kind==='ble'?uiText('蓝牙', 'Bluetooth'):'USB';
  const hint=bleSupported?uiText('开发板需通电。', 'Power on the board.'):usbSupported?uiText('浏览器不支持蓝牙，可使用 USB。', 'Bluetooth unavailable. Use USB.'):uiText('请在桌面 Chrome 中通过 localhost 或 HTTPS 打开。', 'Open in desktop Chrome via localhost or HTTPS.');
  $('connection-status').textContent=device.closing?uiText('正在断开…', 'Disconnecting…'):device.busy&&!device.connected?uiText(`正在连接${transport}…`, `Connecting to ${transport}…`):device.ready?uiText(`${transport}已连接`, `${transport} connected`):device.error||device.status||hint;
  $('capture-start').disabled=!device.ready||locked||device.recording;
  $('capture-stop').disabled=!device.recording||locked;
  for(const id of ['capture-hz','capture-type','capture-points'])$(id).disabled=device.recording||locked;
  $('capture-points-label').hidden=$('capture-type').value!=='batch';
}

function bindEvents() {
  $('next-sample').addEventListener('click',()=>{if(state.data){selectSample((state.selected+1)%currentSamples().length);state.behaviorProgress=0;setBehaviorPlaying(true);}});
  $('capture-play').addEventListener('click',()=>{
    if(!state.capture||device.hasSession)return;
    state.capturePlaying=!state.capturePlaying;if(state.capturePlaying){if(state.captureProgress>=1)state.captureProgress=0;state.captureStarted=performance.now()-state.captureProgress*captureDuration()*1000;}renderCapture();
  });
  $('capture-seek').addEventListener('input',event=>{state.capturePlaying=false;state.captureProgress=Number(event.target.value)/1000;renderCapture();});
  $('capture-reset').addEventListener('click',()=>{
    if(device.recording||device.busy){toast(uiText('请先停止记录', 'Stop the recording first.'));return;}
    if(device.dirty&&!confirm(uiText('返回示例会清空本次记录，请先导出CSV。是否继续？', 'Returning to the sample clears this recording. Export it first. Continue?')))return;
    device.hasSession=false;device.samples=[];device.dirty=false;device.error='';device.parser.reset();
    state.capturePlaying=false;state.captureProgress=device.connected?1:0;renderCapture();
  });
  $('capture-download').addEventListener('click',()=>{if(state.capture)exportCapture();});
  $('capture-start').addEventListener('click',startCapture);
  $('capture-stop').addEventListener('click',()=>device.stop().catch(error=>showCaptureError(error.message)));
  $('capture-type').addEventListener('change',updateDeviceButtons);
  $('behavior-play').addEventListener('click',()=>{if(state.data)setBehaviorPlaying(!state.behaviorPlaying);});
  $('run-inference').addEventListener('click',()=>{if(state.data){state.behaviorProgress=0;setBehaviorPlaying(true);}});
  $('behavior-seek').addEventListener('input',event=>{setBehaviorPlaying(false);state.behaviorProgress=Number(event.target.value);updateBehaviorPosition();drawBehavior();});
  $('view-image').addEventListener('click',()=>{const s=currentSample();if(!s)return;$('original-image').src=s.image;$('original-image').alt=`${uiText('样本的', 'Sample with ')}${s.signal[0].length}${uiText('通道波形', '-channel signal')}`;$('image-dialog-title').textContent=`${uiText('样本 ', ' sample ')}${String(s.number).padStart(2,'0')} · ${labels[s.label]} · ${uiText('原始波形图', 'Original signal')}`;$('image-dialog').showModal();});
  document.querySelectorAll('.dialog-close').forEach(button=>button.addEventListener('click',()=>button.closest('dialog').close()));
  document.querySelectorAll('dialog').forEach(dialog=>dialog.addEventListener('click',event=>{if(event.target===dialog){const r=dialog.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)dialog.close();}}));
  $('ble-connect').addEventListener('click',()=>connectDevice('ble'));
  $('usb-connect').addEventListener('click',()=>connectDevice('usb'));
  $('ble-choose').addEventListener('click',()=>connectDevice('ble',{chooseDevice:true}));
  updateDeviceButtons();
  $('behavior-signal').addEventListener('pointermove',event=>{
    const s=currentSample();if(!s||event.pointerType==='touch')return;
    const rect=event.currentTarget.getBoundingClientRect(),x=event.clientX-rect.left,y=event.clientY-rect.top;
    const {last,hz}=sampleTiming();
    const index=Math.max(0,Math.min(last,Math.round((x-29)/(rect.width-37)*last)));state.hover=index;
    const tip=$('signal-tooltip');tip.hidden=false;
    const values=s.signal[index];
    const lines=['AX','AY','AZ'].map((axis,i)=>`${axis} ${values[i].toFixed(3)}`+
      (values.length===6?`  G${axis[1]} ${values[i+3].toFixed(2)}`:''));
    tip.textContent=[`${(index/hz).toFixed(2)} s`,...lines].join('\n');
    tip.style.left=Math.max(0,Math.min(rect.width-190,x+12))+'px';tip.style.top=Math.max(0,Math.min(rect.height-90,y-75))+'px';drawBehavior();
  });
  $('behavior-signal').addEventListener('pointerleave',()=>{state.hover=null;$('signal-tooltip').hidden=true;drawBehavior();});
  let resizeQueued=false;new ResizeObserver(()=>{if(!resizeQueued){resizeQueued=true;requestAnimationFrame(()=>{renderCapture();drawBehavior();resizeQueued=false;});}}).observe(document.body);
  window.addEventListener('beforeunload',event=>{if(device.dirty){event.preventDefault();event.returnValue='';}});
}

async function loadData(path){const response=await fetch(path);if(!response.ok)throw new Error(uiText('无法载入 ', 'Could not load ')+path);return response.json();}
async function init(){
  bindEvents();requestAnimationFrame(frame);
  const results=await Promise.allSettled([loadData('assets/data/capture.json'),loadData('assets/data/samples.json?v=feed-r1')]);
  if(results[0].status==='fulfilled'){state.capture=results[0].value;renderCapture();}else{showCaptureError(uiText('采集数据载入失败。请通过本地 HTTP 服务打开页面并刷新。', 'Could not load the recording. Open this page via HTTP and refresh.'));}
  if(results[1].status==='fulfilled'){
    state.data=results[1].value;
    for(const [species,id] of [['dog','behavior-gallery'],['cat','cat-gallery']]){
      const set=state.data.sets[species];
      window.GoCollarsBehaviors.mount($(id),set.classes,labels,label=>{
        state.species=species;
        const index=currentSamples().findIndex(sample=>sample.label===label);
        if(index>=0){selectSample(index);state.behaviorProgress=0;setBehaviorPlaying(true);}
      },species);
    }
    const query = new URLSearchParams(location.search);
    state.species = query.get('species') === 'cat' ? 'cat' : 'dog';
    const index = Number(query.get('sample'));
    selectSample(Number.isInteger(index) && currentSamples()[index] ? index : 0);
  }else{$('signal-title').textContent=uiText('样本载入失败', 'Sample unavailable');toast(uiText('样本数据载入失败，请检查本地服务。', 'Could not load samples. Check the local server.'));}

}
init();
