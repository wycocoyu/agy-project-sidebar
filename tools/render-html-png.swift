import AppKit
import WebKit

guard CommandLine.arguments.count >= 5 else {
    fputs("usage: swift render-html-png.swift <htmlPath> <outPath> <width> <height>\n", stderr)
    exit(2)
}

let htmlPath = CommandLine.arguments[1]
let outPath = CommandLine.arguments[2]
let w = Double(CommandLine.arguments[3]) ?? 1080
let h = Double(CommandLine.arguments[4]) ?? 640

let app = NSApplication.shared
app.setActivationPolicy(.prohibited)

class SnapDelegate: NSObject, WKNavigationDelegate {
    let outPath: String
    let w: Double
    let h: Double

    init(_ outPath: String, _ w: Double, _ h: Double) {
        self.outPath = outPath
        self.w = w
        self.h = h
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.12) {
            let cfg = WKSnapshotConfiguration()
            cfg.rect = CGRect(x: 0, y: 0, width: self.w, height: self.h)
            cfg.snapshotWidth = NSNumber(value: self.w)
            webView.takeSnapshot(with: cfg) { img, err in
                if let err = err {
                    fputs("snapshot error: \(err)\n", stderr)
                    exit(1)
                }
                guard let img = img,
                      let tiff = img.tiffRepresentation,
                      let rep = NSBitmapImageRep(data: tiff),
                      let png = rep.representation(using: .png, properties: [:]) else {
                    fputs("png encode failed\n", stderr)
                    exit(1)
                }
                do {
                    try png.write(to: URL(fileURLWithPath: self.outPath))
                    exit(0)
                } catch {
                    fputs("write failed: \(error)\n", stderr)
                    exit(1)
                }
            }
        }
    }
}

let html = try String(contentsOfFile: htmlPath, encoding: .utf8)
let wv = WKWebView(frame: CGRect(x: 0, y: 0, width: w, height: h), configuration: WKWebViewConfiguration())
wv.setValue(false, forKey: "drawsBackground")
let delegate = SnapDelegate(outPath, w, h)
wv.navigationDelegate = delegate

let win = NSWindow(
    contentRect: CGRect(x: -10000, y: -10000, width: w, height: h),
    styleMask: [.borderless],
    backing: .buffered,
    defer: false
)
win.contentView = wv
wv.loadHTMLString(html, baseURL: URL(fileURLWithPath: htmlPath).deletingLastPathComponent())

DispatchQueue.main.asyncAfter(deadline: .now() + 15) {
    fputs("timeout rendering \(outPath)\n", stderr)
    exit(3)
}
app.run()
