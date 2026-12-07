// Read the text in a PDF (macOS PDFKit): pdftext <file.pdf> -> stdout
import Foundation
import PDFKit

let args = CommandLine.arguments
guard args.count > 1, let doc = PDFDocument(url: URL(fileURLWithPath: args[1])) else {
  FileHandle.standardError.write("cannot open pdf\n".data(using: .utf8)!)
  exit(2)
}
var out = ""
for i in 0..<doc.pageCount {
  if let p = doc.page(at: i), let s = p.string { out += s + "\n\n" }
}
FileHandle.standardOutput.write(out.data(using: .utf8)!)
