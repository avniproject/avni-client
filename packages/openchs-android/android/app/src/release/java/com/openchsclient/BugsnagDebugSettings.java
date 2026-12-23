package com.openchsclient;

import android.content.Context;

import com.bugsnag.android.Configuration;

// No-op: only the debug build's copy can redirect Bugsnag reports.
public class BugsnagDebugSettings {
    public static void apply(Configuration configuration, Context context) {
    }
}
