/* GoCollars USB/BLE transport and firmware V2 stream parser. No backend required. */
(function(root) {
  'use strict';
  const SERVICE='6e400001-b5a3-f393-e0a9-e50e24dcca9e';
  const RX='6e400002-b5a3-f393-e0a9-e50e24dcca9e';
  const TX='6e400003-b5a3-f393-e0a9-e50e24dcca9e';
  const COLUMNS=['board_ms','ax_g','ay_g','az_g','gx_deg_s','gy_deg_s','gz_deg_s','sequence','board_us','missed_total'];
  class StreamParser {
    constructor() { this.reset(); }
    reset() { this.previousSeq=null; this.previousUs=null; this.unwrappedUs=0; this.dropped=0; this.missed=0; }
    sample(line) {
      const fields=line.split(',');
      if(fields.length!==10||fields[0]!=='IMU2'||fields.slice(1).some(v=>!v.trim()))throw new Error(uiText('六轴数据格式错误', 'Invalid IMU frame format.'));
      const [seq,us,missed,...values]=fields.slice(1).map(Number);
      if(![seq,us,missed].every(v=>Number.isInteger(v)&&v>=0&&v<=0xffffffff)||!values.every(Number.isFinite))throw new Error(uiText('设备返回了无效数据', 'Invalid data from the device.'));
      if(this.previousSeq===null){this.dropped=seq;this.unwrappedUs=us;}
      else {
        const ds=(seq-this.previousSeq)>>>0,dt=(us-this.previousUs)>>>0;
        if(!ds||ds>=0x80000000||!dt||dt>=0x80000000)throw new Error(uiText('设备时间戳或序号重置，请导出后重新连接', 'Device clock or sequence reset. Export data and reconnect.'));
        this.dropped+=ds-1;this.unwrappedUs+=dt;
      }
      if(missed<this.missed)throw new Error(uiText('设备漏采计数重置', 'Device loss counter reset.'));
      this.previousSeq=seq;this.previousUs=us;this.missed=missed;
      return [Math.floor(this.unwrappedUs/1000),...values,seq,this.unwrappedUs,missed];
    }
  }
  class Connection {
    constructor(onChange=()=>{}) {
      this.onChange=onChange;this.parser=new StreamParser();this.samples=[];this.hasSession=false;this.dirty=false;
      this.connected=false;this.ready=false;this.recording=false;this.busy=false;this.closing=false;
      this.kind='ble';this.sessionKind='ble';this.lastBle=null;this.hz=100;this.count=0;this.status='';this.error='';this.buffer='';this.waiter=null;this.lastSample=0;
    }
    emit() { this.onChange(this); }
    fail(message) {
      this.error=message;this.ready=false;this.recording=false;clearInterval(this.watchdog);
      if(this.waiter){this.waiter.reject(new Error(message));this.waiter=null;}
      this.emit();
    }
    feed(bytes) {
      try {
        this.buffer+=new TextDecoder().decode(bytes);
        let end;
        while((end=this.buffer.indexOf('\n'))>=0){const line=this.buffer.slice(0,end).trim();this.buffer=this.buffer.slice(end+1);if(line)this.line(line);}
        if(this.buffer.length>4096)throw new Error(uiText('设备数据帧过长', 'Device frame too long.'));
      } catch(error) { this.write('x').catch(()=>{});this.fail(error.message); }
    }
    line(line) {
      if(line.startsWith('ERR,'))throw new Error(uiText('开发板报告：', 'Board message: ')+line);
      if(this.waiter&&line.startsWith(this.waiter.prefix)) {const waiter=this.waiter;this.waiter=null;waiter.resolve(line);return;}
      if(line.startsWith('IMU2,')&&this.recording) {
        this.samples.push(this.parser.sample(line));this.lastSample=performance.now();this.dirty=true;
        if(this.samples.length>=100000){this.status=uiText('已达到100,000点上限，请导出后开始新记录', '100,000 samples reached. Export before starting again.');this.stop().catch(e=>this.fail(e.message));}
      } else if(line.startsWith('DONE,')&&this.recording) {
        const [,count,missed]=line.split(',').map((v,i)=>i?Number(v):v);
        this.recording=false;clearInterval(this.watchdog);
        if(count!==this.count||missed||this.parser.dropped||this.samples.length!==this.count)this.error=uiText('批次不完整：请检查序号缺失和板端漏采，已收到的数据可以导出。', 'Incomplete batch. Check missing samples and board overflows. Captured samples can be exported.');
        this.status=this.error?uiText('批次结束，存在缺失', 'Batch ended with missing samples'):uiText('批次完成', 'Batch complete');this.emit();
      }
    }
    async write(command) {
      const data=new TextEncoder().encode(command);
      if(this.kind==='usb') {if(!this.writer)throw new Error(uiText('USB未连接', 'USB disconnected.'));await this.writer.write(data);}
      else {if(!this.rx||!this.ble?.gatt.connected)throw new Error(uiText('蓝牙未连接', 'Bluetooth disconnected.'));await this.rx.writeValueWithResponse(data);}
    }
    async request(command,prefix,timeout=5000) {
      if(this.waiter)throw new Error(uiText('上一条设备指令尚未完成', 'A device command is still in progress.'));
      let timer;
      const response=new Promise((resolve,reject)=>{
        this.waiter={prefix,resolve,reject};timer=setTimeout(()=>{this.waiter=null;reject(new Error(uiText('设备回应超时，请检查连接与固件', 'Device timeout. Check the connection and firmware.')));},timeout);
      });
      // Observe rejection even when the write itself fails before awaiting the reply.
      response.catch(()=>{});
      try {await this.write(command);return await response;}
      finally {clearTimeout(timer);this.waiter=null;}
    }
    async connect(kind='ble', {chooseDevice=false}={}) {
      if(this.busy||this.connected||this.closing)return;
      const knownDevice=kind==='ble'&&!chooseDevice?this.lastBle:null;
      this.kind=kind;this.busy=true;this.error='';this.status='';this.buffer='';this.emit();
      try {
        if(kind==='usb') {
          if(!navigator.serial)throw new Error(uiText('请使用支持USB串口的桌面Chrome或Edge', 'Open in desktop Chrome or Edge with Web Serial support.'));
          // Device chooser must remain in the original click gesture.
          this.port=await navigator.serial.requestPort({filters:[{usbVendorId:0x2886}]});
          await this.port.open({baudRate:115200});await this.port.setSignals({dataTerminalReady:true});
          this.writer=this.port.writable.getWriter();this.reader=this.port.readable.getReader();
          const reader=this.reader;
          this.readTask=(async()=>{try {while(true){const {value,done}=await reader.read();if(done)break;this.feed(value);}}
            catch(error){if(!this.closing)this.fail(uiText('USB接收中断：', 'USB read interrupted: ')+error.message);}
            finally{reader.releaseLock();if(!this.closing)this.fail(uiText('USB已断开，已有记录可导出', 'USB disconnected. You can export the captured data.'));}})();
        } else {
          if(!navigator.bluetooth)throw new Error(uiText('当前浏览器不支持BLE，请用Mac上的Chrome', 'BLE unavailable. Try Chrome on macOS.'));
          this.ble=knownDevice??await navigator.bluetooth.requestDevice({filters:[{name:'GoCollars-IMU',services:[SERVICE]}]});
          this.onDisconnect=()=>{
            if(this.closing)return;
            this.closeBluetooth();
            this.connected=false;
            this.status=uiText('蓝牙已断开', 'Bluetooth disconnected');
            this.fail(uiText('蓝牙已断开。可重新连接，已有记录可导出。', 'Bluetooth disconnected. Reconnect or export captured data.'));
          };
          this.ble.addEventListener('gattserverdisconnected',this.onDisconnect);
          const server=await this.ble.gatt.connect(),service=await server.getPrimaryService(SERVICE);
          this.rx=await service.getCharacteristic(RX);this.tx=await service.getCharacteristic(TX);
          this.onNotify=event=>this.feed(new Uint8Array(event.target.value.buffer,event.target.value.byteOffset,event.target.value.byteLength));
          this.tx.addEventListener('characteristicvaluechanged',this.onNotify);await this.tx.startNotifications();
        }
        this.connected=true;
        await this.request('x','STOP,');
        if(await this.request('?','PONG,')!=='PONG,GO_COLLARS_XIAO_IMU_V1')throw new Error(uiText('设备不是兼容的GoCollars固件', 'Incompatible GoCollars firmware.'));
        if(await this.request('v','CAPS,')!=='CAPS,STREAM100_V2,208')throw new Error(uiText('请先烧录支持多频率采集的最新固件', 'Install the latest firmware with variable sample rate support.'));
        if(kind==='ble')this.lastBle=this.ble;
        this.ready=true;this.status=uiText('已连接，等待开始记录', 'Connected. Ready to record.');
      } catch(error) {
        await this.disconnect();
        if(knownDevice){
          this.lastBle=null;
          this.error=uiText('蓝牙重连失败。请确认开发板已通电，再点击连接并重新选择设备。', 'Could not reconnect. Power on the board and select the device again.');
        }
        else if(!['NotFoundError','NotAllowedError'].includes(error.name))this.error=error.message;
        else this.status=uiText('连接已取消或未获授权', 'Connection cancelled or permission denied.');
      } finally {this.busy=false;this.emit();}
    }
    async start(hz=100,count=0) {
      if(!this.ready||this.busy||this.recording)throw new Error(uiText('请先连接设备并停止上一轮采集', 'Connect a device and stop any previous recording first.'));
      if(![10,20,25,50,100,200].includes(hz)||!Number.isInteger(count)||count<0||count>60000)throw new Error(uiText('采样参数无效', 'Invalid sampling parameters.'));
      this.busy=true;this.error='';this.sessionKind=this.kind;this.hz=hz;this.count=count;this.samples=[];this.parser.reset();this.hasSession=true;this.dirty=false;
      this.recording=true;this.lastSample=performance.now();this.status=uiText('正在采集', 'Recording');this.emit();
      try {
        if(await this.request(`c${hz},${count}\n`,'STREAM,')!==`STREAM,${hz}`)throw new Error(uiText('设备采样率回应不符', 'Unexpected sample rate from the device.'));
        this.watchdog=setInterval(()=>{if(this.recording&&performance.now()-this.lastSample>5000){this.write('x').catch(()=>{});this.fail(uiText('超过5秒未收到数据，采集已停止，已有记录可导出', 'No data for 5 seconds. Recording stopped. Captured data can be exported.'));}},500);
      } catch(error){this.write('x').catch(()=>{});this.fail(error.message);throw error;}
      finally{this.busy=false;this.emit();}
    }
    async stop() {
      if(!this.recording)return;
      this.busy=true;this.recording=false;clearInterval(this.watchdog);this.emit();
      try {await this.request('x','STOP,');this.status=uiText('已停止，数据可导出', 'Stopped. Ready to export.');}
      catch(error){this.fail(error.message);throw error;}
      finally{this.busy=false;this.emit();}
    }
    closeBluetooth() {
      if(this.tx)this.tx.removeEventListener('characteristicvaluechanged',this.onNotify);
      if(this.ble){
        this.ble.removeEventListener('gattserverdisconnected',this.onDisconnect);
        this.ble.gatt.disconnect();
      }
      this.rx=this.tx=this.ble=null;
    }
    async disconnect() {
      this.closing=true;this.emit();
      try {await this.stop();}catch(_error){}
      clearInterval(this.watchdog);
      if(this.reader){try{await this.reader.cancel();await this.readTask;}catch(_error){}this.reader=null;}
      if(this.writer){try{this.writer.releaseLock();}catch(_error){}this.writer=null;}
      if(this.port){try{await this.port.close();}catch(_error){}this.port=null;}
      this.closeBluetooth();
      this.connected=this.ready=this.recording=false;this.buffer='';this.status=uiText('设备已断开', 'Device disconnected');this.closing=false;this.emit();
    }
    csv() {return COLUMNS.join(',')+'\n'+this.samples.map(row=>row.join(',')).join('\n')+'\n';}
  }
  const api={Connection,StreamParser,COLUMNS,SERVICE,RX,TX};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.GoCollarsDevice=api;
})(typeof window==='undefined'?globalThis:window);
