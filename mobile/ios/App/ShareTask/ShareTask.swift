import SwiftUI
import UIKit
import UniformTypeIdentifiers

// Mayorly in the share sheet of any app: some text, a link or a page becomes a task. The line is there to be changed,
// where it goes can be picked (the tray, unless it is), and Add hands it to the server as this phone, the way "Hey Siri,
// add" does. It is in the keychain first (SharedLine in Kept.swift), so without a network, signed out, or with the sheet
// swiped away in the middle of it, Mayorly takes it in when it is next opened: once, and never twice.

/// Named in Info.plist.
final class ShareViewController: UIViewController {
    override func viewDidLoad() {
        super.viewDidLoad()
        overrideUserInterfaceStyle = .dark
        let page = UIHostingController(rootView: ShareSheet(share: Share(extensionContext)))
        addChild(page)
        page.view.frame = view.bounds
        page.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(page.view)
        page.didMove(toParent: self)
    }
}

@MainActor @Observable
final class Share {
    enum Stage: Equatable { case reading, writing, adding, over(String) }

    var line = ""
    var place = ""
    private(set) var stage = Stage.reading
    /// Why it is still here.
    private(set) var trouble: String?
    let places: [WidgetFile.Place]
    private weak var context: NSExtensionContext?

    init(_ context: NSExtensionContext?) {
        self.context = context
        places = WidgetFile.read()?.places ?? [WidgetFile.Place(prefix: "", name: "Tray")]
    }

    /// Nothing is to be changed any more.
    var isOver: Bool { stage != .reading && stage != .writing }
    var canAdd: Bool { stage == .writing && !SharedText.flat(line).isEmpty }

    // MARK: What was shared

    func read() async {
        guard stage == .reading else { return }
        var (words, link) = ("", String?.none)
        for item in (context?.inputItems ?? []).compactMap({ $0 as? NSExtensionItem }) {
            for provider in item.attachments ?? [] {
                if link == nil, provider.hasItemConformingToTypeIdentifier(UTType.url.identifier), let url = await Self.load(URL.self, provider), !url.isFileURL {
                    link = url.absoluteString
                } else if words.isEmpty, provider.hasItemConformingToTypeIdentifier(UTType.plainText.identifier), let text = await Self.load(String.self, provider) {
                    words = text
                }
            }
            // A page's title.
            if words.isEmpty { words = item.attributedContentText?.string ?? item.attributedTitle?.string ?? "" }
        }
        line = SharedText.line(words, link: link)
        stage = .writing
    }

    private static func load<T: _ObjectiveCBridgeable & Sendable>(_ type: T.Type, _ provider: NSItemProvider) async -> T? where T._ObjectiveCType: NSItemProviderReading {
        await withCheckedContinuation { done in
            _ = provider.loadObject(ofClass: type) { found, _ in done.resume(returning: found) }
        }
    }

    // MARK: Adding it

    func add() async {
        guard canAdd else { return }
        var item = SharedLine(id: UUID().uuidString, line: SharedText.filed(line, under: place), at: Date().ms, sent: false, until: 0)
        do {
            try item.keep()
        } catch {
            trouble = "This could not be kept. Copy it and open Mayorly"
            return
        }
        trouble = nil
        stage = .adding
        let says = await send(&item)
        stage = .over(says ?? "Kept. It is added when you next open Mayorly")
        try? await Task.sleep(for: .seconds(says == nil ? 2.2 : 0.9))
        context?.completeRequest(returningItems: nil)
    }

    func cancel() {
        context?.cancelRequest(withError: CocoaError(.userCancelled))
    }

    private static let first = 5.0
    private static let again = 4.0

