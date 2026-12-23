package id.central.app;

import android.content.Intent;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        SplashScreen.installSplashScreen(this);
        registerPlugin(CentralNativePlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        CentralNativePlugin.ensureNotificationChannels(this);
        CentralNativePlugin.captureLaunchIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        CentralNativePlugin.captureLaunchIntent(intent);
    }
}
