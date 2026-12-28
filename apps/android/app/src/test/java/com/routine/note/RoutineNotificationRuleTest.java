package com.routine.note;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.util.Collections;
import java.util.HashMap;
import java.util.Map;
import org.junit.Test;

/**
 * The two rules the Android build applies to a push, with no Android runtime
 * in the way: which messages it draws itself, and which buttons it puts on
 * them.
 *
 * Android has no equivalent of iOS's aps.category, so a Firebase notification
 * message shown while the app is closed carries no buttons at all. The server
 * therefore sends routine cues to this build data-only and the app draws them
 * (apps/cron/src/utils/push.js buildAppDrawnMessage). Getting either rule
 * wrong is silent: the user simply sees a cue with no buttons, or two copies
 * of the same cue.
 */
public class RoutineNotificationRuleTest {

    private static Map<String, String> data(String... pairs) {
        Map<String, String> out = new HashMap<>();
        for (int i = 0; i < pairs.length; i += 2) {
            out.put(pairs[i], pairs[i + 1]);
        }
        return out;
    }

    @Test
    public void drawsADataOnlyRoutineCueItself() {
        assertTrue(RoutineNotification.shouldDrawInApp(false, data("display", "app", "category", "ROUTINE_ACTIONS")));
    }

    @Test
    public void leavesAMessageFirebaseAlreadyShowsAlone() {
        // Lifecycle notifications and older cues arrive with a notification
        // payload; drawing them again would show the user two of them.
        assertFalse(RoutineNotification.shouldDrawInApp(true, data("display", "app")));
        assertFalse(RoutineNotification.shouldDrawInApp(true, data("kind", "morning")));
    }

    @Test
    public void leavesDataWithoutTheFlagAlone() {
        assertFalse(RoutineNotification.shouldDrawInApp(false, data("category", "ROUTINE_ACTIONS")));
        assertFalse(RoutineNotification.shouldDrawInApp(false, data("display", "notification")));
        assertFalse(RoutineNotification.shouldDrawInApp(false, Collections.<String, String>emptyMap()));
        assertFalse(RoutineNotification.shouldDrawInApp(false, null));
    }

    /**
     * The same three sets the web app registers as iOS categories
     * (apps/web-app/src/services/notificationRoutes.js ACTION_TYPES) and the
     * cron asks for (apps/cron/src/cue/routineActions.js). A test on the web
     * side reads this file to check the titles still match.
     */
    @Test
    public void drawsTheButtonSetTheCueAsksFor() {
        assertArrayEquals(
            new String[][] { { "DO_NOW", "Do now" }, { "COMPLETE", "Complete" } },
            RoutineNotification.buttonsFor("ROUTINE_ACTIONS")
        );
        assertArrayEquals(
            new String[][] { { "START_AGENT", "Start agent" } },
            RoutineNotification.buttonsFor("AGENT_START_ACTIONS")
        );
        assertArrayEquals(
            new String[][] { { "BUILD_AGENT", "Build agent" } },
            RoutineNotification.buttonsFor("AGENT_BUILD_ACTIONS")
        );
    }

    @Test
    public void drawsNoButtonsForACategoryItDoesNotKnow() {
        // A lifecycle notification has no category, and an older or newer
        // server could name one this build has never heard of. Either way the
        // cue itself must still be shown, just without buttons.
        assertEquals(0, RoutineNotification.buttonsFor(null).length);
        assertEquals(0, RoutineNotification.buttonsFor("").length);
        assertEquals(0, RoutineNotification.buttonsFor("SOMETHING_NEW").length);
    }
}
