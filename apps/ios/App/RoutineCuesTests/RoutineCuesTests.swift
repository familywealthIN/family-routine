import Foundation
import XCTest

/// The iPhone's side of routine cues, with no device and no Capacitor.
///
/// These are the rules the app applies between a push arriving and the web app
/// hearing about it: which buttons a card draws, which URL is a card tap,
/// how a push-to-start token is spelled for the server, which cards are ended,
/// and how a button waits for a web view that may not have loaded yet. Each
/// one is something the user feels — a missing button, a tap that opens
/// nothing, a lock screen stacked with cards.
///
/// `RoutineActivity.swift` is compiled into this target as well as the app and
/// the widget, so there is one implementation, not a copy.
final class RoutineButtonsTests: XCTestCase {

    /// The same sets the web app registers as iOS notification categories
    /// (apps/web-app/src/services/notificationRoutes.js) and the Android app
    /// draws (RoutineNotification.java). A card showing different buttons from
    /// the notification for the same routine is the bug to catch.
    func testDrawsTheButtonSetTheCueAsksFor() {
        XCTAssertEqual(RoutineButtons.of("ROUTINE_ACTIONS").map(\.id), ["DO_NOW", "COMPLETE"])
        XCTAssertEqual(RoutineButtons.of("ROUTINE_ACTIONS").map(\.title), ["Do now", "Complete"])
        XCTAssertEqual(RoutineButtons.of("AGENT_START_ACTIONS").map(\.id), ["START_AGENT"])
        XCTAssertEqual(RoutineButtons.of("AGENT_START_ACTIONS").map(\.title), ["Start agent"])
        XCTAssertEqual(RoutineButtons.of("AGENT_BUILD_ACTIONS").map(\.id), ["BUILD_AGENT"])
        XCTAssertEqual(RoutineButtons.of("AGENT_BUILD_ACTIONS").map(\.title), ["Build agent"])
    }

    func testFallsBackToTheRoutineButtonsForAnythingElse() {
        // An older build meeting a category a newer server invented still shows
        // a usable card rather than one with no buttons at all.
        XCTAssertEqual(RoutineButtons.of("SOMETHING_NEW").map(\.id), ["DO_NOW", "COMPLETE"])
        XCTAssertEqual(RoutineButtons.of("").map(\.id), ["DO_NOW", "COMPLETE"])
    }
}

final class RoutineCueLinkTests: XCTestCase {

    func testReadsTheRoutineFromACardTap() {
        XCTAssertEqual(
            RoutineCueLink.routineId(from: URL(string: "routinenotes://routine?routineId=r-yoga")!),
            "r-yoga"
        )
        // Order and extra parameters are not ours to control.
        XCTAssertEqual(
            RoutineCueLink.routineId(from: URL(string: "routinenotes://routine?src=card&routineId=r-run")!),
            "r-run"
        )
    }

    func testIgnoresEveryOtherURLTheAppIsOpenedWith() {
        // Google and Apple sign-in come back through the same delegate; so do
        // universal links. None of them is a card tap.
        let others = [
            "https://app.routine.note/home/r-yoga/focus",
            "com.googleusercontent.apps.1234://oauth?routineId=r-yoga",
            "routinenotes://routine",
            "routinenotes://routine?routineId=",
        ]
        for string in others {
            XCTAssertNil(RoutineCueLink.routineId(from: URL(string: string)!), string)
        }
    }
}

final class RoutineCueTokenTests: XCTestCase {

    /// The server stores the push-to-start token as lowercase hex and the cron
    /// sends it straight back to APNs; a different spelling registers but never
    /// starts a card.
    func testSpellsTheTokenAsLowercaseHex() {
        XCTAssertEqual(RoutineCueToken.hex(Data([0x00, 0x0f, 0xab, 0xff])), "000fabff")
        XCTAssertEqual(RoutineCueToken.hex(Data()), "")
        XCTAssertEqual(RoutineCueToken.hex(Data(repeating: 0xab, count: 32)).count, 64)
    }
}

final class RoutineCueCardsTests: XCTestCase {

    private func card(_ id: String, _ minutes: Int?) -> (id: String, staleDate: Date?) {
        let base = Date(timeIntervalSince1970: 1_766_000_000)
        return (id: id, staleDate: minutes.map { base.addingTimeInterval(TimeInterval($0 * 60)) })
    }

    func testKeepsTheNewestCardAndEndsTheRest() {
        let cards = [card("morning", 0), card("noon", 120), card("evening", 60)]
        XCTAssertEqual(RoutineCueCards.newest(cards), "noon")
        XCTAssertEqual(RoutineCueCards.stale(cards).sorted(), ["evening", "morning"])
    }

    func testEndsNothingWhenThereIsOnlyOneCard() {
        XCTAssertEqual(RoutineCueCards.stale([card("only", 0)]), [])
        XCTAssertEqual(RoutineCueCards.stale([]), [])
        XCTAssertNil(RoutineCueCards.newest([]))
    }

    func testTreatsACardWithoutAStaleDateAsTheOldest() {
        let cards = [card("unknown", nil), card("fresh", 10)]
        XCTAssertEqual(RoutineCueCards.newest(cards), "fresh")
        XCTAssertEqual(RoutineCueCards.stale(cards), ["unknown"])
    }
}

final class RoutineCueInboxTests: XCTestCase {

    override func setUp() {
        super.setUp()
        UserDefaults.standard.removeObject(forKey: RoutineCueInbox.pendingKey)
    }

    override func tearDown() {
        UserDefaults.standard.removeObject(forKey: RoutineCueInbox.pendingKey)
        super.tearDown()
    }

    /// A button runs in the app's process, which may have just been launched:
    /// the action has to survive until the web view is listening.
    func testHoldsTheButtonUntilTheWebAppTakesIt() {
        RoutineCueInbox.deliver(button: "COMPLETE", routineId: "r-yoga")
        XCTAssertEqual(RoutineCueInbox.take(), ["button": "COMPLETE", "routineId": "r-yoga"])
    }

    func testHandsTheButtonOverExactlyOnce() {
        // Delivered twice, the user's single tap would tick the routine and
        // then tick it again.
        RoutineCueInbox.deliver(button: "DO_NOW", routineId: "r-run")
        XCTAssertNotNil(RoutineCueInbox.take())
        XCTAssertNil(RoutineCueInbox.take())
    }

    func testTakesNothingWhenNoButtonWasTapped() {
        XCTAssertNil(RoutineCueInbox.take())
    }

    func testTellsAnAlreadyRunningAppStraightAway() {
        let heard = expectation(description: "the plugin hears the tap")
        let observer = NotificationCenter.default.addObserver(
            forName: RoutineCueInbox.received, object: nil, queue: nil
        ) { notification in
            XCTAssertEqual(notification.userInfo?["button"] as? String, "START_AGENT")
            XCTAssertEqual(notification.userInfo?["routineId"] as? String, "r-study")
            heard.fulfill()
        }
        defer { NotificationCenter.default.removeObserver(observer) }

        RoutineCueInbox.deliver(button: "START_AGENT", routineId: "r-study")
        wait(for: [heard], timeout: 1)
    }

    func testTheNewestTapIsTheOneTheAppActsOn() {
        RoutineCueInbox.deliver(button: "DO_NOW", routineId: "r-yoga")
        RoutineCueInbox.deliver(button: "COMPLETE", routineId: "r-run")
        XCTAssertEqual(RoutineCueInbox.take(), ["button": "COMPLETE", "routineId": "r-run"])
    }
}
