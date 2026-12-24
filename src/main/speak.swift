// The voice Mayorly asks its questions with on a Mac (MAYOR-88, speak.ts): macOS's own, as sound. It plays nothing itself,
// needs no permission and opens no connection.
//
//   stdin   {"id":1,"text":"Which one?"}                       one line each, answered in their order
//   stdout  {"voice":"Samantha","plain":true}                  at the start, and when a better one was downloaded
//           {"id":1,"rate":22050,"sound":"<base64>"}           16 bits, one channel
//           {"id":1,"error":"..."}
//
// It is gone when its stdin is closed. Built by scripts/mac-watch.mjs, for macOS 12 and later.
import AVFoundation
import Foundation

struct Ask: Decodable { let id: Int; let text: String }

func put(_ line: [String: Any]) {
  guard var data = try? JSONSerialization.data(withJSONObject: line) else { return }
  data.append(10)
  FileHandle.standardOutput.write(data)
}

/// The best English voice there is here: one that was downloaded before the one macOS came with, never a joke or a person's own.
func bestVoice() -> AVSpeechSynthesisVoice? {
  let usual = AVSpeechSynthesisVoice(language: "en-US")
  func worth(_ v: AVSpeechSynthesisVoice) -> Int {
    var n = v.quality.rawValue * 100
    if #available(macOS 14.0, *), !v.voiceTraits.isEmpty { return -1 }
    // The old robots, which count as a voice like any other before macOS 14.
    if v.identifier.hasPrefix("com.apple.speech.synthesis") || v.identifier.hasPrefix("com.apple.eloquence") { n -= 90 }
    if v.language == "en-US" { n += 10 }
    if v.identifier == usual?.identifier { n += 5 }
    return n
  }
  return AVSpeechSynthesisVoice.speechVoices().filter { $0.language.hasPrefix("en") && worth($0) > 0 }.max { worth($0) < worth($1) } ?? usual
}

final class Speaker {
  private var synth = AVSpeechSynthesizer()
  private var voice: AVSpeechSynthesisVoice?
  private var asked: [Ask] = []
  private var busy = false

  func pick() {
    let best = bestVoice()
    if best?.identifier == voice?.identifier && voice != nil { return }
    voice = best
    put(["voice": best?.name ?? "", "plain": best?.quality == .default])
  }

  func say(_ a: Ask) {
    asked.append(a)
    next()
  }

  private func next() {
    guard !busy, !asked.isEmpty else { return }
    let a = asked.removeFirst()
    busy = true
    let u = AVSpeechUtterance(string: a.text)
    u.voice = voice
    var sound = Data()
    var rate = 0.0
    var over = false
    // Once for each: its end is told twice by some versions of macOS, and now and then not at all.
    let done = { [self] (error: String?) in
      if over { return }
      over = true
      if let error {
        synth = AVSpeechSynthesizer()
        put(["id": a.id, "error": error])
      } else {
        put(["id": a.id, "rate": Int(rate), "sound": sound.base64EncodedString()])
      }
      busy = false
      next()
    }
    synth.write(u) { buffer in
      DispatchQueue.main.async {
        guard !over, let p = buffer as? AVAudioPCMBuffer else { return }
        if p.frameLength == 0 { return done(sound.isEmpty ? "no sound came" : nil) }
        rate = p.format.sampleRate
        let n = Int(p.frameLength)
        if let c = p.int16ChannelData {
          sound.append(UnsafeBufferPointer(start: c[0], count: n))
        } else if let c = p.floatChannelData {
          let as16 = UnsafeBufferPointer(start: c[0], count: n).map { Int16(max(-1, min(1, $0)) * 32767) }
          as16.withUnsafeBufferPointer { sound.append($0) }
        }
      }
    }
    DispatchQueue.main.asyncAfter(deadline: .now() + 5) { done(sound.isEmpty ? "no sound came in time" : nil) }
  }
}

let speaker = Speaker()
speaker.pick()
if #available(macOS 14.0, *) {
  NotificationCenter.default.addObserver(forName: AVSpeechSynthesizer.availableVoicesDidChangeNotification, object: nil, queue: .main) { _ in speaker.pick() }
}
Thread.detachNewThread {
  while let line = readLine() {
    guard let a = try? JSONDecoder().decode(Ask.self, from: Data(line.utf8)) else { continue }
    DispatchQueue.main.async { speaker.say(a) }
  }
  exit(0)
}
RunLoop.main.run()
