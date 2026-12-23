package com.openchsclient;

import android.content.Context;
import android.content.Intent;
import android.content.res.Configuration;
import android.os.Build;
import android.os.Bundle;
import android.view.View;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import com.facebook.react.ReactActivity;
import com.facebook.react.ReactActivityDelegate;
import com.facebook.react.defaults.DefaultReactActivityDelegate;

public class MainActivity extends ReactActivity {

    /**
     * Returns the name of the main component registered from JavaScript.
     * This is used to schedule rendering of the component.
     */
    @Override
    protected String getMainComponentName() {
        return "Avni";
    }

    /**
     * Returns the instance of the {@link ReactActivityDelegate}. Here we use a util class {@link
     * DefaultReactActivityDelegate} which allows you to easily enable Fabric and Concurrent React
     * (aka React 18) with two boolean flags.
     */
    @Override
    protected ReactActivityDelegate createReactActivityDelegate() {
        return new DefaultReactActivityDelegate(
            this,
            getMainComponentName(),
            false // fabricEnabled - false for legacy architecture
        );
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        padContentForKeyboard();
    }

    // targetSdk 36 on Android 16 forces edge-to-edge, so the window no longer resizes for the keyboard or keeps clear of side bars.
    static boolean isEdgeToEdgeEnforced(Context context) {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.BAKLAVA && context.getApplicationInfo().targetSdkVersion >= Build.VERSION_CODES.BAKLAVA;
    }

    // Padding past the bottom nav bar keeps the JS nav strip at 0; the side bars and cutout of a landscape screen are padded too.
    private void padContentForKeyboard() {
        if (!isEdgeToEdgeEnforced(this)) return;
        View content = findViewById(android.R.id.content);
        int left = content.getPaddingLeft(), top = content.getPaddingTop(), right = content.getPaddingRight(), bottom = content.getPaddingBottom();
        ViewCompat.setOnApplyWindowInsetsListener(content, (view, insets) -> {
            int keyboard = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom;
            int navigationBar = insets.getInsets(WindowInsetsCompat.Type.navigationBars()).bottom;
            Insets sides = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            view.setPadding(left + sides.left, top, right + sides.right, bottom + Math.max(keyboard, navigationBar));
            return insets;
        });
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        Intent intent = new Intent("onConfigurationChanged");
        intent.putExtra("newConfig", newConfig);
        this.sendBroadcast(intent);
    }
}
