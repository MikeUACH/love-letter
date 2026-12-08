package com.miguel.loveletter;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;

import java.util.Calendar;
import java.util.concurrent.TimeUnit;

public class LoveWidgetProvider extends AppWidgetProvider {

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        for (int appWidgetId : appWidgetIds) {
            updateAppWidget(context, appWidgetManager, appWidgetId);
        }
    }

    public static void updateAppWidget(Context context, AppWidgetManager appWidgetManager, int appWidgetId) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.love_widget);

        // Calculate days from anniversary 03/10/2026 (October 3, 2026)
        Calendar start = Calendar.getInstance();
        start.set(2026, Calendar.OCTOBER, 3, 0, 0, 0);

        Calendar now = Calendar.getInstance();

        long diffInMillis = now.getTimeInMillis() - start.getTimeInMillis();
        long days = TimeUnit.MILLISECONDS.toDays(diffInMillis);

        String daysText;
        if (days > 0) {
            daysText = days + " días juntos ♡";
        } else if (days == 0) {
            daysText = "¡Hoy es nuestro día! ♡";
        } else {
            daysText = "Faltan " + Math.abs(days) + " días ♡";
        }

        views.setTextViewText(R.id.widget_days, daysText);

        // PendingIntent to launch MainActivity on click
        Intent intent = new Intent(context, MainActivity.class);
        PendingIntent pendingIntent = PendingIntent.getActivity(
                context,
                0,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        views.setOnClickPendingIntent(R.id.widget_root, pendingIntent);

        appWidgetManager.updateAppWidget(appWidgetId, views);
    }
}
