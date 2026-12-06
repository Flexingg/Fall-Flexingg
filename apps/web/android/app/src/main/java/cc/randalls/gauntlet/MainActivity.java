package cc.randalls.gauntlet;

import android.os.Build;
import android.os.Bundle;
import android.webkit.WebView;
import cc.randalls.gauntlet.auth.GoogleAuthPlugin;
import cc.randalls.gauntlet.widget.GauntletWidgetPlugin;
import cc.randalls.gauntlet.notify.GauntletPushPlugin;
import cc.randalls.gauntlet.wallpaper.GalaxyWallpaperPlugin;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // App-local plugins register before the bridge starts.
        registerPlugin(GoogleAuthPlugin.class);
        registerPlugin(GalaxyWallpaperPlugin.class);
        registerPlugin(AppUpdaterPlugin.class);
        registerPlugin(AppLabelsPlugin.class);
        registerPlugin(GauntletWidgetPlugin.class);
        registerPlugin(GauntletPushPlugin.class);
        registerPlugin(PredictiveBackPlugin.class);
        registerPlugin(AppIconPlugin.class);
        super.onCreate(savedInstanceState);
        // Keep the WebView's renderer process at foreground priority while the app is visible, and
        // let Android reclaim it normally once the app is not (waivedWhenNotVisible = true). With the
        // default policy Android may kill the renderer first when memory is tight, and coming back
        // then means a full reload instead of an instant resume.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && getBridge() != null) {
            WebView webView = getBridge().getWebView();
            if (webView != null) {
                webView.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, true);
            }
        }
    }
}
