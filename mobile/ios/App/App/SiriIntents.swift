import AppIntents
import Foundation

// What Siri, the Shortcuts app and the Action button can ask of Mayorly (MAYOR-83): "Hey Siri, switch to the dishes in
// Mayorly." Each is a line for the one command layer (SiriDesk.swift), and answers in words. They run without opening
// Mayorly, on a locked phone too. LiveActivityIntent is what lets one put the desk on the lock screen from there.
//
// Apple wants the app's name in every phrase a person has not named a shortcut for. The other names it may go by are in
// Info.plist (INAlternativeAppNames). Ask Mayorly in a shortcut of your own needs none.

@available(iOS 17.0, *)
protocol MayorlyIntent: LiveActivityIntent {}

@available(iOS 17.0, *)
extension MayorlyIntent {
    /// Carried out, and what Siri says.
    func ask(_ command: SiriCommand) async -> SiriAnswer {
        await SiriDesk.shared.carry(command, open: comeToFront)
    }

    func say(_ words: String) async -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
        said(await ask(SiriCommand(kind: .say, text: words)))
    }

    /// Said, and handed on to whatever follows in a shortcut.
    func said(_ a: SiriAnswer) -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
        .result(value: a.says, dialog: IntentDialog(stringLiteral: a.says))
    }

    /// Mayorly in front, where it can come there: never for a HomePod across the room.
    private func comeToFront() async -> Bool {
        do {
            if #available(iOS 26.0, *) {
                guard systemContext.currentMode.canContinueInForeground else { return false }
                try await continueInForeground("Mayorly has to open for that", alwaysConfirm: false)
            } else if let older = self as? any OpensMayorly {
                try await older.openMayorly()
            } else {
                return false
            }
            return true
        } catch {
            return false
        }
    }
}

// MARK: The tasks

@available(iOS 17.0, *)
struct TaskEntity: AppEntity {
    static let typeDisplayRepresentation = TypeDisplayRepresentation(name: "Task")
    static let defaultQuery = TaskQuery()
    /// Words that name no task here are kept as they were said: the command layer knows more ways to find one.
    static let words = "say:"

    let id: String
    let title: String
    let place: String
    var also: [String] = []

    var displayRepresentation: DisplayRepresentation {
        DisplayRepresentation(title: "\(title)", subtitle: place.isEmpty ? nil : "\(place)", synonyms: also.map { "\($0)" })
    }

    init(_ t: SiriTask) {
        (id, title, place, also) = (t.id, t.title, t.place, t.also ?? [])
    }

    init(said words: String) {
        (id, title, place) = (Self.words + words, words, "")
    }

    /// Going to it.
    var command: SiriCommand {
        id.hasPrefix(Self.words) ? SiriCommand(kind: .say, text: "switch to \(title)") : SiriCommand(kind: .pick, taskId: id, text: title)
    }

    /// The answer to "Which one?", for whatever she asked it.
    var answer: SiriCommand { SiriCommand(kind: .pick, taskId: id, text: title, picked: true) }
}

@available(iOS 17.0, *)
struct TaskQuery: EntityStringQuery {
    func entities(for identifiers: [String]) async throws -> [TaskEntity] {
        let known = await SiriDesk.shared.known()
        return identifiers.compactMap { id in
            if let t = known.first(where: { $0.id == id }) { return TaskEntity(t) }
            return id.hasPrefix(TaskEntity.words) ? TaskEntity(said: String(id.dropFirst(TaskEntity.words.count))) : nil
        }
    }

    /// Every word, whole: "tea" is not the steak. Anything looser is for the command layer.
    func entities(matching string: String) async throws -> [TaskEntity] {
        let words = Self.fold(string).split(separator: " ")
        guard !words.isEmpty else { return [] }
        let found = SiriDesk.tasks().filter { t in
            ([t.title] + (t.also ?? [])).contains { Set(Self.fold($0).split(separator: " ")).isSuperset(of: words) }
        }
        return found.isEmpty ? [TaskEntity(said: string)] : found.map(TaskEntity.init)
    }

