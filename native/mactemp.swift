// 맥 온도 센서(IOHID) 읽기 — 비밀번호 없이. 출력: JSON {cpu(칩 최고), cpuAvg, battery, ssd, state(열 단계)}
import Foundation
import IOKit

typealias Client = OpaquePointer
@_silgen_name("IOHIDEventSystemClientCreate") func IOHIDEventSystemClientCreate(_ a: CFAllocator?) -> Client
@_silgen_name("IOHIDEventSystemClientSetMatching") func IOHIDEventSystemClientSetMatching(_ c: Client, _ m: CFDictionary)
@_silgen_name("IOHIDEventSystemClientCopyServices") func IOHIDEventSystemClientCopyServices(_ c: Client) -> CFArray?
@_silgen_name("IOHIDServiceClientCopyProperty") func IOHIDServiceClientCopyProperty(_ s: OpaquePointer, _ k: CFString) -> CFTypeRef?
@_silgen_name("IOHIDServiceClientCopyEvent") func IOHIDServiceClientCopyEvent(_ s: OpaquePointer, _ t: Int64, _ a: Int32, _ b: Int64) -> OpaquePointer?
@_silgen_name("IOHIDEventGetFloatValue") func IOHIDEventGetFloatValue(_ e: OpaquePointer, _ f: Int32) -> Double

let kTemp: Int64 = 15
let client = IOHIDEventSystemClientCreate(kCFAllocatorDefault)
IOHIDEventSystemClientSetMatching(client, ["PrimaryUsagePage": 0xff00, "PrimaryUsage": 5] as CFDictionary)
guard let services = IOHIDEventSystemClientCopyServices(client) as? [AnyObject] else { exit(1) }
var tdie: [Double] = [], battery: Double? = nil, ssd: Double? = nil
for s in services {
  let svc = OpaquePointer(Unmanaged.passUnretained(s).toOpaque())
  let name = (IOHIDServiceClientCopyProperty(svc, "Product" as CFString) as? String) ?? "?"
  guard let ev = IOHIDServiceClientCopyEvent(svc, kTemp, 0, 0) else { continue }
  let t = IOHIDEventGetFloatValue(ev, Int32(kTemp << 16))
  if !(t > 0 && t < 150) { continue }
  if name.hasPrefix("PMU tdie") { tdie.append(t) }
  else if name.hasPrefix("gas gauge battery") { battery = t }
  else if name.hasPrefix("NAND") { ssd = t }
}
// 12-03 인텔 맥(2012 맥북 등): IOHID에 PMU tdie가 없으니 SMC 키(TC0D·TC0E·TC0F·TC0P, 배터리 TB0T)로 읽음
// SMCKeyData_t(80바이트) 오프셋: key 0, keyInfo.dataSize 28, dataType 32, data8 42, bytes 48
func smcRead(_ conn: io_connect_t, _ key: String) -> Double? {
  let k = key.utf8.reduce(UInt32(0)) { $0 << 8 | UInt32($1) }
  func call(_ inp: [UInt8]) -> [UInt8]? {
    var i = inp, o = [UInt8](repeating: 0, count: 80), n = 80
    let r = IOConnectCallStructMethod(conn, 2, &i, 80, &o, &n)
    return r == kIOReturnSuccess && o[40] == 0 ? o : nil
  }
  var a = [UInt8](repeating: 0, count: 80)
  withUnsafeBytes(of: k) { for j in 0..<4 { a[j] = $0[j] } }
  a[42] = 9  // 키 정보 읽기
  guard let info = call(a) else { return nil }
  let size = info[28..<32].withUnsafeBytes { $0.loadUnaligned(as: UInt32.self) }
  let type = info[32..<36].withUnsafeBytes { $0.loadUnaligned(as: UInt32.self) }
  guard size > 0 && size <= 32 else { return nil }
  withUnsafeBytes(of: size) { for j in 0..<4 { a[28+j] = $0[j] } }
  a[42] = 5  // 값 읽기
  guard let v = call(a) else { return nil }
  let b = Array(v[48..<48+Int(size)])
  switch type {
  case 0x73703738 where b.count >= 2:  // "sp78" 부호 있는 8.8
    return Double(Int16(bitPattern: UInt16(b[0]) << 8 | UInt16(b[1]))) / 256
  case 0x666c7420 where b.count >= 4:  // "flt "
    return Double(b.withUnsafeBytes { $0.loadUnaligned(as: Float.self) })
  default: return nil
  }
}
if tdie.isEmpty {
  let svc = IOServiceGetMatchingService(0, IOServiceMatching("AppleSMC"))
  var conn: io_connect_t = 0
  if svc != 0 && IOServiceOpen(svc, mach_task_self_, 0, &conn) == kIOReturnSuccess {
    for key in ["TC0D", "TC0E", "TC0F", "TC0P", "TC0H"] {
      if let t = smcRead(conn, key), t > 0 && t < 150 { tdie.append(t) }
    }
    if battery == nil, let t = smcRead(conn, "TB0T"), t > 0 && t < 100 { battery = t }
    IOServiceClose(conn)
  }
  if svc != 0 { IOObjectRelease(svc) }
}
let states = ["normal", "fair", "serious", "critical"]
var out: [String: Any] = ["state": states[min(ProcessInfo.processInfo.thermalState.rawValue, 3)]]
if !tdie.isEmpty {
  out["cpu"] = (tdie.max()! * 10).rounded() / 10
  out["cpuAvg"] = (tdie.reduce(0, +) / Double(tdie.count) * 10).rounded() / 10
}
if let b = battery { out["battery"] = b }
if let d = ssd { out["ssd"] = d }
print(String(data: try! JSONSerialization.data(withJSONObject: out), encoding: .utf8)!)
