// On-device document reading: macOS Vision text recognition (Chinese + English + Russian), output one JSON line: [{text, x, y, w, h}]
// Usage: ocr <image path>
import Foundation
import Vision
import AppKit

let args = CommandLine.arguments
guard args.count > 1, let img = NSImage(contentsOfFile: args[1]),
      let cg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
  FileHandle.standardError.write("cannot open image\n".data(using: .utf8)!)
  exit(2)
}
let req = VNRecognizeTextRequest()
req.recognitionLevel = .accurate
req.usesLanguageCorrection = true
req.recognitionLanguages = ["zh-Hans", "en-US", "ru-RU"]
let handler = VNImageRequestHandler(cgImage: cg, options: [:])
do { try handler.perform([req]) } catch {
  FileHandle.standardError.write("ocr failed: \(error)\n".data(using: .utf8)!)
  exit(3)
}
var out: [[String: Any]] = []
for obs in (req.results ?? []) {
  guard let c = obs.topCandidates(1).first else { continue }
  let b = obs.boundingBox
  out.append(["text": c.string, "x": Double(b.origin.x), "y": Double(1 - b.origin.y - b.height), "w": Double(b.width), "h": Double(b.height)])
}
out.sort { (a, b) in
  let ay = a["y"] as! Double, by = b["y"] as! Double
  if abs(ay - by) > 0.012 { return ay < by }
  return (a["x"] as! Double) < (b["x"] as! Double)
}
let data = try! JSONSerialization.data(withJSONObject: out, options: [])
FileHandle.standardOutput.write(data)