    func suggestedEntities() async throws -> [TaskEntity] { SiriDesk.tasks().map(TaskEntity.init) }

    /// As the search does (`foldSearch` in src/core/selectors.ts): no case, accents, hyphens or apostrophes.
    static func fold(_ s: String) -> String {
        s.folding(options: [.caseInsensitive, .diacriticInsensitive, .widthInsensitive], locale: nil)
            .replacingOccurrences(of: "[\u{2018}\u{2019}'-]", with: "", options: .regularExpression)
            .replacingOccurrences(of: "[^\\p{L}\\p{N}]+", with: " ", options: .regularExpression)
            .trimmingCharacters(in: .whitespaces)
    }
}

@available(iOS 17.0, *)
extension IntentParameter where Value.ValueType == TaskEntity {
    /// Siri asks which of the tasks that fit was meant, or, of one that fits only in part, whether it was. Nil: it was not.
    func which(_ a: SiriAnswer) async throws -> TaskEntity? {
        let fit = (a.options ?? []).map { TaskEntity(SiriTask(id: $0.id, title: $0.title, place: $0.place)) }
        let words = IntentDialog(stringLiteral: a.says)
        if fit.count > 1 { return try await requestDisambiguation(among: fit, dialog: words) }
        return try await requestConfirmation(for: fit[0], dialog: words) ? fit[0] : nil
    }
}

// MARK: The intents

@available(iOS 17.0, *)
struct SwitchTaskIntent: MayorlyIntent {
    static let title: LocalizedStringResource = "Switch Task"
    static let description = IntentDescription("Puts a task on the desk and starts its timer.")
    @available(iOS 26.0, *) static var supportedModes: IntentModes { [.background, .foreground(.dynamic)] }
    static var parameterSummary: some ParameterSummary { Summary("Switch to \(\.$task)") }

    @Parameter(title: "Task", requestValueDialog: "Which task?") var task: TaskEntity

    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
        let a = await ask(task.command)
        guard a.options?.isEmpty == false else { return said(a) }
        guard let one = try await $task.which(a) else { return said(.nothing) }
        return said(await ask(one.answer))
    }
}

@available(iOS 17.0, *)
struct AskIntent: MayorlyIntent {
    static let title: LocalizedStringResource = "Ask Mayorly"
    static let description = IntentDescription("Say what to do in your own words: switch to the dishes, pause, done, what's on, add buy milk, move lunch to one, make my blocks 45 minutes, undo. In a shortcut of your own, Siri runs it by the name you give it.")
    @available(iOS 26.0, *) static var supportedModes: IntentModes { [.background, .foreground(.dynamic)] }
    static var parameterSummary: some ParameterSummary { Summary("Ask Mayorly to \(\.$words)") }

    @Parameter(title: "What to do", requestValueDialog: "What should it do?") var words: String
    /// Which one, when several tasks fit.
    @Parameter(title: "Task") var one: TaskEntity?
    /// Nobody is asked for ever.
    private static let rounds = 4

    /// What she still has to know is asked for at once: which task, a time, a yes. Left without an answer, the question
    /// waits two minutes for the next "Ask Mayorly".
    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
        var a = await ask(SiriCommand(kind: .say, text: words))
        for _ in 0..<Self.rounds {
            if a.options?.isEmpty == false {
                guard let picked = try await $one.which(a) else { return said(.nothing) }
                a = await ask(picked.answer)
            } else if a.asks == true {
                a = await ask(SiriCommand(kind: .say, text: try await $words.requestValue(IntentDialog(stringLiteral: a.says))))
            } else {
                break
            }
        }
        return said(a)
    }
}

@available(iOS 17.0, *)
struct AddTaskIntent: MayorlyIntent {
    static let title: LocalizedStringResource = "Add Task"
    static let description = IntentDescription("Adds a line to Mayorly, filed as one typed in Capture.")
    @available(iOS 26.0, *) static var supportedModes: IntentModes { [.background, .foreground(.dynamic)] }
    static var parameterSummary: some ParameterSummary { Summary("Add \(\.$line)") }

