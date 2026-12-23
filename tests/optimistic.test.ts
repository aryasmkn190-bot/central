import assert from "node:assert/strict";
import test from "node:test";
import type { Feed } from "../src/model.ts";
import {
  applyOptimisticAddComment,
  applyOptimisticDeletePost,
  applyOptimisticEditComment,
  applyOptimisticFollow,
  applyOptimisticReaction,
  applyOptimisticRead,
  applyOptimisticRemoveComment,
  applyOptimisticSave,
  buildOptimisticComment,
  clearCachedFeed,
  confirmOptimisticComment,
  loadCachedFeed,
  saveCachedFeed,
} from "../src/optimistic.ts";

function makeFeed(): Feed {
  return {
    subscribed: true,
    nativeReady: true,
    channels: [
      {
        id: "ch-1",
        name: "Pengumuman Sekolah",
        description: "Info resmi",
        followers: 10,
        verified: true,
        followed: false,
      },
    ],
    posts: [
      {
        id: "p-1",
        channelId: "ch-1",
        title: "Jadwal Ujian",
        important: true,
        broadcast: true,
        seen: false,
        readers: 3,
        text: "Mulai Senin",
        image: null,
        time: 1700000000000,
        counts: { "❤️": 2 },
        reaction: null,
        saved: false,
        commentCount: 0,
        comments: [],
      },
    ],
  };
}

function makeMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
}

test("reaksi optimistik menambah, mengganti, dan membatalkan tanpa angka negatif", () => {
  const base = makeFeed();
  const added = applyOptimisticReaction(base, "p-1", "❤️");
  assert.equal(added.posts[0].reaction, "❤️");
  assert.deepEqual(added.posts[0].counts, { "❤️": 3 });

  const swapped = applyOptimisticReaction(added, "p-1", "🔥");
  assert.equal(swapped.posts[0].reaction, "🔥");
  assert.deepEqual(swapped.posts[0].counts, { "❤️": 2, "🔥": 1 });

  const cleared = applyOptimisticReaction(swapped, "p-1", null);
  assert.equal(cleared.posts[0].reaction, null);
  assert.deepEqual(cleared.posts[0].counts, { "❤️": 2 });
});

test("simpan, tandai dibaca, dan ikuti saluran memperbarui state secara lokal", () => {
  const base = makeFeed();
  const saved = applyOptimisticSave(base, "p-1", true);
  assert.equal(saved.posts[0].saved, true);

  const read1 = applyOptimisticRead(saved, "p-1");
  assert.equal(read1.posts[0].seen, true);
  assert.equal(read1.posts[0].readers, 4);
  // Idempotent if already seen
  const read2 = applyOptimisticRead(read1, "p-1");
  assert.equal(read2.posts[0].readers, 4);

  const followed = applyOptimisticFollow(read2, "ch-1", true);
  assert.equal(followed.channels[0].followed, true);
  assert.equal(followed.channels[0].followers, 11);

  const unfollowed = applyOptimisticFollow(followed, "ch-1", false);
  assert.equal(unfollowed.channels[0].followed, false);
  assert.equal(unfollowed.channels[0].followers, 10);
});

test("komentar optimistik tambah, konfirmasi ID server, edit, hapus, dan hapus postingan", () => {
  const base = makeFeed();
  const temp = buildOptimisticComment({
    tempId: "temp-1",
    postId: "p-1",
    text: "Siap hadir!",
    profile: {
      fullName: "Arya Putra",
      identityNumber: "123",
      unit: "RPL",
      roleTitle: "Admin",
      phone: "",
      bio: "",
      avatar: null,
    },
    email: "arya@example.org",
    memberId: "u-1",
    isAdmin: true,
    now: 1700000100000,
  });
  assert.equal(temp.pending, true);
  assert.equal(temp.authorSubtitle, "Admin · RPL");

  const withComment = applyOptimisticAddComment(base, "p-1", temp);
  assert.equal(withComment.posts[0].commentCount, 1);
  assert.equal(withComment.posts[0].comments?.[0].id, "temp-1");

  const confirmed = confirmOptimisticComment(withComment, "p-1", "temp-1", "real-uuid");
  assert.equal(confirmed.posts[0].comments?.[0].id, "real-uuid");
  assert.equal(confirmed.posts[0].comments?.[0].pending, false);

  const edited = applyOptimisticEditComment(
    confirmed,
    "p-1",
    "real-uuid",
    "Siap hadir tepat waktu!",
    1700000200000,
  );
  assert.equal(edited.posts[0].comments?.[0].text, "Siap hadir tepat waktu!");
  assert.equal(edited.posts[0].comments?.[0].edited, true);

  const removed = applyOptimisticRemoveComment(edited, "p-1", "real-uuid");
  assert.equal(removed.posts[0].commentCount, 0);
  assert.equal(removed.posts[0].comments?.length, 0);

  const postDeleted = applyOptimisticDeletePost(removed, "p-1");
  assert.equal(postDeleted.posts.length, 0);
});

test("cache feed lokal terisolasi per akun, menyaring komentar pending, dan kedaluwarsa otomatis", () => {
  const storage = makeMemoryStorage();
  const base = makeFeed();
  const pendingComment = buildOptimisticComment({
    tempId: "temp-x",
    postId: "p-1",
    text: "Belum terkirim",
    profile: {
      fullName: "Budi",
      identityNumber: "",
      unit: "",
      roleTitle: "",
      phone: "",
      bio: "",
      avatar: null,
    },
    email: "budi@example.org",
    memberId: "u-2",
    isAdmin: false,
  });
  const withPending = applyOptimisticAddComment(base, "p-1", pendingComment);

  const t0 = 1_700_000_000_000;
  saveCachedFeed("user-a", withPending, storage, t0);

  const loaded = loadCachedFeed("user-a", storage, t0 + 10_000);
  assert.ok(loaded);
  assert.equal(loaded.posts[0].comments?.length, 0);
  assert.equal(loaded.posts[0].commentCount, 0);

  // Different account cannot read user-a cache and triggers cleanup
  assert.equal(loadCachedFeed("user-b", storage, t0 + 10_000), null);
  assert.equal(loadCachedFeed("user-a", storage, t0 + 10_000), null);

  // Expired cache (> 24h) is ignored
  saveCachedFeed("user-a", base, storage, t0);
  assert.equal(loadCachedFeed("user-a", storage, t0 + 25 * 60 * 60 * 1000), null);

  // Explicit clear
  saveCachedFeed("user-a", base, storage, t0);
  clearCachedFeed(storage);
  assert.equal(loadCachedFeed("user-a", storage, t0 + 1000), null);
});
