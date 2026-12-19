import { describe, expect, it } from "vitest";
import { crc32, encodeFrame, LibreVNAFrameReader, parseDeviceInfo, parseDatapoint, datapointRatio } from "./librevna-protocol";
import { parseLibreVNAFirmware } from "./librevna-firmware";
import { LibreVNA } from "./librevna";
import { AbortError } from "./litevna";
import { LinkBase } from "./links";
import { LV_PACKET } from "./librevna-protocol";

function deviceInfo(protocol:number) {
  const legacy=protocol<=9, base=legacy?10:7, p=new Uint8Array(base+50), d=new DataView(p.buffer);
  d.setUint16(0,protocol,true);p.set([1,6,5],2);if(legacy)p[5]=68;else{p[5]=1;p[6]=66;}
  d.setBigUint64(base,10_000n,true);d.setBigUint64(base+8,6_000_000_000n,true);d.setUint32(base+16,6,true);d.setUint32(base+20,50_000,true);d.setUint16(base+24,4501,true);d.setInt16(base+26,-4000,true);d.setInt16(base+28,0,true);return p;
}
describe("LibreVNA protocol",()=>{
  it("frames split packets and allows zero CRC only on datapoints",()=>{
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
    const encoded=encodeFrame("Ack"), reader=new LibreVNAFrameReader();reader.push(encoded.subarray(0,3));expect(reader.next()).toBeNull();reader.push(encoded.subarray(3));expect(reader.next()?.type).toBe("Ack");
    const dp=encodeFrame("Datapoint",new Uint8Array(12));dp.fill(0,dp.length-4);reader.push(dp);expect(reader.next()?.type).toBe("Datapoint");
  });
  it("decodes protocol <=9 info using legacy offsets",()=>{const i=parseDeviceInfo(deviceInfo(8));expect(i.hardware).toBe(1);expect(i.revision).toBe(68);expect(i.maxHz).toBe(6_000_000_000);expect(i.maxPoints).toBe(4501);});
  it("parses structure-of-arrays datapoints and computes all stage ratios",()=>{
    const p=new Uint8Array(12+6*9),d=new DataView(p.buffer);d.setBigUint64(0,100_000_000n,true);d.setUint16(10,2,true);
    const vals:[[number,number,number],[number,number,number],[number,number,number],[number,number,number],[number,number,number],[number,number,number]]=[[.5,0,1],[1,0,2],[2,0,0x13],[.25,0,0x21],[.5,0,0x22],[1,0,0x33]];
    vals.forEach((v,i)=>{d.setFloat32(12+4*i,v[0],true);d.setFloat32(12+24+4*i,v[1],true);p[12+48+i]=v[2];});
    const dp=parseDatapoint(p)!;expect(datapointRatio(dp,0,1)).toEqual([.25,0]);expect(datapointRatio(dp,0,2)).toEqual([.5,0]);expect(datapointRatio(dp,1,1)).toEqual([.25,0]);expect(datapointRatio(dp,1,2)).toEqual([.5,0]);
  });
});
class MockLibreLink extends LinkBase {
  requests:{type:number;payload:Uint8Array}[]=[]; pendingFrames:Uint8Array[]=[]; omitPointOnce:number|null=null; duplicateCycle=false; cycle=0;
  protected async write(bytes:Uint8Array){const type=bytes[3],payload=bytes.slice(4,-4);this.requests.push({type,payload});const reply=(kind:number,p=new Uint8Array())=>{const frame=encodeFrame(Object.keys(LV_PACKET).find(k=>LV_PACKET[k as keyof typeof LV_PACKET]===kind) as keyof typeof LV_PACKET,p);this.push(frame);};
    if(type===LV_PACKET.SetIdle||type===LV_PACKET.RequestDeviceStatus||type===LV_PACKET.SweepSettings||type===LV_PACKET.RequestDeviceInfo){reply(LV_PACKET.Ack);}
    if(type===LV_PACKET.RequestDeviceInfo)reply(LV_PACKET.DeviceInfo,deviceInfo(14));
    if(type===LV_PACKET.RequestDeviceStatus)reply(LV_PACKET.DeviceStatus,new Uint8Array([0,0,0,40,0,0]));
    if(type===LV_PACKET.SweepSettings){const d=new DataView(payload.buffer,payload.byteOffset),start=Number(d.getBigUint64(0,true)),stop=Number(d.getBigUint64(8,true)),n=d.getUint16(16,true);this.cycle++;const zeroSpan=start===stop;for(let pass=0;pass<(this.duplicateCycle?2:1);pass++){for(let i=0;i<n;i++){if(this.omitPointOnce===i){this.omitPointOnce=null;continue;}const p=new Uint8Array(66),v=new DataView(p.buffer);/* zero-span datapoints carry a microsecond timestamp where the frequency normally is */v.setBigUint64(0,BigInt(zeroSpan?i*1250:start+Math.floor(((stop-start)*i)/(n-1))),true);v.setUint16(10,i,true);const values=[[.5,0,1],[1,0,2],[2,0,0x13],[.25,0,0x21],[.5,0,0x22],[1,0,0x33]] as const;values.forEach((x,j)=>{v.setFloat32(12+4*j,x[0],true);v.setFloat32(36+4*j,x[1],true);p[60+j]=x[2];});const frame=encodeFrame("Datapoint",p);frame.fill(0,frame.length-4);this.push(frame);}}}
  }
  async close(){this.markClosed();}
}

