// Take a few evenly spaced frames from a video (so the model can see what is in it). Usage: frames <video> <output folder> <frame count>
// Output JSON: {"duration": seconds, "frames": ["…/f0.jpg", …]}
import AVFoundation
import AppKit

let a = CommandLine.arguments
guard a.count >= 3 else { print("{\"error\":\"usage\"}"); exit(1) }
let asset = AVURLAsset(url: URL(fileURLWithPath: a[1]))
let n = a.count > 3 ? max(1, Int(a[3]) ?? 4) : 4
let dur = CMTimeGetSeconds(asset.duration)
let gen = AVAssetImageGenerator(asset: asset)
gen.appliesPreferredTrackTransform = true
gen.maximumSize = CGSize(width: 1280, height: 1280)
gen.requestedTimeToleranceBefore = CMTime(seconds: 0.4, preferredTimescale: 600)
gen.requestedTimeToleranceAfter = CMTime(seconds: 0.4, preferredTimescale: 600)
var paths: [String] = []
if dur.isFinite && dur > 0 {
  for i in 0..<n {
    let t = CMTime(seconds: dur * (Double(i) + 0.5) / Double(n), preferredTimescale: 600)
    if let cg = try? gen.copyCGImage(at: t, actualTime: nil) {
      let rep = NSBitmapImageRep(cgImage: cg)
      if let d = rep.representation(using: .jpeg, properties: [.compressionFactor: 0.82]) {
        let p = "\(a[2])/f\(i).jpg"
        if (try? d.write(to: URL(fileURLWithPath: p))) != nil { paths.append(p) }
      }
    }
  }
}
let obj: [String: Any] = ["duration": dur.isFinite ? dur : 0, "frames": paths]
let data = try! JSONSerialization.data(withJSONObject: obj)
print(String(data: data, encoding: .utf8)!)
