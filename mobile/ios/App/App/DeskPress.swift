import Foundation

// What a button outside the app does (DeskButtons.swift), in the app. A press has nothing to say an answer with, so what
// came of it is what the lock screen shows: at once as it will be, then as it is, or why it is not.

@available(iOS 17.0, *)
extension DeskButtonIntent: MayorlyIntent {
    func press() async {
        guard let does = Does(rawValue: words) else { return }
        // One that is over by now shows a block after it, and that is the one that was pressed.
        let was = DeskActivity.shown?.now
        // The button was drawn beside a task that is off the desk by now: it clears no other.
        if does == .done, let of, var other = was, other.done != of {
            other.note = "That one is over"
            _ = try? await DeskActivity.show(other)
            return
        }
        let meanwhile = was?.pressed(does)
        if let meanwhile { _ = try? await DeskActivity.show(meanwhile) }
        let a = await ask(SiriCommand(kind: .say, text: words, of: of))
        // The desk was moved: its own answer has set all this, or the page has.
        guard let was, let meanwhile, a.ring == nil, DeskActivity.shown == meanwhile else { return }
        var back = was
        // Nothing was done. Nobody could be reached, or there was nothing to do; both are said in a few words.
        back.note = a.lost == true ? "No connection. Open Mayorly" : a.says.count > 40 ? nil : a.says
        _ = try? await DeskActivity.show(back)
    }
}

@available(iOS 16.2, *)
extension DeskAttributes.ContentState {
    /// What it looks like from the press until the answer.
    @available(iOS 17.0, *)
    func pressed(_ does: DeskButtonIntent.Does) -> Self {
        var s = self
        s.note = nil
        switch does {
        case .pause where !s.paused:
            s.left = s.end.map { max(0, $0.timeIntervalSinceNow) } ?? -s.start.timeIntervalSinceNow
            s.paused = true
            s.kind += ", paused"
        case .resume where s.paused:
            let whole = s.end.map { $0.timeIntervalSince(s.start) }
            s.start = Date().addingTimeInterval(whole.map { s.left - $0 } ?? -s.left)
            s.end = whole.map { s.start.addingTimeInterval($0) }
            s.paused = false
            s.kind = s.kind.replacingOccurrences(of: ", paused", with: "")
        default:
            s.note = "One moment"
        }
        return s
    }
}
