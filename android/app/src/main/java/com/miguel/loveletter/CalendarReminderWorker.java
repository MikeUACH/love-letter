package com.miguel.loveletter;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.util.Log;

import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.work.Constraints;
import androidx.work.Data;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.ExistingWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.ParseException;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.TimeUnit;

public final class CalendarReminderWorker extends Worker {
    private static final String TAG = "CalendarReminder";
    private static final String CHANNEL_ID = "calendar_reminders";
    private static final String POLL_WORK_NAME = "calendar-reminder-poll";
    private static final String INITIAL_WORK_NAME = "calendar-reminder-initial-sync";
    private static final String REQUESTED_SYNC_WORK_NAME = "calendar-reminder-requested-sync";
    private static final String REMINDER_WORK_PREFIX = "calendar-reminder-";
    private static final String PREFERENCES_NAME = "calendar_reminder_sync";
    private static final String SCHEDULED_IDS_KEY = "scheduled_date_ids";
    private static final String MODE_KEY = "mode";
    private static final String REMINDER_MODE = "deliver";

    public CalendarReminderWorker(@NonNull Context context, @NonNull WorkerParameters parameters) {
        super(context, parameters);
    }

    public static void schedule(Context context) {
        WorkManager workManager = WorkManager.getInstance(context);
        Constraints networkRequired = new Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build();

        PeriodicWorkRequest pollRequest = new PeriodicWorkRequest.Builder(
                CalendarReminderWorker.class,
                15,
                TimeUnit.MINUTES
        ).setConstraints(networkRequired).build();
        workManager.enqueueUniquePeriodicWork(
                POLL_WORK_NAME,
                ExistingPeriodicWorkPolicy.KEEP,
                pollRequest
        );

        OneTimeWorkRequest initialSync = new OneTimeWorkRequest.Builder(CalendarReminderWorker.class)
                .setConstraints(networkRequired)
                .build();
        workManager.enqueueUniqueWork(
                INITIAL_WORK_NAME,
                ExistingWorkPolicy.KEEP,
                initialSync
        );
    }

    public static void requestSync(Context context) {
        Constraints networkRequired = new Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build();
        OneTimeWorkRequest syncRequest = new OneTimeWorkRequest.Builder(CalendarReminderWorker.class)
                .setConstraints(networkRequired)
                .build();
        WorkManager.getInstance(context).enqueueUniqueWork(
                REQUESTED_SYNC_WORK_NAME,
                ExistingWorkPolicy.APPEND_OR_REPLACE,
                syncRequest
        );
    }

    @NonNull
    @Override
    public Result doWork() {
        if (REMINDER_MODE.equals(getInputData().getString(MODE_KEY))) {
            showReminder();
            return Result.success();
        }
        return syncSharedDates();
    }

