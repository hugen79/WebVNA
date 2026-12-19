import type { Complex } from "./complex";
import { AbortError } from "./litevna";
import { LinkBase } from "./links";
import { LIBREVNA_PROTOCOL, LIBREVNA_USB_FILTERS, LV_PACKET, encodeFrame, LibreVNAFrameReader, parseDeviceInfo, parseDatapoint, datapointRatio, type LibreVNAInfo, type LibreVNAFrame } from "./librevna-protocol";
import { LIBREVNA_FW_CHUNK, parseLibreVNAFirmware } from "./librevna-firmware";

export { LIBREVNA_USB_FILTERS };
export interface LibreVNAPoint { f:number; s11:Complex; s21:Complex; s12:Complex; s22:Complex }
export interface LibreVNASweepOptions { signal?:AbortSignal; onProgress?:(fraction:number)=>void; onPartial?:(points:LibreVNAPoint[])=>void }
export { AbortError };
export interface LibreVNAStats { records:number; badChecksum:number; sweeps:number; lastSweepMs:number }
export interface LibreVNADriverInfo extends LibreVNAInfo { variant:number; model:string; protocol:number; hardware:number; fwMajor:number; fwMinor:number; minHz:number; maxHz:number; sweepMaxHz:number; maxPoints:number; temperature:number|null; protocolMismatch?:{device:number;host:number} }

/** LibreVNA WebUSB transport. Unlike USB CDC links, this is framed bulk interface 0. */
export class LibreVNALink extends LinkBase {
  kind="LibreVNA WebUSB";
  private dev!:USBDevice; private epIn=0x81; private epOut=0x01; private claimed=false; private claimedInterface=0;
  lastTransportError: string | null = null;
  async open(dev:USBDevice) {
    this.dev=dev;
    this.lastTransportError = null;
    try {
      await dev.open();
      if (!dev.configuration) {
        const value = dev.configurations[0]?.configurationValue ?? 1;
        await dev.selectConfiguration(value);
      }
      if (!dev.configuration) throw new Error("LibreVNA has no USB configuration to select.");
      const interfaces = dev.configuration.interfaces;
      const bulkPair = (itf: USBInterface) => itf.alternates.find((item) => item.endpoints.some((endpoint) => endpoint.direction === "in" && endpoint.type === "bulk")
        && item.endpoints.some((endpoint) => endpoint.direction === "out" && endpoint.type === "bulk"));
      // Interface 0 carries the vendor-specific bulk pair on every LibreVNA build, but fall back to any
      // interface that has one so an unexpected firmware layout still connects.
      const itf = interfaces.find((item) => item.interfaceNumber === 0 && bulkPair(item))
        ?? interfaces.find((item) => bulkPair(item));
      const alt = itf ? bulkPair(itf) : undefined;
      if (!itf || !alt) {
        const seen = interfaces.map((item) => `#${item.interfaceNumber}/${item.alternates.map((a) => `${a.alternateSetting}:${a.interfaceClass.toString(16)}:${a.endpoints.map((endpoint) => `${endpoint.direction[0]}${endpoint.endpointNumber}/${endpoint.type}`).join(",") || "none"}`).join("|")}`).join("; ");
        throw new Error(`LibreVNA has no USB bulk IN/OUT pair (interfaces ${seen || "none"}, ${interfaces.length} total).`);
      }
      if (this.claimed) { try { await dev.releaseInterface(itf.interfaceNumber); } catch { /* not claimed */ } this.claimed = false; }
      try { await dev.claimInterface(itf.interfaceNumber); }
      catch (error) { throw new Error(`LibreVNA interface ${itf.interfaceNumber} could not be claimed (${error instanceof Error ? error.message : String(error)}) — close LibreVNA-GUI or any other program using the device and retry.`); }
      this.claimed = true;
      // WebUSB does not activate a discovered alternate automatically. Leaving alt 0 active while
      // using endpoints from another alternate makes transfers stall on some Windows WinUSB setups.
      await dev.selectAlternateInterface(itf.interfaceNumber, alt.alternateSetting);
      this.epIn = alt.endpoints.find((endpoint) => endpoint.direction === "in" && endpoint.type === "bulk")!.endpointNumber;
      this.epOut = alt.endpoints.find((endpoint) => endpoint.direction === "out" && endpoint.type === "bulk")!.endpointNumber;
      this.claimedInterface = itf.interfaceNumber;
      void (async () => {
        while (!this.closed) {
          try {
            const result = await dev.transferIn(this.epIn, 4096);
            // A halted endpoint is recoverable: clear it and keep polling instead of killing the link.
            if (result.status === "stall") {
              try { await dev.clearHalt("in", this.epIn); continue; }
              catch (error) { this.lastTransportError = error instanceof Error ? error.message : String(error); break; }
            }
            if (result.status !== "ok") throw new Error(`transferIn ${result.status}`);
            if (result.data?.byteLength) this.push(new Uint8Array(result.data.buffer, result.data.byteOffset, result.data.byteLength));
          } catch (error) {
            this.lastTransportError = error instanceof Error ? error.message : String(error);
            break;
          }
        }
        this.markClosed();
      })().catch(() => this.markClosed());
    } catch (error) {
      this.lastTransportError = error instanceof Error ? error.message : String(error);
      await this.close();
      throw error;
    }
  }
  protected async write(bytes:Uint8Array) {
    const result = await this.dev.transferOut(this.epOut, bytes as BufferSource);
    if (result.status !== "ok") {
      this.lastTransportError = `transferOut ${result.status}`;
      throw new Error(`LibreVNA USB write failed: ${result.status}`);
    }
  }
  async close() {
    // Wake pending readers first: they would otherwise sit until their own timeout expires.
    this.markClosed();
    if (!this.dev?.opened) return;
    if (this.claimed) { try { await this.dev.releaseInterface(this.claimedInterface); } catch { /* already released */ } this.claimed = false; }
    try { await this.dev.close(); } catch { /* already closed */ }
  }
}