describe("LibreVNA driver mock integration",()=>{
  it("initializes, sends request protocol and completes a regular grid sweep",async()=>{
    const link=new MockLibreLink(),v=new LibreVNA(link as never,"mock-serial");const info=await v.init();expect(info.fwMajor).toBe(1);expect((await v.readSerial())).toBe("mock-serial");
    const request=link.requests.find(x=>x.type===LV_PACKET.RequestDeviceInfo)!;expect([...request.payload]).toEqual([14,0]);
    await v.setIfbw(1200);await v.setPower(-10);const points=await v.sweep(1_000_000,3_000_000,3);expect(points.map(p=>p.f)).toEqual([1_000_000,2_000_000,3_000_000]);expect(points[0].s11).toEqual([.25,0]);expect(points[0].s21).toEqual([.5,0]);expect(points[0].s12).toEqual([.25,0]);expect(points[0].s22).toEqual([.5,0]);
    const settings=link.requests.find(x=>x.type===LV_PACKET.SweepSettings)!,d=new DataView(settings.payload.buffer,settings.payload.byteOffset);expect(d.getUint32(18,true)).toBe(1200);expect(d.getInt16(22,true)).toBe(-1000);await v.close();
  });
  it("configures standby and triggers one sweep per round",async()=>{
    const link=new MockLibreLink(),v=new LibreVNA(link as never,"mock");await v.init();
    await v.sweep(1_000_000,3_000_000,3);
    const settings=link.requests.filter(x=>x.type===LV_PACKET.SweepSettings)[0];
    expect(settings.payload[24]&1, "standby bit in the configuration byte").toBe(1);
    expect(link.requests.some(x=>x.type===LV_PACKET.InitiateSweep),"the round is triggered").toBe(true);
    await v.close();
  });
  it("reuses identical settings and resets missing points at the next cycle",async()=>{const link=new MockLibreLink(),v=new LibreVNA(link as never,"mock");await v.init();link.omitPointOnce=1;link.duplicateCycle=true;const first=await v.sweep(1_000_000,3_000_000,3);expect(first).toHaveLength(3);expect(link.requests.filter(x=>x.type===LV_PACKET.SweepSettings)).toHaveLength(1);await v.close();});
  it("throws AbortError for an already aborted sweep",async()=>{const v=new LibreVNA(new MockLibreLink() as never,"mock");await v.init();const c=new AbortController();c.abort();await expect(v.sweep(1,2,2,{signal:c.signal})).rejects.toBeInstanceOf(AbortError);await v.close();});
  it("completes a zero-span (CW) sweep whose datapoints carry timestamps instead of frequencies",async()=>{
    const link=new MockLibreLink(),v=new LibreVNA(link as never,"mock");await v.init();
    const points=await v.sweep(435_000_000,435_000_000,4);
    expect(points).toHaveLength(4);
    expect(points.map(p=>p.f)).toEqual([435_000_000,435_000_000,435_000_000,435_000_000]);
    expect(points[0].s11).toEqual([.25,0]);
    await v.close();
  });
  it("accepts the integer-truncated grid the firmware reports on a narrow span",async()=>{
    const link=new MockLibreLink(),v=new LibreVNA(link as never,"mock");await v.init();
    // A segmented plan hands over fractional bounds; the device rounds them and then divides with
    // integer truncation, which drifts from a floating-point grid by more than the 1 Hz tolerance.
    const start=100_000_000.49,stop=100_100_251.7,n=1024,sr=Math.round(start),er=Math.round(stop);
    const points=await v.sweep(start,stop,n);
    expect(points).toHaveLength(n);
    expect(points.map(p=>p.f)).toEqual(Array.from({length:n},(_,i)=>sr+Math.floor(((er-sr)*i)/(n-1))));
    await v.close();
  });
  it("reports the transport error when the link died",async()=>{
    const link=new MockLibreLink(),v=new LibreVNA(link as never,"mock");await v.init();
    await link.close();
    await expect(v.sweep(1_000_000,2_000_000,2)).rejects.toThrow(/disconnected/);
  });
});

describe("LibreVNA firmware",()=>{
  /** Build a .vnafw the way AssembleFirmware.py does: magic, ranges, then a chained CRC32. */
  function image(seed:"chained"|"standard") {
    const bytes=new Uint8Array(512),d=new DataView(bytes.buffer);
    bytes.set(new TextEncoder().encode("VNA!"));
    d.setUint32(4,24,true);d.setUint32(8,256,true);d.setUint32(12,280,true);d.setUint32(16,232,true);
    for(let i=24;i<512;i++)bytes[i]=(i*37)&0xff;
    d.setUint32(20,seed==="chained"?crc32(bytes.subarray(24,512),0):crc32(bytes.subarray(24,512)),true);
    return bytes;
  }
  it("accepts the chained CRC that AssembleFirmware.py writes",()=>{
    const bytes=image("chained");const h=parseLibreVNAFirmware(bytes);
    expect(h).toMatchObject({magic:"VNA!",fpgaOffset:24,fpgaSize:256,cpuOffset:280,cpuSize:232,end:512});
  });
  it("also accepts the plain CRC32 seed used by some builds",()=>{expect(parseLibreVNAFirmware(image("standard")).magic).toBe("VNA!");});
  it("rejects corruption and unknown magic",()=>{
    const bytes=image("chained");bytes[80]^=1;expect(()=>parseLibreVNAFirmware(bytes)).toThrow(/checksum/i);
    const bad=image("chained");bad.set(new TextEncoder().encode("XXXX"));expect(()=>parseLibreVNAFirmware(bad)).toThrow(/magic/i);
  });
});