    private Result syncSharedDates() {
        HttpURLConnection connection = null;
        try {
            JSONObject syncConfig = readSyncConfig();
            String supabaseUrl = syncConfig.optString("supabaseUrl", "").replaceAll("/+$", "");
            String anonKey = syncConfig.optString("supabaseAnonKey", "");
            if (supabaseUrl.isEmpty() || anonKey.isEmpty()) {
                Log.e(TAG, "Supabase calendar sync config is missing.");
                return Result.failure();
            }

            String today = new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
            Uri endpoint = Uri.parse(supabaseUrl).buildUpon()
                    .appendPath("rest")
                    .appendPath("v1")
                    .appendPath("special_dates")
                    .appendQueryParameter("select", "id,date,title,time")
                    .appendQueryParameter("date", "gte." + today)
                    .build();

            connection = (HttpURLConnection) new URL(endpoint.toString()).openConnection();
            connection.setRequestMethod("GET");
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(15000);
            connection.setRequestProperty("apikey", anonKey);
            connection.setRequestProperty("Authorization", "Bearer " + anonKey);
            connection.setRequestProperty("Accept", "application/json");

            int responseCode = connection.getResponseCode();
            if (responseCode != HttpURLConnection.HTTP_OK) {
                Log.e(TAG, "Supabase calendar sync returned HTTP " + responseCode);
                return responseCode == HttpURLConnection.HTTP_UNAUTHORIZED
                        || responseCode == HttpURLConnection.HTTP_FORBIDDEN
                        ? Result.failure()
                        : Result.retry();
            }

            JSONArray rows = new JSONArray(readResponse(connection.getInputStream()));
            synchronizeReminders(rows);
            return Result.success();
        } catch (IOException | JSONException error) {
            Log.e(TAG, "Could not sync shared calendar reminders.", error);
            return Result.retry();
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private JSONObject readSyncConfig() throws IOException, JSONException {
        try (InputStream input = getApplicationContext().getAssets().open("capacitor.config.json")) {
            JSONObject config = new JSONObject(readResponse(input));
            JSONObject plugins = config.optJSONObject("plugins");
            if (plugins == null) return new JSONObject();
            JSONObject syncConfig = plugins.optJSONObject("CalendarReminderSync");
            return syncConfig == null ? new JSONObject() : syncConfig;
        }
    }

    private void synchronizeReminders(JSONArray rows) {
        Context context = getApplicationContext();
        WorkManager workManager = WorkManager.getInstance(context);
        SharedPreferences preferences = context.getSharedPreferences(PREFERENCES_NAME, Context.MODE_PRIVATE);
        Set<String> previousIds = new HashSet<>(preferences.getStringSet(SCHEDULED_IDS_KEY, new HashSet<>()));
        Set<String> currentIds = new HashSet<>();

        for (int index = 0; index < rows.length(); index++) {
            JSONObject row = rows.optJSONObject(index);
            if (row == null) continue;

            String id = row.optString("id", "");
            String date = row.optString("date", "");
            String title = row.optString("title", "");
            String time = row.optString("time", "20:00");
            if (id.isEmpty() || date.isEmpty() || title.isEmpty()) continue;
            if (time.isEmpty() || "null".equals(time)) time = "20:00";

            currentIds.add(id);
            try {
                long reminderTime = parseReminderTime(date, time);
                if (reminderTime <= System.currentTimeMillis()) continue;

                Data reminderData = new Data.Builder()
                        .putString(MODE_KEY, REMINDER_MODE)
                        .putString("dateId", id)
                        .putString("title", title)
                        .putString("time", time)
                        .build();
                OneTimeWorkRequest reminder = new OneTimeWorkRequest.Builder(CalendarReminderWorker.class)
                        .setInitialDelay(reminderTime - System.currentTimeMillis(), TimeUnit.MILLISECONDS)
                        .setInputData(reminderData)
                        .build();
                workManager.enqueueUniqueWork(
                        REMINDER_WORK_PREFIX + id,
                        ExistingWorkPolicy.KEEP,
                        reminder
                );
            } catch (ParseException error) {
                Log.e(TAG, "Skipping invalid reminder date for " + id, error);
            }
        }

        previousIds.removeAll(currentIds);
        for (String removedId : previousIds) {
            workManager.cancelUniqueWork(REMINDER_WORK_PREFIX + removedId);
        }
        preferences.edit().putStringSet(SCHEDULED_IDS_KEY, currentIds).apply();
    }

    private long parseReminderTime(String date, String time) throws ParseException {
        String normalizedTime = time.length() >= 5 ? time.substring(0, 5) : "20:00";
        SimpleDateFormat format = new SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.US);
        format.setLenient(false);
        Date reminder = format.parse(date + " " + normalizedTime);
        if (reminder == null) throw new ParseException("Invalid appointment time", 0);
        return reminder.getTime();
    }

    private void showReminder() {
        Context context = getApplicationContext();
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) {
            Log.w(TAG, "Calendar reminder notification permission is disabled.");
            return;
        }

        String dateId = getInputData().getString("dateId");
        String title = getInputData().getString("title");
        String time = getInputData().getString("time");
        if (dateId == null || title == null) return;

        NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "Recordatorios del calendario",
                    NotificationManager.IMPORTANCE_HIGH
            );
            channel.setDescription("Avisos de las citas y planes guardados en el calendario compartido");
            manager.createNotificationChannel(channel);
        }

        Intent launchIntent = new Intent(context, MainActivity.class);
        PendingIntent pendingIntent = PendingIntent.getActivity(
                context,
                notificationIdForDate(dateId),
                launchIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        NotificationCompat.Builder notification = new NotificationCompat.Builder(context, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_heart_notch)
                .setContentTitle("❤️ ¡Hoy tienen una cita / plan especial!")
                .setContentText("\"" + title + "\" a las " + (time == null ? "20:00" : time))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setAutoCancel(true)
                .setContentIntent(pendingIntent);
        manager.notify(notificationIdForDate(dateId), notification.build());
    }

    private int notificationIdForDate(String id) {
        int hash = 0x811c9dc5;
        for (int index = 0; index < id.length(); index++) {
            hash = (hash ^ id.charAt(index)) * 0x01000193;
        }
        long unsignedHash = Integer.toUnsignedLong(hash);
        return (int) (unsignedHash % 2147483646L) + 1;
    }

    private String readResponse(InputStream input) throws IOException {
        try (InputStream stream = input; ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[4096];
            int count;
            while ((count = stream.read(buffer)) != -1) {
                output.write(buffer, 0, count);
            }
            return output.toString(StandardCharsets.UTF_8.name());
        }
    }
}
