package app.mayorly;

import android.appwidget.AppWidgetManager;
import android.content.Context;
import android.net.Uri;
import android.widget.RemoteViews;
import org.json.JSONArray;
import org.json.JSONObject;

public class TodayWidget extends DeskWidget {
    static long today(Context c, AppWidgetManager manager, int[] ids, JSONArray days, long now) {
        RemoteViews view = new RemoteViews(c.getPackageName(), R.layout.today);
        view.setOnClickPendingIntent(R.id.widget, open(c, "mayorly://desk"));
        long next = Long.MAX_VALUE;
        JSONArray tasks = null;
        for (int i = 0; days != null && i < days.length(); i++) {
            JSONObject day = days.optJSONObject(i);
            if (day == null) continue;
            if (day.optLong("from") > now) {
                next = day.optLong("from");
                break;
            }
            tasks = day.optJSONArray("tasks");
        }
        int[] rows = { R.id.first, R.id.second, R.id.third };
        for (int i = 0; i < rows.length; i++) {
            JSONObject task = tasks == null ? null : tasks.optJSONObject(i);
            if (task == null) {
                view.setTextViewText(rows[i], i == 0 ? c.getString(R.string.empty) : "");
                view.setOnClickPendingIntent(rows[i], open(c, "mayorly://desk"));
                continue;
            }
            String time = task.optString("at", "");
            view.setTextViewText(rows[i], (time.isEmpty() ? "" : time + "  ") + task.optString("title"));
            view.setOnClickPendingIntent(rows[i], open(c, "mayorly://task/" + Uri.encode(task.optString("id"))));
        }
        manager.updateAppWidget(ids, view);
        return next;
    }
}
