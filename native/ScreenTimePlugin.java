package com.mysubs.app;

import android.app.AppOpsManager;
import android.app.usage.UsageStats;
import android.app.usage.UsageStatsManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Process;
import android.provider.Settings;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.Map;

// 앱별 사용 시간(스크린 타임)을 읽고, 해지 화면을 여는 기능.
@CapacitorPlugin(name = "ScreenTime")
public class ScreenTimePlugin extends Plugin {

    private boolean granted() {
        try {
            AppOpsManager ops = (AppOpsManager) getContext().getSystemService(Context.APP_OPS_SERVICE);
            int mode = ops.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), getContext().getPackageName());
            return mode == AppOpsManager.MODE_ALLOWED;
        } catch (Exception e) {
            return false;
        }
    }

    @PluginMethod
    public void hasPermission(PluginCall call) {
        JSObject r = new JSObject();
        r.put("granted", granted());
        call.resolve(r);
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        try {
            Intent i = new Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS);
            i.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject("open_failed", e);
        }
    }

    @PluginMethod
    public void openUrl(PluginCall call) {
        String url = call.getString("url");
        if (url == null) { call.reject("no_url"); return; }
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            i.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject("open_failed", e);
        }
    }

    @PluginMethod
    public void getUsage(PluginCall call) {
        if (!granted()) { call.reject("no_permission"); return; }
        int days = call.getInt("days", 30);
        long end = System.currentTimeMillis();
        long start = end - days * 86400000L;
        // since(밀리초)를 주면 그 시각부터 지금까지를 센다(구독을 등록한 순간부터).
        Double since = call.getDouble("since");
        if (since != null && since > 0 && since < end) start = since.longValue();
        UsageStatsManager usm = (UsageStatsManager) getContext().getSystemService(Context.USAGE_STATS_SERVICE);
        Map<String, UsageStats> map = usm.queryAndAggregateUsageStats(start, end);
        PackageManager pm = getContext().getPackageManager();
        JSArray arr = new JSArray();
        for (Map.Entry<String, UsageStats> e : map.entrySet()) {
            UsageStats u = e.getValue();
            long ms = u.getTotalTimeInForeground();
            JSObject o = new JSObject();
            o.put("pkg", e.getKey());
            o.put("minutes", Math.round(ms / 60000.0));
            o.put("lastUsed", u.getLastTimeUsed());
            String label = "";
            try {
                ApplicationInfo ai = pm.getApplicationInfo(e.getKey(), 0);
                label = String.valueOf(pm.getApplicationLabel(ai));
            } catch (Exception ignored) { }
            o.put("label", label);
            arr.put(o);
        }
        JSObject r = new JSObject();
        r.put("apps", arr);
        r.put("start", start);
        call.resolve(r);
    }
}
