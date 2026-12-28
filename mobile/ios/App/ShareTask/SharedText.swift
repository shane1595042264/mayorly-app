import Foundation

// One line for a task out of what another app shares: a page comes as its title and its address, some text as it is.

enum SharedText {
    /// What goes to the server at once (server/src/siri.ts takes 500). A longer one waits for Mayorly to be opened.
    static let most = 480
    /// However long the address is, this much of the words stays.
    private static let least = 80

    static func line(_ words: String, link: String?) -> String {
        let words = flat(words)
        guard let link, !link.isEmpty, !words.contains(link) else { return cut(words, most) }
        guard !words.isEmpty else { return link }
        return "\(cut(words, max(least, most - link.utf16.count - 1))) \(link)"
    }

    /// With the word in front that files it where it was picked to go.
    static func filed(_ line: String, under prefix: String) -> String {
        prefix.isEmpty ? flat(line) : "\(prefix): \(flat(line))"
    }

    /// On one line, with single spaces.
    static func flat(_ text: String) -> String {
        text.split(whereSeparator: \.isWhitespace).joined(separator: " ")
    }

    /// Whole characters, no more of them than so many as JavaScript counts them.
    private static func cut(_ text: String, _ most: Int) -> String {
        guard text.utf16.count > most else { return text }
        var (out, size) = ("", 0)
        for c in text {
            size += c.utf16.count
            if size > most - 1 { break }
            out.append(c)
        }
        return out.trimmingCharacters(in: .whitespaces) + "\u{2026}"
    }
}
