package com.openchsclient;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Handler;
import android.os.Looper;
import android.os.Process;
import android.os.SystemClock;
import android.util.Log;

import com.facebook.react.bridge.ReactContext;
import com.facebook.react.modules.core.DeviceEventManagerModule;

// Debug builds only: sets off one case of scripts/bugsnag_device_check.sh.
public class CrashCheckReceiver extends BroadcastReceiver {
    private static final String TAG = "AvniCrashCheck";
    private static final int SIGSEGV = 11;

    @Override
    public void onReceive(Context context, Intent intent) {
        String checkCase = intent.getStringExtra("case");
        Log.i(TAG, "case " + checkCase);
        Handler mainThread = new Handler(Looper.getMainLooper());
        if ("native".equals(checkCase)) {
            Process.sendSignal(Process.myPid(), SIGSEGV);
        } else if ("java".equals(checkCase)) {
            mainThread.post(() -> {
                throw new RuntimeException("AvniCrashCheck: Java crash");
            });
        } else if ("freeze".equals(checkCase)) {
            mainThread.post(() -> SystemClock.sleep(20_000));
        } else if ("js".equals(checkCase) || "logged".equals(checkCase) || "rejection".equals(checkCase)) {
            ReactContext reactContext = ((MainApplication) context.getApplicationContext())
                    .getReactNativeHost().getReactInstanceManager().getCurrentReactContext();
            if (reactContext == null) {
                Log.e(TAG, "JS is not running yet");
                return;
            }
            String runId = intent.getStringExtra("id");
            reactContext.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter.class)
                    .emit("AvniCrashCheck", runId == null ? checkCase : checkCase + " " + runId);
        } else {
            Log.e(TAG, "unknown case " + checkCase);
        }
    }
}