    @Parameter(title: "Line", requestValueDialog: "What should I add?") var line: String

    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
        said(await ask(SiriCommand(kind: .add, text: line)))
    }
}

@available(iOS 17.0, *)
struct SwitchBackIntent: MayorlyIntent {
    static let title: LocalizedStringResource = "Switch Back"
    static let description = IntentDescription("Goes back to the task before this one.")
    @available(iOS 26.0, *) static var supportedModes: IntentModes { [.background, .foreground(.dynamic)] }
    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog { await say("switch") }
}

@available(iOS 17.0, *)
struct PauseIntent: MayorlyIntent {
    static let title: LocalizedStringResource = "Pause"
    static let description = IntentDescription("Pauses the desk timer.")
    @available(iOS 26.0, *) static var supportedModes: IntentModes { [.background, .foreground(.dynamic)] }
    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog { await say("pause") }
}

@available(iOS 17.0, *)
struct ResumeIntent: MayorlyIntent {
    static let title: LocalizedStringResource = "Resume"
    static let description = IntentDescription("Starts the desk timer again where it stopped.")
    @available(iOS 26.0, *) static var supportedModes: IntentModes { [.background, .foreground(.dynamic)] }
    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog { await say("resume") }
}

@available(iOS 17.0, *)
struct SkipRestIntent: MayorlyIntent {
    static let title: LocalizedStringResource = "Skip Rest"
    static let description = IntentDescription("Ends the rest and goes back to the task.")
    @available(iOS 26.0, *) static var supportedModes: IntentModes { [.background, .foreground(.dynamic)] }
    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog { await say("skip the rest") }
}

@available(iOS 17.0, *)
struct DoneIntent: MayorlyIntent {
    static let title: LocalizedStringResource = "Done"
    static let description = IntentDescription("Clears the task on the desk, or the chore a rest asks for.")
    @available(iOS 26.0, *) static var supportedModes: IntentModes { [.background, .foreground(.dynamic)] }
    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog { await say("done") }
}

@available(iOS 17.0, *)
struct WhatsOnIntent: MayorlyIntent {
    static let title: LocalizedStringResource = "What's On"
    static let description = IntentDescription("Says what is on the desk and how long is left.")
    @available(iOS 26.0, *) static var supportedModes: IntentModes { [.background, .foreground(.dynamic)] }
    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog { await say("what's on") }
}

@available(iOS 17.0, *)
struct UndoIntent: MayorlyIntent {
    static let title: LocalizedStringResource = "Undo"
    static let description = IntentDescription("Takes back the last thing you told Mayorly.")
    @available(iOS 26.0, *) static var supportedModes: IntentModes { [.background, .foreground(.dynamic)] }
    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog { await say("undo") }
}

// MARK: Before iOS 26

/// There an intent says by a protocol that it may open its app halfway, and asks for that in another way.
@available(iOS 17.0, *)
protocol OpensMayorly {
    func openMayorly() async throws
}

@available(iOS, introduced: 17.0, deprecated: 26.0)
extension ForegroundContinuableIntent {
    func openMayorly() async throws { try await requestToContinueInForeground("Mayorly has to open for that") }
}

