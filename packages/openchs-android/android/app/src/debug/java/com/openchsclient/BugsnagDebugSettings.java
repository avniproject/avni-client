package com.openchsclient;

import android.content.Context;
import android.util.Log;

import com.bugsnag.android.Configuration;
import com.bugsnag.android.EndpointConfiguration;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileReader;

// Debug builds only: scripts/bugsnag_device_check.sh writes files/bugsnag-endpoint to count reports locally.
public class BugsnagDebugSettings {
    private static final String CHECK_API_KEY = "a1b2c3d4e5f60718293a4b5c6d7e8f90";
    private static final String UNREACHABLE = "http://127.0.0.1:1";

    public static void apply(Configuration configuration, Context context) {
        File endpointFile = new File(context.getFilesDir(), "bugsnag-endpoint");
        if (!endpointFile.exists()) return;
        // Once the file exists, reports never go to the real Bugsnag: if it cannot be used, they go nowhere.
        String receiver = UNREACHABLE;
        try (BufferedReader reader = new BufferedReader(new FileReader(endpointFile))) {
            String line = reader.readLine();
            if (line != null && !line.trim().isEmpty()) receiver = line.trim();
            else Log.e("AvniCrashCheck", endpointFile + " is empty; Bugsnag reports go nowhere");
        } catch (Exception e) {
            Log.e("AvniCrashCheck", "Could not read " + endpointFile + "; Bugsnag reports go nowhere", e);
        }
        configuration.setApiKey(CHECK_API_KEY);
        configuration.setEndpoints(new EndpointConfiguration(receiver + "/notify", receiver + "/sessions"));
        Log.i("AvniCrashCheck", "Bugsnag reports go to " + receiver);
    }
}
