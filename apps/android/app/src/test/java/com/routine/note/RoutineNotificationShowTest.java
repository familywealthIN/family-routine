package com.routine.note;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.os.Build;
import androidx.test.core.app.ApplicationProvider;
import java.util.HashMap;
import java.util.Map;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;
import org.robolectric.shadows.ShadowNotificationManager;
import org.robolectric.shadows.ShadowPendingIntent;

/**
 * The cue the Android app draws itself, as the user sees it.
 *
 * This is the whole point of RoutineNotification: a routine cue arriving on
 * Android as a data-only message, turned into a notification that carries the
 * planned buttons. Every assertion here is something a user would notice —
 * the buttons, which channel it rings on, and whether a tap opens the right
 * routine.
 */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34)
public class RoutineNotificationShowTest {

    private Context context;
    private NotificationManager notifications;
    private ShadowNotificationManager manager;

    @Before
    public void setUp() {
        context = ApplicationProvider.getApplicationContext();
        notifications = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        manager = shadowOf(notifications);
    }

    private static Map<String, String> cue(String... pairs) {
        Map<String, String> data = new HashMap<>();
        data.put("title", "Yoga: fresh start");
        data.put("body", "Roll the mat out.");
        data.put("category", "ROUTINE_ACTIONS");
        data.put("display", "app");
        data.put("routineId", "r-yoga");
        data.put("route", "/home/r-yoga/focus?src=push");
        for (int i = 0; i < pairs.length; i += 2) {
            data.put(pairs[i], pairs[i + 1]);
        }
        return data;
    }

    private Notification showOne(Map<String, String> data) {
        RoutineNotification.show(context, "msg-1", data);
        assertEquals(1, manager.size());
        return manager.getAllNotifications().get(0);
    }

    @Test
    public void showsTheCueWithItsPlannedButtons() {
        Notification notification = showOne(cue());

        assertEquals("Yoga: fresh start", notification.extras.getString(Notification.EXTRA_TITLE));
        assertEquals("Roll the mat out.", notification.extras.getString(Notification.EXTRA_TEXT));
        // The whole reason the app draws this itself: Firebase would show it
        // with no buttons at all.
        assertEquals(2, notification.actions.length);
        assertEquals("Do now", notification.actions[0].title.toString());
        assertEquals("Complete", notification.actions[1].title.toString());
    }

    @Test
    public void showsOnlyTheButtonTheAgentCueAsksFor() {
        Notification notification = showOne(cue("category", "AGENT_START_ACTIONS"));
        assertEquals(1, notification.actions.length);
        assertEquals("Start agent", notification.actions[0].title.toString());
    }

    @Test
    public void stillShowsACueWhoseCategoryThisBuildDoesNotKnow() {
        // A newer server naming a set this build has never heard of must not
        // cost the user the cue itself.
        Notification notification = showOne(cue("category", "SOMETHING_NEW"));
        assertNull(notification.actions);
        assertEquals("Yoga: fresh start", notification.extras.getString(Notification.EXTRA_TITLE));
    }

    @Test
    public void fallsBackToATitleRatherThanShowingABlankCue() {
        Map<String, String> data = cue();
        data.remove("title");
        data.put("body", "");
        Notification notification = showOne(data);
        assertEquals("Routine Reminder", notification.extras.getString(Notification.EXTRA_TITLE));
    }

    @Test
    public void ringsAnAlarmOnTheAlarmChannel() {
        Notification notification = showOne(cue("channel", "routine-alarms"));
        assertEquals("routine-alarms", notification.getChannelId());
        assertEquals(Notification.CATEGORY_ALARM, notification.category);
    }

    @Test
    public void ringsEverythingElseOnTheRoutineChannel() {
        Notification notification = showOne(cue());
        assertEquals("routine-notifications", notification.getChannelId());
        assertEquals(Notification.CATEGORY_REMINDER, notification.category);
    }

    @Test
    public void createsTheChannelForACueArrivingBeforeTheAppWasEverOpened() {
        // The web app creates both channels at start; a push can beat it.
        assertNull(notifications.getNotificationChannel("routine-alarms"));
        showOne(cue("channel", "routine-alarms"));

        NotificationChannel channel = notifications.getNotificationChannel("routine-alarms");
        assertNotNull(channel);
        assertEquals(NotificationManager.IMPORTANCE_MAX, channel.getImportance());
        assertEquals(Notification.VISIBILITY_PUBLIC, channel.getLockscreenVisibility());
    }

    @Test
    @Config(sdk = Build.VERSION_CODES.N)
    public void showsTheCueOnAndroidOlderThanChannels() {
        // minSdk is 24: there are no channels to create, and asking for one
        // would throw.
        Notification notification = showOne(cue());
        assertEquals(2, notification.actions.length);
    }

    @Test
    public void handsTheWebAppTheMessageDataOnABodyTap() {
        Notification notification = showOne(cue());
        ShadowPendingIntent intent = shadowOf(notification.contentIntent);

        assertEquals(MainActivity.class.getName(), intent.getSavedIntent().getComponent().getClassName());
        // The push plugin only reports an intent carrying a message id, and
        // the web app routes on routineId.
        assertEquals("msg-1", intent.getSavedIntent().getStringExtra("google.message_id"));
        assertEquals("r-yoga", intent.getSavedIntent().getStringExtra("routineId"));
        assertEquals("/home/r-yoga/focus?src=push", intent.getSavedIntent().getStringExtra("route"));
        // A body tap is not a button: the web app opens the routine without
        // ticking or starting anything.
        assertNull(intent.getSavedIntent().getStringExtra(RoutineNotification.EXTRA_BUTTON));
    }

    @Test
    public void namesTheButtonSoTheWebAppRoutesItLikeTheiOSOne() {
        Notification notification = showOne(cue());
        assertEquals("DO_NOW", shadowOf(notification.actions[0].actionIntent)
            .getSavedIntent().getStringExtra(RoutineNotification.EXTRA_BUTTON));
        assertEquals("COMPLETE", shadowOf(notification.actions[1].actionIntent)
            .getSavedIntent().getStringExtra(RoutineNotification.EXTRA_BUTTON));
    }

    @Test
    public void givesEveryButtonItsOwnPendingIntent() {
        // Android hands back the same PendingIntent — and its extras — for the
        // same request code, so sharing one would make both buttons Do now.
        Notification notification = showOne(cue());
        PendingIntent body = notification.contentIntent;
        PendingIntent doNow = notification.actions[0].actionIntent;
        PendingIntent complete = notification.actions[1].actionIntent;

        int bodyCode = shadowOf(body).getRequestCode();
        int doNowCode = shadowOf(doNow).getRequestCode();
        int completeCode = shadowOf(complete).getRequestCode();
        assertTrue(bodyCode != doNowCode && doNowCode != completeCode && bodyCode != completeCode);
        assertTrue(shadowOf(doNow).isActivity());
    }

    @Test
    public void keepsTwoRoutinesApartSoOneDoesNotReplaceTheOther() {
        RoutineNotification.show(context, "msg-1", cue());
        RoutineNotification.show(context, "msg-2", cue("routineId", "r-run", "title", "Run"));
        assertEquals(2, manager.size());
    }

    @Test
    public void replacesTheSameCueRatherThanStackingIt() {
        // FCM retries deliver the same message id; a second copy on the lock
        // screen reads as two routines due.
        RoutineNotification.show(context, "msg-1", cue());
        RoutineNotification.show(context, "msg-1", cue());
        assertEquals(1, manager.size());
    }
}
