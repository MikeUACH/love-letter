package com.miguel.loveletter;

import android.util.Log;

import androidx.annotation.NonNull;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "CalendarReminderSync")
public final class CalendarReminderSyncPlugin extends Plugin {
    private static final String TAG = "CalendarReminder";

    @PluginMethod
    public void syncNow(@NonNull PluginCall call) {
        try {
            CalendarReminderWorker.requestSync(getContext());
            call.resolve();
        } catch (IllegalStateException error) {
            Log.e(TAG, "Could not enqueue an immediate calendar reminder sync.", error);
            call.reject("Could not start calendar reminder sync.", error);
        }
    }
}
