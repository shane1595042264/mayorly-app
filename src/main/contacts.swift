// Mayorly's reader of a Mac's Contacts, for the calendar's birthdays (MAYOR-58): the name on each card
// and its birthday, nothing else on it, and never the year of birth. It asks macOS for Contacts only
// when told to (`ask`, which Mayorly runs at a moment it chose); `status` and `read` never ask, and
// `read` reads only once Mayorly may. macOS asks in Mayorly's name and with its words (Mayorly.app's
// NSContactsUsageDescription), since Mayorly runs this program. One line of JSON, then it quits;
// Mayorly decides what to keep (src/main/birthdays.ts).
//
//   contacts status            {"status":"notDetermined"}
//   contacts read              {"status":"authorized","people":[{"name":"Ann Lee","month":3,"day":14},...]}
//   contacts ask <parent pid>  asks macOS if it never asked, then the same as read; quits if Mayorly does
//
// status is notDetermined, restricted, denied, authorized, limited or unknown; people come only with
// authorized or limited. A birthday kept in another calendar (a lunar one) comes as the days it falls
// on from last year to the year after next: {"name":"...","dates":["2026-09-25",...]}. An error is
// {"status":"authorized","error":"..."}.

import Contacts
import Foundation

setvbuf(stdout, nil, _IOLBF, 0)

func say(_ obj: [String: Any]) {
  guard let data = try? JSONSerialization.data(withJSONObject: obj), let line = String(data: data, encoding: .utf8) else { return }
  print(line)
}

let args = CommandLine.arguments.dropFirst()
let mode = args.first ?? ""
let parent = args.dropFirst().first.flatMap { Int32($0) } ?? 0

func parentGone() -> Bool {
  if getppid() == 1 { return true }
  return parent > 0 && kill(parent, 0) != 0 && errno == ESRCH
}

func statusName(_ s: CNAuthorizationStatus) -> String {
  switch s.rawValue {
  case 0: return "notDetermined"
  case 1: return "restricted"
  case 2: return "denied"
  case 3: return "authorized"
  // Limited (some contacts only) is iOS's; named here should a Mac ever have it.
  case 4: return "limited"
  default: return "unknown"
  }
}

func readable(_ s: CNAuthorizationStatus) -> Bool { s.rawValue == 3 || s.rawValue == 4 }

let utc = TimeZone(identifier: "UTC")!

/// The days a birthday kept in another calendar falls on between two days: a 30th in a year whose
/// month has 29 days falls on the 29th, and a leap month's birthday on its ordinary month.
func otherDays(_ b: DateComponents, from: Date, to: Date) -> [Date] {
  guard var cal = b.calendar, let m = b.month, let d = b.day, (1...31).contains(d) else { return [] }
  cal.timeZone = utc
  var out = daysIn(cal, month: m, day: d, from: from, to: to)
  // Foundation's Hebrew calendar numbers Adar I as month 6, which only a leap year has, and never
  // marks it a leap month: in a common year a birthday in Adar I is kept in Adar, month 7.
  if cal.identifier == .hebrew && m == 6 {
    let common = { (y: Int) -> Bool in
      guard let first = cal.date(from: DateComponents(year: y, month: 6, day: 1)) else { return false }
      return cal.component(.month, from: first) != 6
    }
    out = (out + daysIn(cal, month: 7, day: d, from: from, to: to).filter { common(cal.component(.year, from: $0)) }).sorted()
  }
  return Array(out.prefix(8))
}

/// The days of one month and day of `cal` between two days, a 30th on the 29th of a short month.
func daysIn(_ cal: Calendar, month m: Int, day d: Int, from: Date, to: Date) -> [Date] {
  var want = DateComponents(month: m, day: min(d, 29))
  want.isLeapMonth = false
  var out: [Date] = []
  var at = from.addingTimeInterval(-1)
  while out.count < 8, let next = cal.nextDate(after: at, matching: want, matchingPolicy: .strict), next <= to {
    var day = next
    var k = min(d, 29)
    while k < d, let later = cal.date(byAdding: .day, value: 1, to: day), cal.component(.month, from: later) == m,
      cal.component(.day, from: later) == k + 1, cal.dateComponents([.month], from: later).isLeapMonth != true {
      day = later
      k += 1
    }
    out.append(day)
    at = next
  }
  return out
}

/// Every card with a birthday: its name as Contacts shows it, and the day. Only names and birthdays are asked for.
func readBirthdays(_ store: CNContactStore) throws -> [[String: Any]] {
  let keys: [CNKeyDescriptor] = [
    CNContactFormatter.descriptorForRequiredKeys(for: .fullName),
    CNContactBirthdayKey as CNKeyDescriptor,
    CNContactNonGregorianBirthdayKey as CNKeyDescriptor,
  ]
  let request = CNContactFetchRequest(keysToFetch: keys)
  request.unifyResults = true
  var g = Calendar(identifier: .gregorian)
  g.timeZone = utc
  let year = g.component(.year, from: Date())
  let from = g.date(from: DateComponents(year: year - 1, month: 1, day: 1))!
  let to = g.date(from: DateComponents(year: year + 2, month: 12, day: 31))!
  let f = DateFormatter()
  f.calendar = g
  f.timeZone = utc
  f.locale = Locale(identifier: "en_US_POSIX")
  f.dateFormat = "yyyy-MM-dd"
  var out: [[String: Any]] = []
  try store.enumerateContacts(with: request) { c, stop in
    guard let name = CNContactFormatter.string(from: c, style: .fullName)?.trimmingCharacters(in: .whitespacesAndNewlines), !name.isEmpty else { return }
    // A card may keep both: each is a day the person keeps.
    if let day = c.birthday, let m = day.month, let d = day.day, day.calendar == nil || day.calendar?.identifier == .gregorian {
      out.append(["name": String(name.prefix(80)), "month": m, "day": d])
    }
    if let other = c.nonGregorianBirthday {
      let days = otherDays(other, from: from, to: to).map { f.string(from: $0) }
      if !days.isEmpty { out.append(["name": String(name.prefix(80)), "dates": days]) }
    }
    if out.count >= 5000 { stop.pointee = true }
  }
  return out
}

func readAndSay() {
  let status = CNContactStore.authorizationStatus(for: .contacts)
  guard readable(status) else {
    say(["status": statusName(status)])
    return
  }
  do {
    say(["status": statusName(status), "people": try readBirthdays(CNContactStore())])
  } catch {
    say(["status": statusName(status), "error": error.localizedDescription])
  }
}

switch mode {
case "status":
  say(["status": statusName(CNContactStore.authorizationStatus(for: .contacts))])
case "read":
  readAndSay()
case "ask":
  if CNContactStore.authorizationStatus(for: .contacts) == .notDetermined {
    let answered = DispatchSemaphore(value: 0)
    CNContactStore().requestAccess(for: .contacts) { _, _ in answered.signal() }
    // The person may take their time over macOS's question; Mayorly quitting meanwhile ends it.
    while answered.wait(timeout: .now() + 1) == .timedOut {
      if parentGone() { exit(0) }
    }
  }
  readAndSay()
default:
  FileHandle.standardError.write("usage: contacts status | read | ask <parent pid>\n".data(using: .utf8)!)
  exit(2)
}
