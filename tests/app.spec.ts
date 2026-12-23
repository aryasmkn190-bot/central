import { expect, test } from "@playwright/test";

test("admin menerbitkan, anggota ponsel membaca dan menyimpan", async ({ page, browser }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Ruang Admin" }).click();
  await page.getByLabel("Kunci admin").fill(process.env.CENTRAL_TEST_KEY ?? "");
  await page.getByRole("button", { name: "Masuk" }).click();
  await page.getByText("Buat saluran baru").click();
  await page.getByLabel("Nama saluran").fill("Relawan");
  await page.getByLabel("Deskripsi").fill("Tim relawan");
  await page.getByRole("button", { name: "Buat saluran", exact: true }).click();
  await expect(page.getByRole("combobox").first()).toHaveValue(/.{36}/);
  await page.getByLabel("Judul").fill("Lokasi pertemuan");
  await page.getByLabel("Isi pengumuman").fill("Aula B");
  await page.getByLabel("Tandai penting").check();
  await page.getByRole("button", { name: "Terbitkan" }).click();
  await expect(page.locator("article").first()).toContainText("Aula B");
  const phone = await browser.newPage({ viewport: { width: 375, height: 812 } });
  await phone.goto("/");
  const post = phone.locator("article").first();
  await expect(post).toContainText("Relawan");
  expect(await phone.evaluate(() => document.body.scrollWidth)).toBe(375);
  await post.getByRole("button", { name: "Simpan", exact: true }).click();
  await expect(post.getByLabel("Batal simpan")).toBeVisible();
  await post.getByText("Tandai sudah dibaca").click();
  await expect(post.getByText("Sudah dibaca")).toBeDisabled();
  await phone.reload();
  await phone.getByRole("button", { name: "Tersimpan" }).click();
  await expect(phone.locator("article")).toHaveCount(1);
  await expect(post).toContainText("Lokasi pertemuan");
  await phone.close();
});
test("pencarian, ikuti, reaksi, dan tautan detail", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("searchbox").fill("Daily News");
  await page.locator("main .follow").click();
  await expect(page.locator("main .follow")).toHaveText("Mengikuti");
  await page.getByRole("searchbox").fill("Pulau Padar");
  const post = page.locator("article").first();
  await post.getByText("❤️").click();
  await expect(post.locator(".reaction").first()).toContainText("129");
  await post.getByLabel("Bagikan").click();
  const link = await page.getByLabel("Tautan postingan").inputValue();
  await page.goto(link);
  await expect(page.locator("article")).toHaveCount(1);
  await expect(post).toContainText("Pulau Padar");
});

test("service worker menampilkan push simulasi dengan ID pengumuman", async ({
  page,
  context,
  baseURL,
}) => {
  await context.grantPermissions(["notifications"]);
  await page.goto("/");
  const session = await context.newCDPSession(page);
  const registration = new Promise<string>((resolve) => {
    session.on("ServiceWorker.workerRegistrationUpdated", (event) => {
      const worker = event.registrations.find((r) => r.scopeURL === `${baseURL}/`);
      if (worker) resolve(worker.registrationId);
    });
  });
  await session.send("ServiceWorker.enable");
  await page.evaluate(async () => {
    await navigator.serviceWorker.register("/push.js");
    await navigator.serviceWorker.ready;
  });
  await session.send("ServiceWorker.deliverPushMessage", {
    origin: baseURL ?? "",
    registrationId: await registration,
    data: JSON.stringify({ title: "Uji pengumuman", body: "Jadwal berubah", post: "uji" }),
  });
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const worker = await navigator.serviceWorker.ready;
        const notifications = await worker.getNotifications();
        return notifications.map((n) => [n.title, n.data]);
      }),
    )
    .toEqual([["Uji pengumuman", "uji"]]);
});