    /// What the server says to it. Nil: it stays, for Mayorly.
    private func send(_ item: inout SharedLine) async -> String? {
        guard let phone = Kept.json(SiriFile.self, Kept.phone), let session = Kept.json(SiriSession.self, Kept.session) else { return nil }
        let server = SiriServer(url: phone.url, phone: phone.phone, token: session.token)
        // One that went off and was never heard of again is asked for first: the account remembers the last command
        // alone, and after this one nobody could tell any more whether that one is in.
        for old in SharedLine.all() where old.sent && old.id != item.id {
            guard !old.busy, case .answered = await server.once(SiriCommand(id: old.id, kind: .add, text: old.line), talk: nil, within: 3, of: 3) else { return nil }
            SharedLine.remove(old.id)
        }
        item.sent = true
        item.until = Date().ms + (Self.first + Self.again + 1) * 1000
        // Written down before it goes: a sheet closed in the middle of it leaves behind that it may have got there.
        guard (try? item.keep()) != nil else { return nil }
        switch await server.ask(SiriCommand(id: item.id, kind: .add, text: item.line), talk: nil, within: Self.first, again: Self.again) {
        case .answered(let a):
            SharedLine.remove(item.id)
            // A line can set what rings: "remind me at five".
            await a.ring?.set()
            return a.says
        case .refused:
            item.sent = false
        case .lost:
            break
        }
        item.until = 0
        try? item.keep()
        return nil
    }
}

struct ShareSheet: View {
    @State var share: Share
    @FocusState private var writing: Bool

    private static let ground = Color(red: 0.055, green: 0.051, blue: 0.047)
    private static let surface = Color(red: 0.141, green: 0.133, blue: 0.122)

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            HStack(spacing: 10) {
                Button("Cancel") { share.cancel() }.buttonStyle(.plain).foregroundStyle(.white.opacity(0.7))
                Spacer()
                Image("tomato").interpolation(.none).resizable().frame(width: 16, height: 16).accessibilityHidden(true)
                Text("Mayorly").font(.headline)
                Spacer()
                Button { Task { await share.add() } } label: {
                    Text("Add").fontWeight(.semibold).foregroundStyle(.black).padding(.horizontal, 16).frame(minHeight: 36).background(Capsule().fill(.white))
                }
                .buttonStyle(.plain)
                .disabled(!share.canAdd)
                .opacity(share.canAdd ? 1 : 0.4)
            }
            TextField("What is it?", text: $share.line, axis: .vertical)
                .lineLimit(2...6)
                .font(.title3)
                .padding(14)
                .background(RoundedRectangle(cornerRadius: 14).fill(Self.surface))
                .focused($writing)
                .submitLabel(.done)
                .disabled(share.isOver)
                .onChange(of: share.line) { was, now in
                    // Return adds it: a task is one line. One pasted with several is put on one as it is added.
                    guard now.count == was.count + 1, now.contains("\n"), !was.contains("\n") else { return }
                    share.line = was
                    Task { await share.add() }
                }
            if share.places.count > 1 { places }
            said
            Spacer()
        }
        .padding(20)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .background(Self.ground)
        .foregroundStyle(.white)
        .task {
            await share.read()
            writing = true
        }
    }

    private var places: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Goes to").font(.subheadline.weight(.semibold)).foregroundStyle(.white.opacity(0.6))
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(share.places) { p in
                        let on = p.prefix == share.place
                        Button { share.place = p.prefix } label: {
                            HStack(spacing: 7) {
                                if let color = p.color { Circle().fill(Self.color(color)).frame(width: 8, height: 8) }
                                Text(p.name).font(.subheadline.weight(.semibold))
                            }
                            .padding(.horizontal, 14)
                            .frame(minHeight: 40)
                            .foregroundStyle(on ? .black : .white)
                            .background(Capsule().fill(on ? .white : Self.surface))
                        }
                        .buttonStyle(.plain)
                        .accessibilityAddTraits(on ? .isSelected : [])
                    }
                }
            }
            .disabled(share.isOver)
        }
    }

    @ViewBuilder private var said: some View {
        switch share.stage {
        case .adding: Text("Adding").foregroundStyle(.white.opacity(0.7))
        case .over(let says): Text(says).fontWeight(.semibold)
        case .reading, .writing: if let trouble = share.trouble { Text(trouble) }
        }
    }

    private static func color(_ hex: String) -> Color {
        let v = UInt32(hex.dropFirst(), radix: 16) ?? 0xffffff
        return Color(red: Double((v >> 16) & 0xff) / 255, green: Double((v >> 8) & 0xff) / 255, blue: Double(v & 0xff) / 255)
    }
}
