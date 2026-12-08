package com.miguel.loveletter;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;

import androidx.core.app.NotificationCompat;

import java.util.Calendar;

public class LoveCapsuleService {

    private static final String CHANNEL_ID_SPECIAL = "love_special_day_channel";
    private static final String CHANNEL_ID_POPOUT = "love_memory_popout_channel";
    private static final int SPECIAL_DAY_ID = 1003;
    private static final int MEMORY_POPOUT_ID = 1004;

    /**
     * Shows a persistent notch status bar capsule ONLY if today is October 3rd or a custom special date.
     * On regular days, clears the status bar so it remains 100% clean and non-invasive.
     */
    public static void checkAndShowSpecialDayCapsule(Context context, String customEventTitle) {
        try {
            NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager == null) return;

            createNotificationChannels(context, manager);

            Calendar now = Calendar.getInstance();
            int month = now.get(Calendar.MONTH); // October = Calendar.OCTOBER (9)
            int day = now.get(Calendar.DAY_OF_MONTH);

            boolean isAnniversary = (month == Calendar.OCTOBER && day == 3);
            boolean hasSpecialEvent = (customEventTitle != null && !customEventTitle.trim().isEmpty());

            if (!isAnniversary && !hasSpecialEvent) {
                // Regular day: remove status bar capsule to keep phone UI clean
                manager.cancel(SPECIAL_DAY_ID);
                return;
            }

            String title = isAnniversary ? "❤️ ¡Feliz Aniversario!" : "❤️ ¡Hoy es un día especial!";
            String body = hasSpecialEvent ? customEventTitle : "3 de Octubre — Celebrando nuestro día juntos ♡";

            Intent openAppIntent = new Intent(context, MainActivity.class);
            PendingIntent pendingIntent = PendingIntent.getActivity(
                    context,
                    0,
                    openAppIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );

            NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID_SPECIAL)
                    .setSmallIcon(R.drawable.ic_heart_notch)
                    .setContentTitle(title)
                    .setContentText(body)
                    .setOngoing(true)
                    .setPriority(NotificationCompat.PRIORITY_LOW)
                    .setContentIntent(pendingIntent)
                    .setVisibility(NotificationCompat.VISIBILITY_PUBLIC);

            manager.notify(SPECIAL_DAY_ID, builder.build());
        } catch (Exception e) {
            e.printStackTrace();
        }
    }

    /**
     * Triggers a temporary pop-out alert from the camera notch when a new memory is uploaded.
     * Auto-dismisses after 10 seconds.
     */
    public static void showNewMemoryPopOut(Context context, String title, String description) {
        try {
            NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager == null) return;

            createNotificationChannels(context, manager);

            Intent openAppIntent = new Intent(context, MainActivity.class);
            PendingIntent pendingIntent = PendingIntent.getActivity(
                    context,
                    0,
                    openAppIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );

            String body = (description != null && !description.trim().isEmpty())
                    ? "“" + description + "”"
                    : "Toca para ver la foto en tu historia ♡";

            NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID_POPOUT)
                    .setSmallIcon(R.drawable.ic_heart_notch)
                    .setContentTitle("❤️ ¡Nuevo recuerdo: " + title + "!")
                    .setContentText(body)
                    .setPriority(NotificationCompat.PRIORITY_HIGH)
                    .setDefaults(NotificationCompat.DEFAULT_ALL)
                    .setAutoCancel(true)
                    .setContentIntent(pendingIntent)
                    .setVisibility(NotificationCompat.VISIBILITY_PUBLIC);

            manager.notify(MEMORY_POPOUT_ID, builder.build());

            // Auto-cancel popout after 10 seconds
            new Handler(Looper.getMainLooper()).postDelayed(() -> {
                try {
                    manager.cancel(MEMORY_POPOUT_ID);
                } catch (Exception ignored) {}
            }, 10000);

        } catch (Exception e) {
            e.printStackTrace();
        }
    }

    private static void createNotificationChannels(Context context, NotificationManager manager) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channelSpecial = new NotificationChannel(
                    CHANNEL_ID_SPECIAL,
                    "Fechas Especiales (Notch)",
                    NotificationManager.IMPORTANCE_LOW
            );
            channelSpecial.setDescription("Muestra la cápsula del notch únicamente en días especiales y aniversarios");
            channelSpecial.setShowBadge(true);

            NotificationChannel channelPopout = new NotificationChannel(
                    CHANNEL_ID_POPOUT,
                    "Nuevos Recuerdos (Pop-Out)",
                    NotificationManager.IMPORTANCE_HIGH
            );
            channelPopout.setDescription("Alertas pop-out del notch al recibir nuevos recuerdos");
            channelPopout.setShowBadge(true);

            manager.createNotificationChannel(channelSpecial);
            manager.createNotificationChannel(channelPopout);
        }
    }

    public static void startService(Context context) {
        checkAndShowSpecialDayCapsule(context, null);
    }

    public static void stopService(Context context) {
        try {
            NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager != null) {
                manager.cancel(SPECIAL_DAY_ID);
                manager.cancel(MEMORY_POPOUT_ID);
            }
        } catch (Exception e) {
            e.printStackTrace();
        }
    }
}