export class LibreVNA {
  readonly link:LinkBase; info:LibreVNADriverInfo|null=null; temperature:number|null=null;
  stats:LibreVNAStats={records:0,badChecksum:0,sweeps:0,lastSweepMs:0};
  private frames=new LibreVNAFrameReader(); private queue:Promise<unknown>=Promise.resolve(); private serial=""; private powerCdbm=0; private ifbw=1000; private running=false; private protocolMismatch:{device:number;host:number}|null=null; private runningSettings:Uint8Array|null=null; private standbyOk=true;
  constructor(link:LinkBase,serial:string){this.link=link;this.serial=serial;}
  static async open(dev:USBDevice):Promise<LibreVNA>{ const link=new LibreVNALink(); const v=new LibreVNA(link,dev.serialNumber||""); try{await link.open(dev);return v;}catch(e){await link.close();throw e;} }
  exclusive<T>(fn:()=>Promise<T>):Promise<T>{const r=this.queue.then(fn,fn);this.queue=r.catch(()=>undefined);return r;}
  private async nextFrame(deadline:number):Promise<LibreVNAFrame>{
    for(;;){
      if(this.link.closed)throw new Error(`LibreVNA was disconnected${this.link instanceof LibreVNALink&&this.link.lastTransportError?` (${this.link.lastTransportError})`:""}.`);
      const buffered=this.link.readAvailable();if(buffered.length)this.frames.push(buffered);
      const f=this.frames.next();if(f){this.stats.records++;this.stats.badChecksum=this.frames.badChecksums;return f;}
      const left=deadline-Date.now();if(left<=0)throw new Error("LibreVNA did not reply in time.");
      // Wait for the transport to buffer bytes instead of consuming one: a bare read(1) would eat
      // the 0x5a frame header and desynchronise the stream, dropping the first frame of a burst.
      await this.link.waitForData(left);
    }
  }
  /** Send a command; `flush` drops stale frames first so an old Nack can't be mistaken for a rejection. */
  private async packet(type:keyof typeof LV_PACKET,payload=new Uint8Array(),flush=false){if(flush)this.link.flush();try{await this.link.send(encodeFrame(type,payload));}catch(error){throw new Error(`LibreVNA USB ${type} transfer failed (${this.link instanceof LibreVNALink ? this.link.lastTransportError ?? (error instanceof Error ? error.message : String(error)) : error instanceof Error ? error.message : String(error)}).`);}}
  private async waitAck(timeout:number){const end=Date.now()+timeout;while(Date.now()<end){const f=await this.nextFrame(end);if(f.type==="Ack")return;if(f.type==="Nack")throw new Error("LibreVNA rejected the command.");if(f.type==="DeviceStatus")this.applyStatus(f.payload);}throw new Error("LibreVNA did not acknowledge the command.");}
  private applyStatus(p:Uint8Array){const hw=this.info?.hardware??1, offset=hw===1?3:1;if(p.length>offset)this.temperature=p[offset];if(this.info)this.info.temperature=this.temperature;}
  async init():Promise<LibreVNADriverInfo>{return this.exclusive(async()=>{
    try{await this.packet("SetIdle",new Uint8Array(),true);await this.waitAck(2500);}catch{/* older protocol or already idle */}
    await this.packet("RequestDeviceInfo",new Uint8Array([LIBREVNA_PROTOCOL&255,LIBREVNA_PROTOCOL>>8]),true);let packetInfo:LibreVNAInfo|undefined;const until=Date.now()+2500;
    while(!packetInfo){const f=await this.nextFrame(until);if(f.type==="Nack")throw new Error("LibreVNA rejected RequestDeviceInfo (host protocol payload?).");if(f.type==="DeviceInfo")packetInfo=parseDeviceInfo(f.payload,this.serial);}
    const mismatch=packetInfo.protocol!==LIBREVNA_PROTOCOL?{device:packetInfo.protocol,host:LIBREVNA_PROTOCOL}:null;this.protocolMismatch=mismatch;
    this.info={...packetInfo,variant:packetInfo.hardware,model:"LibreVNA",sweepMaxHz:packetInfo.maxHz,temperature:null,...(mismatch?{protocolMismatch:mismatch}:{})};
    this.ifbw=Math.max(packetInfo.minIfbw,Math.min(packetInfo.maxIfbw,this.ifbw));
    try{await this.packet("RequestDeviceStatus");const end=Date.now()+1500;while(Date.now()<end){const f=await this.nextFrame(end);if(f.type==="DeviceStatus"){this.applyStatus(f.payload);break;}}}catch{/* optional status */}
    return this.info;
  });}
  get protocolMismatchInfo(){return this.protocolMismatch;}
  getStats(){return {...this.stats};}
  readSerial(){return Promise.resolve(this.serial);}
  async readStatus(){return this.exclusive(async()=>{await this.packet("RequestDeviceStatus");const end=Date.now()+1500;while(Date.now()<end){const f=await this.nextFrame(end);if(f.type==="DeviceStatus"){this.applyStatus(f.payload);return {temperature:this.temperature,payload:f.payload};}}throw new Error("LibreVNA status timed out.");});}
  setIfbw(hz:number){if(!this.info)throw new Error("Connect to LibreVNA before setting IF bandwidth.");this.ifbw=Math.max(this.info.minIfbw,Math.min(this.info.maxIfbw,Math.round(hz)));return Promise.resolve(this.ifbw);}
  setPower(dbm:number){if(!this.info)throw new Error("Connect to LibreVNA before setting power.");this.powerCdbm=Math.max(this.info.minPowerCdbm,Math.min(this.info.maxPowerCdbm,Math.round(dbm*100)));return Promise.resolve(this.powerCdbm/100);}
  private supported(){if(this.protocolMismatch)throw new Error(`LibreVNA protocol ${this.protocolMismatch.device} is unsupported (expected ${this.protocolMismatch.host}); update firmware to enable sweeps.`);if(!this.info)throw new Error("LibreVNA is not initialized.");}
  private makeSweepSettings(s:{start:number;stop:number;points:number}){
    const b=new Uint8Array(31),d=new DataView(b.buffer), n=Math.max(1,Math.min(this.info?.maxPoints ?? 65535,Math.floor(s.points)));
    // The firmware subtracts f_stop - f_start as unsigned, so a reversed span would wrap around.
    const start=Math.max(0,Math.round(s.start)), stop=Math.max(start,Math.round(s.stop));
    d.setBigUint64(0,BigInt(start),true);d.setBigUint64(8,BigInt(stop),true);d.setUint16(16,n,true);d.setUint32(18,this.ifbw,true);d.setInt16(22,this.powerCdbm,true);b[24]=this.standbySupported()?0x0d:0x0c;d.setUint16(25,0x2441,true);d.setInt16(27,this.powerCdbm,true);d.setUint16(29,0,true);return {bytes:b,n,start,stop};
  }
  /** Standby operation (protocol 13+) is turned off for the session when a firmware rejects the trigger. */
  private standbySupported(){return this.standbyOk&&(this.info?.protocol??0)>=13;}
  /** Trigger one sweep on a standby-configured device; returns its first datapoint or null when the
   * firmware no longer accepts the trigger (it timed out to idle or does not implement it). */
  private async initiateSweep(o:LibreVNASweepOptions):Promise<LibreVNAFrame|null>{
    await this.packet("InitiateSweep",new Uint8Array());
    const end=Date.now()+1000;
    for(;;){
      if(o.signal?.aborted){await this.stopUnlocked();throw new AbortError();}
      const left=end-Date.now();if(left<=0)return null;
      let f:LibreVNAFrame;
      try{f=await this.nextFrame(left);}catch(error){if(this.link.closed)throw error;if(Date.now()>=end)return null;continue;}
      if(f.type==="Datapoint")return f;
      if(f.type==="Nack")return null;
      if(f.type==="DeviceStatus")this.applyStatus(f.payload);
    }
  }
  private async ensureSweep(s:{start:number;stop:number;points:number}){
    const {bytes,n,start,stop}=this.makeSweepSettings(s);
    if(this.running && this.runningSettings && bytes.every((b,i)=>b===this.runningSettings![i]))return {n,start,stop};
    this.runningSettings=bytes.slice();await this.packet("SweepSettings",bytes,true);await this.waitAck(5000);this.running=true;return {n,start,stop};
  }
  private point(p:ReturnType<typeof parseDatapoint>):LibreVNAPoint|null{if(!p)return null;const a=datapointRatio(p,0,1),b=datapointRatio(p,0,2),c=datapointRatio(p,1,1),d=datapointRatio(p,1,2);if(!a||!b||!c||!d)return null;return {f:p.frequency,s11:a,s21:b,s12:c,s22:d};}
  private async sweepOne(s:{start:number;stop:number;points:number},o:LibreVNASweepOptions,prefix:LibreVNAPoint[]):Promise<LibreVNAPoint[]>{
    let {n,start,stop}=await this.ensureSweep(s);
    // Standby operation: ask for exactly one sweep instead of waiting for a free-running stream
    // to reach point 0 again. A rejected or silent trigger reconfigures once and retries; when
    // that fails too, standby is disabled for the session and the old free-running handoff is used.
    let firstFrame:LibreVNAFrame|null=null;
    if(this.standbySupported()){
      firstFrame=await this.initiateSweep(o);
      if(!firstFrame){
        this.runningSettings=null;
        ({n,start,stop}=await this.ensureSweep(s));
        firstFrame=await this.initiateSweep(o);
        if(!firstFrame){
          this.standbyOk=false;
          this.runningSettings=null;
          ({n,start,stop}=await this.ensureSweep(s));
        }
      }
    }
    const pts:(LibreVNAPoint|undefined)[]=new Array(n), step=n>1?(stop-start)/(n-1):0;
    // Equal start/stop puts the firmware in zero-span mode: datapoints then carry a timestamp in
    // the frequency field, so the frequency check has to be skipped for them.
    const zeroSpan=start===stop;
    // Budget in milliseconds: 10× the nominal 1/IFBW dwell per point, never less than 100 ms each.
    const perPoint=Math.max(100,Math.ceil(10_000/Math.max(1,this.ifbw)));
    let got=0,started=false,last=Date.now(),deadline=Date.now()+Math.max(10_000,n*perPoint);
    while (got < n) {
      if (o.signal?.aborted) { await this.stopUnlocked(); throw new AbortError(); }
      if (Date.now() >= deadline) { await this.stopUnlocked(); throw new Error(`LibreVNA sweep incomplete: received ${got} of ${n} points.`); }
      let f: LibreVNAFrame;
      if (firstFrame) { f = firstFrame; firstFrame = null; }
      else {
        try { f = await this.nextFrame(Math.min(deadline, Date.now() + 1000)); }
        catch (error) { if (this.link.closed) throw error; continue; }
      }
      if (f.type === "DeviceStatus") { this.applyStatus(f.payload); continue; }
      if (f.type !== "Datapoint") continue;
      const dp=parseDatapoint(f.payload);if(!dp||dp.index>=n)continue;if(dp.index===0){if(started&&got<n){pts.fill(undefined);got=0;last=Date.now();}started=true;}else if(!started)continue;if(pts[dp.index])continue;
      const point=this.point(dp);if(!point)continue;
      if(zeroSpan) point.f=start;
      else{
        // Match the firmware's own integer-truncated frequency so narrow steps are not rejected.
        const expected=n>1?start+Math.floor(((stop-start)*dp.index)/(n-1)):start;
        if(Math.abs(dp.frequency-expected)>Math.max(2,Math.abs(step)*0.01))continue;
      }
      pts[dp.index]=point;got++;if(got%Math.max(1,Math.floor(n/8))===0||Date.now()-last>=40){last=Date.now();o.onProgress?.(got/n);o.onPartial?.([...prefix,...pts.filter((x):x is LibreVNAPoint=>!!x)]);}}
    o.onProgress?.(1);
    return pts as LibreVNAPoint[];
  }
  sweepSegments(segments:{start:number;stop:number;points:number}[],options:LibreVNASweepOptions={},maxPerSegment=65535):Promise<LibreVNAPoint[]>{return this.exclusive(async()=>{this.supported();const t=performance.now(),out:LibreVNAPoint[]=[];let total=segments.reduce((a,s)=>a+s.points,0),done=0;for(const seg of segments){const span=(seg.stop-seg.start)/Math.max(1,seg.points-1);const chunkSize = Math.max(1, Math.min(maxPerSegment, this.info!.maxPoints));for(let i=0;i<seg.points;i+=chunkSize){if(options.signal?.aborted){await this.stopUnlocked();throw new AbortError();}const count=Math.min(chunkSize,seg.points-i),part={start:seg.start+i*span,stop:seg.start+(i+count-1)*span,points:count};const got=await this.sweepOne(part,{...options,onProgress:p=>options.onProgress?.((done+p*count)/total)},out);out.push(...got);done+=count;}}this.stats.sweeps++;this.stats.lastSweepMs=performance.now()-t;return out;});}
  sweep(startHz:number,stopHz:number,points:number,options:LibreVNASweepOptions={}){return this.sweepSegments([{start:startHz,stop:stopHz,points}],options);}
  private async stopUnlocked(){if(!this.running)return;this.running=false;this.runningSettings=null;await this.packet("SetIdle",new Uint8Array(),true);try{await this.waitAck(1000);}catch{/* idle acknowledged late */}}
  stop(){return this.exclusive(()=>this.stopUnlocked());}
  flashFirmware(data:Uint8Array,onProgress:(fraction:number)=>void=()=>{},signal?:AbortSignal):Promise<void>{return this.exclusive(async()=>{const h=parseLibreVNAFirmware(data);if(this.info&&this.info.revision<66)throw new Error(`Hardware revision ${String.fromCharCode(this.info.revision)} cannot be updated over USB (requires B or later).`);if(this.info?.hardware===1&&!this.protocolMismatch&&h.magic!=="VNA!")throw new Error("Firmware image is not for LibreVNA V1.");
    // One overall budget so a device that stops acknowledging cannot hold the queue for hours.
    const end=Date.now()+60_000+Math.ceil(data.length/LIBREVNA_FW_CHUNK)*500;
    await this.stopUnlocked();await this.packet("ClearFlash",new Uint8Array(),true);await this.waitAck(Math.max(1,Math.min(20000,end-Date.now())));onProgress(.02);
    for(let at=0;at<data.length;at+=LIBREVNA_FW_CHUNK){
      if(signal?.aborted)throw new AbortError();
      const left=end-Date.now();if(left<=0)throw new Error("LibreVNA firmware update timed out.");
      const p=new Uint8Array(4+LIBREVNA_FW_CHUNK);new DataView(p.buffer).setUint32(0,at,true);p.set(data.subarray(at,at+LIBREVNA_FW_CHUNK),4);
      await this.packet("FirmwarePacket",p,true);await this.waitAck(Math.max(1,Math.min(2500,left)));onProgress(.02+.96*(at+LIBREVNA_FW_CHUNK)/data.length);}
    await this.packet("PerformFirmwareUpdate");
    // The device reprograms itself and reboots while handling this command, so the ACK usually never
    // arrives and the transport drops. Only an explicit rejection is a real failure.
    try{await this.waitAck(8000);}catch(error){if(error instanceof Error&&/rejected the command/.test(error.message))throw error;}
    onProgress(1);});}
  async close(){try{await this.exclusive(()=>this.stopUnlocked());}finally{await this.link.close();}}
}
