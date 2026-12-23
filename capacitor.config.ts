import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "id.central.app",
  appName: "Central",
  webDir: "dist",
  plugins: {
    FirebaseMessaging: {
      presentationOptions: ["alert", "badge", "sound"],
    },
    SystemBars: {
      insetsHandling: "native",
      style: "LIGHT",
      initialViewportFitValueHint: "cover",
    },
  },
};
export default config;
