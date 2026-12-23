package id.central.app;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.HapticFeedbackConstants;
import android.view.View;
import androidx.activity.OnBackPressedCallback;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.firebase.FirebaseApp;
import com.google.firebase.installations.FirebaseInstallations;
import java.lang.ref.WeakReference;

@CapacitorPlugin(name = "CentralNative")
public class CentralNativePlugin extends Plugin {

    public static final String CHANNEL_DEFAULT = "central";
    public static final String CHANNEL_ALERTS = "central-alerts";
    public static final String CHANNEL_IMPORTANT = "central-important";
    private static final String EVENT_BACK_BUTTON = "backButton";
    private static final String EVENT_POST_OPENED = "postOpened";
    private static final int NOTIFICATION_COLOR = 0xFF245FF5;

    private static WeakReference<CentralNativePlugin> activeInstance = new WeakReference<>(null);
    private static String pendingPostId = null;

    @Override
    public void load() {
        super.load();
        activeInstance = new WeakReference<>(this);

        if (getActivity() != null) {
            getActivity().runOnUiThread(() -> {
                getActivity()
                    .getOnBackPressedDispatcher()
                    .addCallback(
                        getActivity(),
                        new OnBackPressedCallback(true) {
                            @Override
                            public void handleOnBackPressed() {
                                if (hasListeners(EVENT_BACK_BUTTON)) {
                                    notifyListeners(EVENT_BACK_BUTTON, new JSObject());
                                } else if (getActivity() != null) {
                                    getActivity().moveTaskToBack(true);
                                }
                            }
                        }
                    );
            });
        }
    }

    @Override
    protected void handleOnDestroy() {
        CentralNativePlugin current = activeInstance.get();
        if (current == this) {
            activeInstance = new WeakReference<>(null);
        }
        super.handleOnDestroy();
    }

