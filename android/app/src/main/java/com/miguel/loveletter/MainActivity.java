package com.miguel.loveletter;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
import com.capacitorjs.plugins.browser.BrowserPlugin;
import com.capacitorjs.plugins.localnotifications.LocalNotificationsPlugin;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(BrowserPlugin.class);
        registerPlugin(LocalNotificationsPlugin.class);
        registerPlugin(CalendarReminderSyncPlugin.class);
        super.onCreate(savedInstanceState);

        CalendarReminderWorker.schedule(this);

        try {
            LoveCapsuleService.startService(this);
        } catch (Exception e) {
            e.printStackTrace();
        }
    }
}
