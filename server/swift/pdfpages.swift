// Render the first pages of a PDF as images (for drawings and scans with no text layer). Usage: pdfpages <PDF> <output folder> <page count>
// Output JSON: {"pages": total pages, "images": ["…/p0.png", …]}
import PDFKit
import AppKit

let a = CommandLine.arguments
guard a.count >= 3, let doc = PDFDocument(url: URL(fileURLWithPath: a[1])) else { print("{\"error\":\"cannot_open\"}"); exit(1) }
let want = a.count > 3 ? max(1, Int(a[3]) ?? 3) : 3
var out: [String] = []
for i in 0..<min(doc.pageCount, want) {
  guard let page = doc.page(at: i) else { continue }
  let b = page.bounds(for: .mediaBox)
  let s = 1400 / max(b.width, b.height)
  let img = page.thumbnail(of: CGSize(width: b.width * s, height: b.height * s), for: .mediaBox)
  if let tiff = img.tiffRepresentation, let rep = NSBitmapImageRep(data: tiff), let png = rep.representation(using: .png, properties: [:]) {
    let p = "\(a[2])/p\(i).png"
    if (try? png.write(to: URL(fileURLWithPath: p))) != nil { out.append(p) }
  }
}
let data = try! JSONSerialization.data(withJSONObject: ["pages": doc.pageCount, "images": out] as [String: Any])
print(String(data: data, encoding: .utf8)!)