    public static void ensureNotificationChannels(@NonNull Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return;
        }
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) {
            return;
        }

        Uri defaultSound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
        AudioAttributes audioAttributes = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build();

        NotificationChannel alerts = new NotificationChannel(
            CHANNEL_ALERTS,
            "Pengumuman Central",
            NotificationManager.IMPORTANCE_HIGH
        );
        alerts.setDescription("Notifikasi pengumuman baru dan pembaruan saluran");
        alerts.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        alerts.setSound(defaultSound, audioAttributes);
        alerts.enableVibration(true);
        alerts.enableLights(true);
        alerts.setLightColor(NOTIFICATION_COLOR);
        manager.createNotificationChannel(alerts);

        NotificationChannel general = new NotificationChannel(
            CHANNEL_DEFAULT,
            "Pengumuman",
            NotificationManager.IMPORTANCE_HIGH
        );
        general.setDescription("Pengumuman umum dan saluran yang diikuti");
        general.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        general.setSound(defaultSound, audioAttributes);
        general.enableVibration(true);
        manager.createNotificationChannel(general);

        NotificationChannel important = new NotificationChannel(
            CHANNEL_IMPORTANT,
            "Pengumuman penting",
            NotificationManager.IMPORTANCE_HIGH
        );
        important.setDescription("Pengumuman prioritas tinggi");
        important.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        important.setSound(defaultSound, audioAttributes);
        important.enableVibration(true);
        important.enableLights(true);
        important.setLightColor(NOTIFICATION_COLOR);
        manager.createNotificationChannel(important);
    }

    public static void captureLaunchIntent(@Nullable Intent intent) {
        if (intent == null) {
            return;
        }
        String postId = null;
        Bundle extras = intent.getExtras();
        if (extras != null) {
            Object raw = extras.get("post");
            if (raw instanceof String && !((String) raw).trim().isEmpty()) {
                postId = ((String) raw).trim();
                intent.removeExtra("post");
            }
        }
        if (postId == null) {
            Uri data = intent.getData();
            if (data != null) {
                String fragment = data.getFragment();
                if (fragment != null && fragment.startsWith("post/")) {
                    String extracted = fragment.substring("post/".length()).trim();
                    if (!extracted.isEmpty()) {
                        postId = extracted;
                    }
                }
            }
        }
        if (postId == null || postId.isEmpty()) {
            return;
        }

        CentralNativePlugin instance = activeInstance.get();
        if (instance != null && instance.hasListeners(EVENT_POST_OPENED)) {
            JSObject payload = new JSObject();
            payload.put("post", postId);
            instance.notifyListeners(EVENT_POST_OPENED, payload, true);
        } else {
            pendingPostId = postId;
        }
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        Context context = getContext();
        int googleAppIdRes = context
            .getResources()
            .getIdentifier("google_app_id", "string", context.getPackageName());
        boolean firebaseConfigured = googleAppIdRes != 0;
        if (!firebaseConfigured) {
            try {
                firebaseConfigured = !FirebaseApp.getApps(context).isEmpty();
            } catch (Exception ignored) {
                firebaseConfigured = false;
            }
        }

        boolean notificationsEnabled = NotificationManagerCompat.from(context).areNotificationsEnabled();
        boolean channelBlocked = false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager manager = context.getSystemService(NotificationManager.class);
            if (manager != null) {
                NotificationChannel alerts = manager.getNotificationChannel(CHANNEL_ALERTS);
                NotificationChannel important = manager.getNotificationChannel(CHANNEL_IMPORTANT);
                if (
                    (alerts != null && alerts.getImportance() == NotificationManager.IMPORTANCE_NONE) ||
                    (important != null && important.getImportance() == NotificationManager.IMPORTANCE_NONE)
                ) {
                    channelBlocked = true;
                }
            }
        }

        JSObject result = new JSObject();
        result.put("firebaseConfigured", firebaseConfigured);
        result.put("notificationsEnabled", notificationsEnabled);
        result.put("channelBlocked", channelBlocked);
        result.put("sdkInt", Build.VERSION.SDK_INT);
        call.resolve(result);
    }

    @PluginMethod
    public void getInstallationId(PluginCall call) {
        try {
            FirebaseInstallations.getInstance()
                .getId()
                .addOnCompleteListener(task -> {
                    JSObject result = new JSObject();
                    if (task.isSuccessful() && task.getResult() != null && !task.getResult().trim().isEmpty()) {
                        result.put("installationId", task.getResult().trim());
                    } else {
                        result.put("installationId", JSObject.NULL);
                    }
                    call.resolve(result);
                });
        } catch (Exception err) {
            JSObject result = new JSObject();
            result.put("installationId", JSObject.NULL);
            call.resolve(result);
        }
    }

    @PluginMethod
    public void consumeLaunchPost(PluginCall call) {
        JSObject result = new JSObject();
        result.put("post", pendingPostId);
        pendingPostId = null;
        call.resolve(result);
    }

    @PluginMethod
    public void openNotificationSettings(PluginCall call) {
        Context context = getContext();
        Intent intent = new Intent();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            intent.setAction(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
            intent.putExtra(Settings.EXTRA_APP_PACKAGE, context.getPackageName());
        } else {
            intent.setAction(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            intent.setData(Uri.fromParts("package", context.getPackageName(), null));
        }
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            context.startActivity(intent);
            call.resolve();
        } catch (Exception fallbackError) {
            try {
                Intent fallback = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                fallback.setData(Uri.fromParts("package", context.getPackageName(), null));
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(fallback);
                call.resolve();
            } catch (Exception err) {
                call.reject("Tidak dapat membuka pengaturan notifikasi Android.", err);
            }
        }
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        Context context = getContext();
        try {
            Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            intent.setData(Uri.fromParts("package", context.getPackageName(), null));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(intent);
            call.resolve();
        } catch (Exception err) {
            call.reject("Tidak dapat membuka pengaturan aplikasi Android.", err);
        }
    }

    @PluginMethod
    public void showForegroundNotification(PluginCall call) {
        Context context = getContext();
        if (
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            call.resolve();
            return;
        }
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) {
            call.resolve();
            return;
        }

        ensureNotificationChannels(context);

        String post = call.getString("post", "");
        String title = call.getString("title", "Central");
        String body = call.getString("body", "Ada pengumuman baru.");
        boolean important = Boolean.TRUE.equals(call.getBoolean("important", false));

        String channelId = important ? CHANNEL_IMPORTANT : CHANNEL_ALERTS;
        String tag = (post != null && !post.trim().isEmpty()) ? post.trim() : "central-test";

        Intent launchIntent = new Intent(context, MainActivity.class);
        launchIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if (post != null && !post.trim().isEmpty()) {
            launchIntent.putExtra("post", post.trim());
        }

        int pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            pendingFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pendingIntent = PendingIntent.getActivity(
            context,
            tag.hashCode(),
            launchIntent,
            pendingFlags
        );

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, channelId)
            .setSmallIcon(R.drawable.ic_notification)
            .setColor(NOTIFICATION_COLOR)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setAutoCancel(true)
            .setContentIntent(pendingIntent);

        try {
            NotificationManagerCompat.from(context).notify(tag, 0, builder.build());
        } catch (SecurityException ignored) {
            // Permission may have been revoked between check and notify.
        }
        call.resolve();
    }

    @PluginMethod
    public void haptic(PluginCall call) {
        String style = call.getString("style", "light");
        if (getActivity() != null) {
            getActivity().runOnUiThread(() -> {
                View view = getActivity().getWindow() != null
                    ? getActivity().getWindow().getDecorView()
                    : null;
                if (view == null) return;
                int constant = HapticFeedbackConstants.CLOCK_TICK;
                if ("success".equals(style) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    constant = HapticFeedbackConstants.CONFIRM;
                } else if ("medium".equals(style)) {
                    constant = HapticFeedbackConstants.CONTEXT_CLICK;
                } else if ("light".equals(style)) {
                    constant = HapticFeedbackConstants.KEYBOARD_TAP;
                }
                view.performHapticFeedback(constant);
            });
        }
        call.resolve();
    }

    @PluginMethod
    public void exitApp(PluginCall call) {
        if (getActivity() != null) {
            getActivity().runOnUiThread(() -> getActivity().moveTaskToBack(true));
        }
        call.resolve();
    }
}
