package app.mayorly;

import android.Manifest;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "LiveActivity")
public class LiveActivity extends Plugin {
    private static final int ID = 1401;
    private static final String RUNNING = "desk";

    @Override
    public void load() {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager manager = getContext().getSystemService(NotificationManager.class);
        NotificationChannel desk = new NotificationChannel(RUNNING, "Running block", NotificationManager.IMPORTANCE_LOW);
        desk.setSound(null, null);
        manager.createNotificationChannel(desk);
        manager.createNotificationChannel(new NotificationChannel("reminders", "Reminders", NotificationManager.IMPORTANCE_HIGH));
        NotificationChannel alarms = new NotificationChannel("alarms", "Alarms", NotificationManager.IMPORTANCE_HIGH);
        alarms.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM),
            new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build());
        manager.createNotificationChannel(alarms);
        chime(manager, "focus_done", "Timer");
        chime(manager, "rest_over", "Timer, rest over");
        chime(manager, "eyes_away", "Timer, eye break");
        chime(manager, "eyes_back", "Timer, eye break over");
    }

    @androidx.annotation.RequiresApi(26)
    private void chime(NotificationManager manager, String id, String name) {
        NotificationChannel channel = new NotificationChannel(id, name, NotificationManager.IMPORTANCE_HIGH);
        channel.setSound(Uri.parse("android.resource://" + getContext().getPackageName() + "/raw/" + id),
            new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_EVENT).build());
        channel.enableVibration(true);
        manager.createNotificationChannel(channel);
    }

    @PluginMethod
    public void show(PluginCall call) {
        Context context = getContext();
        long now = System.currentTimeMillis();
        long start = call.getData().optLong("start", now);
        long end = call.getData().optLong("end", 0);
        JSObject result = new JSObject();
        if (call.getBoolean("paused", false) || (end != 0 && end <= now)
                || (Build.VERSION.SDK_INT >= 33 && context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)) {
            clear();
            result.put("shown", false);
            call.resolve(result);
            return;
        }
        Intent desk = new Intent(Intent.ACTION_VIEW, Uri.parse("mayorly://desk"), context, MainActivity.class);
        PendingIntent tap = PendingIntent.getActivity(context, ID, desk, PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder n = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(context, RUNNING) : new Notification.Builder(context);
        n.setSmallIcon(R.drawable.ic_status)
            .setContentTitle(call.getString("title"))
            .setContentText(call.getString("kind"))
            .setColor(Color.parseColor(call.getString("color", "#f0ae3c")))
            .setOngoing(true).setOnlyAlertOnce(true).setContentIntent(tap)
            .setWhen(end == 0 ? start : end).setShowWhen(true)
            .setUsesChronometer(true).setChronometerCountDown(end != 0);
        if (Build.VERSION.SDK_INT >= 36) {
            Notification.ProgressStyle style = new Notification.ProgressStyle();
            if (end == 0) style.setProgressIndeterminate(true);
            else style.setProgress(BlockClock.progress(start, end, now));
            n.setStyle(style);
            // Asks for the chip in the status bar; the method for it is not in every Android 16's own library.
            n.getExtras().putBoolean("android.requestPromotedOngoing", true);
        }
        if (Build.VERSION.SDK_INT >= 26) {
            if (end != 0) n.setTimeoutAfter(end - now);
        } else {
            AlarmManager manager = context.getSystemService(AlarmManager.class);
            manager.cancel(expiry());
            if (end != 0) manager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, end, expiry());
        }
        context.getSystemService(NotificationManager.class).notify(ID, n.build());
        result.put("shown", true);
        call.resolve(result);
    }

    // Android 7 has the countdown but no notification timeout.
    private PendingIntent expiry() {
        Context c = getContext();
        return PendingIntent.getBroadcast(c, ID, new Intent(c, Expire.class), PendingIntent.FLAG_IMMUTABLE);
    }

    public static class Expire extends BroadcastReceiver {
        @Override
        public void onReceive(Context c, Intent intent) {
            c.getSystemService(NotificationManager.class).cancel(ID);
        }
    }

    private void clear() {
        getContext().getSystemService(NotificationManager.class).cancel(ID);
        if (Build.VERSION.SDK_INT < 26) getContext().getSystemService(AlarmManager.class).cancel(expiry());
    }

    @PluginMethod
    public void end(PluginCall call) {
        clear();
        call.resolve();
    }
}
