package cc.randalls.gauntlet;

import android.content.ComponentName;
import android.content.Context;
import android.content.pm.PackageManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Switches the launcher icon between the theme-colour presets. Android cannot recolour an icon at
 * runtime, so the manifest has one activity-alias per preset (LauncherVolt, LauncherBlue, ...), each
 * with its own adaptive icon, and exactly one of them is enabled. The aliases all open MainActivity,
 * so deep links, widget and notification intents (which name MainActivity) are unaffected.
 *
 * The new alias is enabled before the old one is disabled so there is never a moment with no
 * launcher entry. Some launchers still respond by briefly restarting or moving the home-screen icon,
 * which is why the web app only calls this when the person asks for it.
 */
@CapacitorPlugin(name = "AppIcon")
public class AppIconPlugin extends Plugin {

    /** Preset keys, same as THEME_PRESETS in packages/shared/src/theme.ts. The first is the manifest default. */
    private static final String[] KEYS = {"volt", "blue", "teal", "orange", "pink", "violet", "graphite"};
    private static final String PREFIX = "cc.randalls.gauntlet.Launcher";

    private static ComponentName alias(Context ctx, String key) {
        String name = PREFIX + Character.toUpperCase(key.charAt(0)) + key.substring(1);
        return new ComponentName(ctx.getPackageName(), name);
    }

    private static boolean isOn(PackageManager pm, ComponentName cn, boolean enabledByDefault) {
        int state = pm.getComponentEnabledSetting(cn);
        if (state == PackageManager.COMPONENT_ENABLED_STATE_ENABLED) return true;
        if (state == PackageManager.COMPONENT_ENABLED_STATE_DEFAULT) return enabledByDefault;
        return false;
    }

    private static boolean known(String key) {
        for (String k : KEYS) if (k.equals(key)) return true;
        return false;
    }

    /** The key of the enabled alias (the default one if nothing is recorded). */
    private static String current(Context ctx) {
        PackageManager pm = ctx.getPackageManager();
        for (int i = 0; i < KEYS.length; i++) {
            if (isOn(pm, alias(ctx, KEYS[i]), i == 0)) return KEYS[i];
        }
        return KEYS[0];
    }

    @PluginMethod
    public void getIcon(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("key", current(getContext()));
        call.resolve(ret);
    }

    @PluginMethod
    public void setIcon(PluginCall call) {
        String key = call.getString("key");
        if (key == null || !known(key)) {
            call.reject("Unknown icon.");
            return;
        }
        Context ctx = getContext();
        PackageManager pm = ctx.getPackageManager();
        try {
            // Enable the new one first, then disable every other that is on.
            pm.setComponentEnabledSetting(
                    alias(ctx, key), PackageManager.COMPONENT_ENABLED_STATE_ENABLED, PackageManager.DONT_KILL_APP);
            for (int i = 0; i < KEYS.length; i++) {
                if (KEYS[i].equals(key)) continue;
                ComponentName cn = alias(ctx, KEYS[i]);
                if (isOn(pm, cn, i == 0)) {
                    pm.setComponentEnabledSetting(
                            cn, PackageManager.COMPONENT_ENABLED_STATE_DISABLED, PackageManager.DONT_KILL_APP);
                }
            }
        } catch (RuntimeException e) {
            call.reject("Could not change the app icon.", e);
            return;
        }
        JSObject ret = new JSObject();
        ret.put("key", current(ctx));
        call.resolve(ret);
    }
}
