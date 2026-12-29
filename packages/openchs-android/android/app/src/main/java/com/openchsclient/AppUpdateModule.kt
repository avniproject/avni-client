package com.openchsclient

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.IntentSender
import android.net.Uri
import android.os.Build
import android.util.Log
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.google.android.play.core.appupdate.AppUpdateInfo
import com.google.android.play.core.appupdate.AppUpdateManager
import com.google.android.play.core.appupdate.AppUpdateManagerFactory
import com.google.android.play.core.appupdate.AppUpdateOptions
import com.google.android.play.core.install.InstallStateUpdatedListener
import com.google.android.play.core.install.model.AppUpdateType
import com.google.android.play.core.install.model.InstallStatus
import com.google.android.play.core.install.model.UpdateAvailability

// Play's flexible in-app update: the app keeps running while Play downloads, then restarts on request (avni-client#2279).
class AppUpdateModule(reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext), ActivityEventListener {
    // A failure to create the manager reads as no update, never a crash at start.
    private val appUpdateManager: AppUpdateManager? = runCatching {
        AppUpdateManagerFactory.create(reactContext.applicationContext)
    }.onFailure { Log.d(TAG, "Could not create the update manager: ${it.message}") }.getOrNull()
    private var pendingUpdatePromise: Promise? = null