@available(iOS, introduced: 17.0, deprecated: 26.0)
extension SwitchTaskIntent: ForegroundContinuableIntent, OpensMayorly {}
@available(iOS, introduced: 17.0, deprecated: 26.0)
extension AskIntent: ForegroundContinuableIntent, OpensMayorly {}
@available(iOS, introduced: 17.0, deprecated: 26.0)
extension AddTaskIntent: ForegroundContinuableIntent, OpensMayorly {}
@available(iOS, introduced: 17.0, deprecated: 26.0)
extension SwitchBackIntent: ForegroundContinuableIntent, OpensMayorly {}
@available(iOS, introduced: 17.0, deprecated: 26.0)
extension PauseIntent: ForegroundContinuableIntent, OpensMayorly {}
@available(iOS, introduced: 17.0, deprecated: 26.0)
extension ResumeIntent: ForegroundContinuableIntent, OpensMayorly {}
@available(iOS, introduced: 17.0, deprecated: 26.0)
extension SkipRestIntent: ForegroundContinuableIntent, OpensMayorly {}
@available(iOS, introduced: 17.0, deprecated: 26.0)
extension DoneIntent: ForegroundContinuableIntent, OpensMayorly {}
@available(iOS, introduced: 17.0, deprecated: 26.0)
extension WhatsOnIntent: ForegroundContinuableIntent, OpensMayorly {}
@available(iOS, introduced: 17.0, deprecated: 26.0)
extension UndoIntent: ForegroundContinuableIntent, OpensMayorly {}

// MARK: What to say

/// Ten at most, and only two phrases hold a task: iOS makes those anew for every task and every name of the app, and
/// takes 1,000 in all (SIRI_TASKS in src/shared/siri.ts; its test counts them here).
@available(iOS 17.0, *)
struct MayorlyShortcuts: AppShortcutsProvider {
    static let shortcutTileColor: ShortcutTileColor = .red
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: SwitchTaskIntent(), phrases: [
            "Switch to \(\.$task) in \(.applicationName)",
            "Start \(\.$task) in \(.applicationName)",
            "Switch task in \(.applicationName)",
            "Change task in \(.applicationName)",
        ], shortTitle: "Switch Task", systemImageName: "arrow.left.arrow.right")
        AppShortcut(intent: AskIntent(), phrases: [
            "Ask \(.applicationName)",
            "Tell \(.applicationName)",
            "Talk to \(.applicationName)",
        ], shortTitle: "Ask Mayorly", systemImageName: "mic")
        AppShortcut(intent: SwitchBackIntent(), phrases: [
            "Switch back in \(.applicationName)",
            "Switch in \(.applicationName)",
            "Go back in \(.applicationName)",
        ], shortTitle: "Switch Back", systemImageName: "arrow.uturn.left")
        AppShortcut(intent: PauseIntent(), phrases: [
            "Pause \(.applicationName)",
            "Pause the timer in \(.applicationName)",
            "Stop the timer in \(.applicationName)",
            "Pause my task in \(.applicationName)",
        ], shortTitle: "Pause", systemImageName: "pause.fill")
        AppShortcut(intent: ResumeIntent(), phrases: [
            "Resume \(.applicationName)",
            "Resume the timer in \(.applicationName)",
            "Start the timer in \(.applicationName)",
            "Resume my task in \(.applicationName)",
        ], shortTitle: "Resume", systemImageName: "play.fill")
        AppShortcut(intent: SkipRestIntent(), phrases: [
            "Skip the rest in \(.applicationName)",
            "Skip my rest in \(.applicationName)",
            "Skip the break in \(.applicationName)",
        ], shortTitle: "Skip Rest", systemImageName: "forward.fill")
        AppShortcut(intent: DoneIntent(), phrases: [
            "Done in \(.applicationName)",
            "I'm done in \(.applicationName)",
            "Clear my task in \(.applicationName)",
        ], shortTitle: "Done", systemImageName: "checkmark")
        AppShortcut(intent: WhatsOnIntent(), phrases: [
            "What's on in \(.applicationName)",
            "What am I doing in \(.applicationName)",
            "How long is left in \(.applicationName)",
        ], shortTitle: "What's On", systemImageName: "questionmark")
        AppShortcut(intent: AddTaskIntent(), phrases: [
            "Add a task to \(.applicationName)",
            "New task in \(.applicationName)",
            "Add a task in \(.applicationName)",
        ], shortTitle: "Add Task", systemImageName: "plus")
        AppShortcut(intent: UndoIntent(), phrases: [
            "Undo in \(.applicationName)",
            "Undo that in \(.applicationName)",
        ], shortTitle: "Undo", systemImageName: "arrow.counterclockwise")
    }
}
