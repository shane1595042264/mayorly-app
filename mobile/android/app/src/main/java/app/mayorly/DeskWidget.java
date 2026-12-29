package app.mayorly;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.SystemClock;
import android.view.View;
import android.widget.RemoteViews;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

public class DeskWidget extends AppWidgetProvider {
    private static final String NEXT = "app.mayorly.NEXT";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (NEXT.equals(intent.getAction())) refresh(context);
        else super.onReceive(context, intent);
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        refresh(context);
    }

    static PendingIntent open(Context context, String address) {
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(address), context, MainActivity.class);
        return PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_IMMUTABLE);
    }

    static void refresh(Context c) {
        AppWidgetManager manager = AppWidgetManager.getInstance(c);
        int[] desks = manager.getAppWidgetIds(new ComponentName(c, DeskWidget.class));
        int[] lists = manager.getAppWidgetIds(new ComponentName(c, TodayWidget.class));
        if (desks.length + lists.length == 0) return;
        JSONObject file;
        try {
            file = new JSONObject(c.getSharedPreferences("widgets", Context.MODE_PRIVATE).getString("json", "{}"));
        } catch (JSONException e) {
            file = new JSONObject();
        }
        long now = System.currentTimeMillis();
        long next = Long.MAX_VALUE;
        if (desks.length > 0) next = desk(c, manager, desks, file.optJSONObject("desk"), now);
        if (lists.length > 0) next = Math.min(next, TodayWidget.today(c, manager, lists, file.optJSONArray("days"), now));

        // Only the next boundary needs a redraw. The launcher runs the clock between them.
        AlarmManager alarm = c.getSystemService(AlarmManager.class);
        Intent intent = new Intent(c, DeskWidget.class).setAction(NEXT);
        PendingIntent change = PendingIntent.getBroadcast(c, 0, intent, PendingIntent.FLAG_IMMUTABLE);
        if (next == Long.MAX_VALUE) alarm.cancel(change);
        else if (Build.VERSION.SDK_INT >= 31 && !alarm.canScheduleExactAlarms()) alarm.set(AlarmManager.RTC, next, change);
        else alarm.setExact(AlarmManager.RTC, next, change);
    }

    private static long desk(Context c, AppWidgetManager manager, int[] ids, JSONObject desk, long now) {
        RemoteViews view = new RemoteViews(c.getPackageName(), R.layout.desk);
        view.setOnClickPendingIntent(R.id.widget, open(c, "mayorly://desk"));
        // Launchers can reuse the previous views, including a clock that was running.
        view.setViewVisibility(R.id.clock, View.GONE);
        view.setChronometer(R.id.clock, 0, null, false);
        view.setTextViewText(R.id.title, c.getString(R.string.app_name));
        view.setTextViewText(R.id.kind, c.getString(R.string.desk));
        view.setTextColor(R.id.kind, Color.parseColor("#f0ae3c"));
        long end = Long.MAX_VALUE;
        JSONObject block = desk;
        if (desk != null && !desk.optBoolean("paused") && desk.optLong("end", end) <= now) {
            JSONArray blocks = desk.optJSONArray("blocks");
            block = null;
            for (int i = 0; blocks != null && i < blocks.length(); i++) {
                JSONObject item = blocks.optJSONObject(i);
                if (item != null && item.optLong("start") <= now && item.optLong("end", end) > now) block = item;
            }
        }
        if (block != null) {
            view.setTextViewText(R.id.title, block.optString("title"));
            view.setTextViewText(R.id.kind, block.optString("kind"));
            view.setTextColor(R.id.kind, Color.parseColor(block.optString("color", "#f0ae3c")));
            if (block == desk ? !block.optBoolean("paused") : block.has("end")) {
                end = block.optLong("end", end);
                boolean down = block.has("end");
                long target = down ? end : block.optLong("start", now);
                view.setViewVisibility(R.id.clock, View.VISIBLE);
                view.setChronometerCountDown(R.id.clock, down);
                view.setChronometer(R.id.clock, BlockClock.base(target, now, SystemClock.elapsedRealtime()), null, true);
            }
        }
        manager.updateAppWidget(ids, view);
        return end;
    }
}