    private val installStateListener = InstallStateUpdatedListener { state ->
        if (!reactApplicationContext.hasActiveReactInstance()) return@InstallStateUpdatedListener
        val event = Arguments.createMap().apply {
            putString("status", statusName(state.installStatus()))
            putDouble("bytesDownloaded", state.bytesDownloaded().toDouble())
            putDouble("totalBytes", state.totalBytesToDownload().toDouble())
        }
        reactApplicationContext.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java).emit(STATUS_EVENT, event)
    }

    init {
        reactContext.addActivityEventListener(this)
    }

    override fun getName() = "AppUpdateModule"

    override fun initialize() {
        super.initialize()
        runCatching { appUpdateManager?.registerListener(installStateListener) }
            .onFailure { Log.d(TAG, "Could not listen for update progress: ${it.message}") }
    }

    override fun invalidate() {
        runCatching { appUpdateManager?.unregisterListener(installStateListener) }
        reactApplicationContext.removeActivityEventListener(this)
        super.invalidate()
    }

    // Never rejects: an app not installed from Play, a phone without Play or any failure reads as no update.
    @ReactMethod
    fun checkForUpdate(promise: Promise) {
        // Only a copy installed from Play can be updated from Play: a sideloaded release or QA build would be replaced by production.
        val manager = appUpdateManager
        if (BuildConfig.DEBUG || manager == null || !installedFromPlay()) {
            promise.resolve(notAvailable())
            return
        }
        try {
            manager.appUpdateInfo
                .addOnSuccessListener { info -> promise.resolve(toMap(info)) }
                .addOnFailureListener { e ->
                    Log.d(TAG, "Update check failed: ${e.message}")
                    promise.resolve(notAvailable())
                }
        } catch (e: Exception) {
            Log.d(TAG, "Update check failed: ${e.message}")
            promise.resolve(notAvailable())
        }
    }

    @ReactMethod
    fun startFlexibleUpdate(promise: Promise) {
        val activity = currentActivity
        val manager = appUpdateManager
        if (activity == null || manager == null) {
            promise.resolve(FAILED)
            return
        }
        try {
            manager.appUpdateInfo
                .addOnSuccessListener { info ->
                    if (info.updateAvailability() != UpdateAvailability.UPDATE_AVAILABLE || !info.isUpdateTypeAllowed(AppUpdateType.FLEXIBLE)) {
                        promise.resolve(FAILED)
                        return@addOnSuccessListener
                    }
                    try {
                        pendingUpdatePromise?.resolve(CANCELED)
                        pendingUpdatePromise = promise
                        val started = manager.startUpdateFlowForResult(
                            info, activity, AppUpdateOptions.defaultOptions(AppUpdateType.FLEXIBLE), REQUEST_CODE)
                        if (!started) settleUpdate(FAILED)
                    } catch (e: IntentSender.SendIntentException) {
                        Log.d(TAG, "Could not start the update: ${e.message}")
                        settleUpdate(FAILED)
                    }
                }
                .addOnFailureListener { e ->
                    Log.d(TAG, "Update check before starting failed: ${e.message}")
                    promise.resolve(FAILED)
                }
        } catch (e: Exception) {
            Log.d(TAG, "Could not start the update: ${e.message}")
            promise.resolve(FAILED)
        }
    }

    @ReactMethod
    fun completeUpdate(promise: Promise) {
        val manager = appUpdateManager
        if (manager == null) {
            promise.resolve(false)
            return
        }
        try {
            manager.completeUpdate()
                .addOnSuccessListener { promise.resolve(true) }
                .addOnFailureListener { e ->
                    Log.d(TAG, "Could not complete the update: ${e.message}")
                    promise.resolve(false)
                }
        } catch (e: Exception) {
            Log.d(TAG, "Could not complete the update: ${e.message}")
            promise.resolve(false)
        }
    }

    // Each flavour opens its own listing, so the package name comes from the running app.
    @ReactMethod
    fun openStoreListing(promise: Promise) {
        val packageName = reactApplicationContext.packageName
        try {
            startView("market://details?id=$packageName")
            promise.resolve(true)
        } catch (e: ActivityNotFoundException) {
            try {
                startView("https://play.google.com/store/apps/details?id=$packageName")
                promise.resolve(true)
            } catch (e2: Exception) {
                Log.d(TAG, "Could not open the store page: ${e2.message}")
                promise.resolve(false)
            }
        }
    }

    // Required by NativeEventEmitter.
    @ReactMethod
    fun addListener(eventName: String) {}

    @ReactMethod
    fun removeListeners(count: Int) {}

    override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode != REQUEST_CODE) return
        settleUpdate(when (resultCode) {
            Activity.RESULT_OK -> "OK"
            Activity.RESULT_CANCELED -> CANCELED
            else -> FAILED
        })
    }

    override fun onNewIntent(intent: Intent) {}

    private fun settleUpdate(result: String) {
        pendingUpdatePromise?.resolve(result)
        pendingUpdatePromise = null
    }

    private fun installedFromPlay(): Boolean = try {
        val packageManager = reactApplicationContext.packageManager
        val packageName = reactApplicationContext.packageName
        val installer = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R)
            packageManager.getInstallSourceInfo(packageName).installingPackageName
        else
            @Suppress("DEPRECATION") packageManager.getInstallerPackageName(packageName)
        installer == PLAY_STORE
    } catch (e: Exception) {
        Log.d(TAG, "Could not read the install source: ${e.message}")
        false
    }

    private fun startView(uri: String) {
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(uri)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        reactApplicationContext.startActivity(intent)
    }

    private fun toMap(info: AppUpdateInfo): WritableMap = Arguments.createMap().apply {
        putInt("updateAvailability", info.updateAvailability())
        putInt("installStatus", info.installStatus())
        putBoolean("flexibleAllowed", info.isUpdateTypeAllowed(AppUpdateType.FLEXIBLE))
        putDouble("bytesDownloaded", info.bytesDownloaded().toDouble())
        putDouble("totalBytes", info.totalBytesToDownload().toDouble())
    }

    private fun notAvailable(): WritableMap = Arguments.createMap().apply {
        putInt("updateAvailability", UpdateAvailability.UPDATE_NOT_AVAILABLE)
        putInt("installStatus", InstallStatus.UNKNOWN)
        putBoolean("flexibleAllowed", false)
        putDouble("bytesDownloaded", 0.0)
        putDouble("totalBytes", 0.0)
    }

    private fun statusName(status: Int) = when (status) {
        InstallStatus.PENDING -> "PENDING"
        InstallStatus.DOWNLOADING -> "DOWNLOADING"
        InstallStatus.DOWNLOADED -> "DOWNLOADED"
        InstallStatus.INSTALLING -> "INSTALLING"
        InstallStatus.FAILED -> "FAILED"
        InstallStatus.CANCELED -> CANCELED
        else -> "UNKNOWN"
    }

    companion object {
        private const val TAG = "AppUpdateModule"
        private const val PLAY_STORE = "com.android.vending"
        private const val STATUS_EVENT = "AppUpdateStatus"
        private const val REQUEST_CODE = 2279
        private const val FAILED = "FAILED"
        private const val CANCELED = "CANCELED"
    }
}
