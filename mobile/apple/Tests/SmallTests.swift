import Foundation
import Testing
@testable import MayorlySmall

private let json = ##"{"made":1000,"zone":"America/New_York","desk":{"state":"running","kind":"focus","title":"Ferns","ledger":null,"color":"#ffbb55","start":0,"end":60000,"left":59000,"next":"Rest","of":"ferns","device":"Mac"},"blocks":[{"title":"Rest","kind":"Rest","start":60000,"end":90000,"color":"#aaaaaa","rest":true},{"title":"Ferns","kind":"Focus","start":90000,"color":"#ffbb55","left":60000,"done":"ferns"}],"tasks":[],"chore":null,"coins":3,"ledgers":[],"future":{"ignored":true}}"##
private func sample() throws -> SmallSnapshot { try JSONDecoder().decode(SmallSnapshot.self, from: Data(json.utf8)) }

@Test func unknownFieldsAndEpochMilliseconds() throws {
    let s = try sample()
    #expect(s.made == 1000)
    #expect(s.desk.interval?.upperBound == Date(timeIntervalSince1970: 60))
    #expect(s.shown(at: 59999)?.title == "Ferns")
    #expect(s.shown(at: 60000)?.kind == "rest")
    #expect(s.shown(at: 90000)?.state == "waiting")
    #expect(s.shown(at: 999999)?.left == 60000)
    #expect(s.turns == [60000, 90000])
}
@Test func exhaustedCourseAndNoEnd() throws {
    var s = try sample()
    s.blocks = []
    #expect(s.shown(at: 60000) == nil)
    s.desk.end = nil
    #expect(s.shown(at: 999999)?.state == "running")
    #expect(s.desk.remaining(at: 70000) == 70000)
    #expect(s.turns.isEmpty)
}
@Test func previewStopsAndResumesWithoutInventingCourse() throws {
    let s = try sample()
    let paused = s.preview(SmallPress(.pause, id: "pause"), at: 10000)
    #expect(paused.desk.left == 50000)
    #expect(paused.shown(at: 999999)?.state == "paused")
    #expect(paused.blocks.isEmpty)
    let resumed = paused.preview(SmallPress(.resume, id: "resume"), at: 30000)
    #expect(resumed.desk.end == 80000)
    #expect(resumed.desk.start == 20000)
    #expect(s.desk.state == "running")
    #expect(s.preview(SmallPress(.done, of: "ferns", id: "done"), at: 5000) == s)
}
@Test func pressCarriesIdentityAndGuard() throws {
    let p = SmallPress(.done, of: "ferns", id: "one-press")
    let body = try #require(JSONSerialization.jsonObject(with: JSONEncoder().encode(p)) as? [String: String])
    #expect(body == ["id": "one-press", "do": "done", "of": "ferns"])
}
