package com.daejangnim.office

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED) return
        val prefs = context.getSharedPreferences("office_prefs", Context.MODE_PRIVATE)
        if (!prefs.getString("refresh_token", "").isNullOrBlank()) {
            OfficeNotifyService.start(context)
        }
    }
}
