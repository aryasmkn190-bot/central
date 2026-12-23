import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  server: {
    fs: {
      deny: [
        ".env",
        ".env.*",
        "*.{crt,pem,p8,p12,jks,keystore,db,db-wal,db-shm}",
        "**/.git/**",
        "**/google-services.json",
        "**/GoogleService-Info.plist",
        "**/*service-account*.json",
      ],
    },
  },
});
