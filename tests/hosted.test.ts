import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { chromium } from "@playwright/test";
import express from "express";
import { build } from "vite";
import { generateVAPIDKeys } from "web-push";

test("web produksi meminta OTP, mengirim token pengguna dan menyembunyikan kontrol admin", async (t) => {
  const outDir = mkdtempSync(join(tmpdir(), "central-hosted-"));
  const keys = generateVAPIDKeys();
  const secret = `sb_secret_${randomUUID()}`;
  const origin = "https://central-test.supabase.co";
  Object.assign(process.env, {
    VITE_SUPABASE_URL: origin,
    VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
    SUPABASE_SECRET_KEY: secret,
    VAPID_PUBLIC_KEY: keys.publicKey,
    VAPID_PRIVATE_KEY: keys.privateKey,
    CRON_SECRET: randomUUID(),
    CENTRAL_CONTACT: "mailto:test@example.org",
    VITE_API_ORIGIN: "",
    FIREBASE_SERVICE_ACCOUNT: "",
  });
  await import("../cloud/validate.mjs");
  await build({ build: { outDir }, logLevel: "error" });
  for (const file of readdirSync(join(outDir, "assets")).filter((f) => f.endsWith(".js"))) {
    const code = readFileSync(join(outDir, "assets", file), "utf8");
    assert(
      !code.includes(secret) &&
        !code.includes(keys.privateKey) &&
        !code.includes(process.env.CRON_SECRET ?? ""),
    );
  }
  const server = express().use(express.static(outDir)).listen(0, "127.0.0.1");
  t.after(() => {
    server.close();
  });
  await once(server, "listening");
  const addr = server.address();
  assert(addr && typeof addr === "object");
  const browser = await chromium.launch({
    executablePath: existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined,
  });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(5000);
  const email = "member@example.org";
  const user: {
    email: string;
    id: string;
    aud: string;
    role: string;
    user_metadata: Record<string, unknown>;
  } = { email, id: randomUUID(), aud: "authenticated", role: "authenticated", user_metadata: {} };
  const token = randomUUID();
  let requests = 0;
  let profileUpdates = 0;
  await page.route(`${origin}/**`, async (route) => {
    const req = route.request();
    const isVerify = req.url().includes("/verify");
    const isUserUpdate = req.url().endsWith("/auth/v1/user") && req.method() === "PUT";
    if (req.url().includes("/otp")) requests++;
    if (isVerify && req.postDataJSON().token !== "12345678") {
      await route.fulfill({ status: 403, json: { message: "Expired" } });
      return;
    }
    if (isUserUpdate) {
      profileUpdates++;
      const body = req.postDataJSON() as { data?: Record<string, unknown> };
      user.user_metadata = { ...user.user_metadata, ...(body.data ?? {}) };
      await route.fulfill({ json: user });
      return;
    }
    const json = isVerify
      ? {
          access_token: token,
          token_type: "bearer",
          expires_in: 3600,
          refresh_token: randomUUID(),
          user,
        }
      : {};
    await route.fulfill({ json });
  });
  let verified = false;
  let savedServerProfile: Record<string, unknown> = {
    fullName: "",
    identityNumber: "",
    unit: "",
    roleTitle: "",
    phone: "",
    bio: "",
    avatar: null,
  };
  await page.route("**/api/action", async (route) => {
    const body = route.request().postDataJSON() as Record<string, unknown>;
    if (body.action === "profile") {
      savedServerProfile = {
        fullName: body.fullName ?? "",
        identityNumber: body.identityNumber ?? "",
        unit: body.unit ?? "",
        roleTitle: body.roleTitle ?? "",
        phone: body.phone ?? "",
        bio: body.bio ?? "",
        avatar: body.removeAvatar ? null : (body.avatar ?? savedServerProfile.avatar ?? null),
      };
    }
    await route.fulfill({ json: { ok: true } });
  });
  await page.route("**/api/feed", async (route) => {
    const headers = route.request().headers();
    verified =
      headers.authorization === `Bearer ${token}` &&
      !!headers["x-installation"] &&
      !headers["x-admin"];
    await route.fulfill({
      json: {
        me: { id: user.id, profile: savedServerProfile },
        posts: [],
        channels: [],
        isAdmin: false,
        subscribed: false,
        nativeReady: false,
      },
    });
  });
  await page.clock.install();
  await page.goto(`http://127.0.0.1:${addr.port}`);
  await page.getByLabel("Alamat email").fill(email);
  await page.getByText("Kirim kode").click();
  const resend = page.getByRole("button", { name: /Kirim ulang/ });
  await resend.waitFor();
  assert(await resend.isDisabled());
  await page.getByLabel("Kode verifikasi").fill("000000");
  await page.getByRole("button", { name: "Masuk" }).click();
  await page.getByRole("alert").waitFor();
  assert.equal(requests, 1);
  await page.clock.fastForward(61000);
  await page.getByRole("button", { name: "Kirim ulang kode" }).click();
  await page.getByText(/Kirim ulang dalam/).waitFor();
  assert.equal(requests, 2);
  assert.equal(await page.getByLabel("Kode verifikasi").inputValue(), "");
  await page.getByLabel("Kode verifikasi").fill("12345678");
  await page.getByRole("button", { name: "Masuk" }).click();
  await page.getByText("Belum ada kabar di sini").waitFor();
  assert(verified);
  await page.reload();
  await page.getByText("Belum ada kabar di sini").waitFor();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByLabel("Profil dan pengaturan").click();
  assert.equal(await page.getByText("Ruang Admin").count(), 0);
  await page.getByRole("button", { name: "Ubah profil & identitas diri" }).click();
  await page.getByLabel("Nama lengkap").fill("Budi Santoso");
  await page.getByLabel("Nomor identitas (NIS / NIP / ID Anggota)").fill("2026001");
  await page.getByLabel("Unit / Kelas / Instansi").fill("XII RPL 1");
  await page.getByLabel("Upload foto profil").setInputFiles("public/icon.png");
  await page.getByRole("button", { name: "Simpan profil" }).click();
  await page.getByText("Budi Santoso").first().waitFor();
  assert.equal(profileUpdates, 1);
  assert.equal(typeof savedServerProfile.avatar, "string");
  await page.getByLabel("Profil dan pengaturan").click();
  await page.getByText("XII RPL 1 · 2026001").waitFor();
  await page.getByText("Keluar dari akun").click();
  await page.getByLabel("Alamat email").waitFor();
});
