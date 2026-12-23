import type { Comment, Feed, Profile, Reaction } from "./model";

const FEED_CACHE_KEY = "central.feedCache.v1";
const FEED_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

type CachedFeedEnvelope = {
  owner: string;
  savedAt: number;
  feed: Feed;
};

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

export function clearCachedFeed(storage: StorageLike | null = defaultStorage()) {
  try {
    storage?.removeItem(FEED_CACHE_KEY);
  } catch {
    // Ignore storage failures in restricted contexts.
  }
}

export function loadCachedFeed(
  owner: string | null | undefined,
  storage: StorageLike | null = defaultStorage(),
  now = Date.now(),
): Feed | null {
  if (!owner || !storage) return null;
  try {
    const raw = storage.getItem(FEED_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedFeedEnvelope>;
    if (
      !parsed ||
      parsed.owner !== owner ||
      typeof parsed.savedAt !== "number" ||
      now - parsed.savedAt > FEED_CACHE_MAX_AGE_MS ||
      !parsed.feed ||
      !Array.isArray(parsed.feed.posts) ||
      !Array.isArray(parsed.feed.channels)
    ) {
      if (parsed?.owner && parsed.owner !== owner) {
        storage.removeItem(FEED_CACHE_KEY);
      }
      return null;
    }
    return parsed.feed;
  } catch {
    clearCachedFeed(storage);
    return null;
  }
}

export function saveCachedFeed(
  owner: string | null | undefined,
  feed: Feed,
  storage: StorageLike | null = defaultStorage(),
  now = Date.now(),
) {
  if (!owner || !storage) return;
  try {
    const cleanPosts = feed.posts.map((post) => ({
      ...post,
      comments: post.comments?.filter((c) => !c.pending),
      commentCount: post.comments
        ? post.comments.filter((c) => !c.pending).length
        : post.commentCount,
    }));
    const envelope: CachedFeedEnvelope = {
      owner,
      savedAt: now,
      feed: { ...feed, posts: cleanPosts },
    };
    storage.setItem(FEED_CACHE_KEY, JSON.stringify(envelope));
  } catch {
    // Ignore quota exceeded errors on small storage devices.
  }
}

export function applyOptimisticReaction(
  feed: Feed,
  postId: string,
  nextReaction: Reaction | null,
): Feed {
  return {
    ...feed,
    posts: feed.posts.map((post) => {
      if (post.id !== postId) return post;
      const prev = post.reaction;
      if (prev === nextReaction) return post;
      const counts: Partial<Record<Reaction, number>> = { ...post.counts };
      if (prev) {
        const decremented = (counts[prev] ?? 1) - 1;
        if (decremented > 0) counts[prev] = decremented;
        else delete counts[prev];
      }
      if (nextReaction) {
        counts[nextReaction] = (counts[nextReaction] ?? 0) + 1;
      }
      return { ...post, reaction: nextReaction, counts };
    }),
  };
}

export function applyOptimisticSave(feed: Feed, postId: string, saved: boolean): Feed {
  return {
    ...feed,
    posts: feed.posts.map((post) => (post.id === postId ? { ...post, saved } : post)),
  };
}

export function applyOptimisticRead(feed: Feed, postId: string): Feed {
  return {
    ...feed,
    posts: feed.posts.map((post) => {
      if (post.id !== postId || post.seen) return post;
      return { ...post, seen: true, readers: post.readers + 1 };
    }),
  };
}

export function applyOptimisticFollow(feed: Feed, channelId: string, followed: boolean): Feed {
  return {
    ...feed,
    channels: feed.channels.map((channel) => {
      if (channel.id !== channelId || channel.followed === followed) return channel;
      return {
        ...channel,
        followed,
        followers: Math.max(0, channel.followers + (followed ? 1 : -1)),
      };
    }),
  };
}

export function buildOptimisticComment(params: {
  tempId: string;
  postId: string;
  text: string;
  profile: Profile;
  email: string | null;
  memberId: string;
  isAdmin: boolean;
  now?: number;
}): Comment {
  const fallbackName = params.email ? params.email.split("@")[0] : "Anggota";
  const subtitle = [params.profile.roleTitle, params.profile.unit].filter(Boolean).join(" · ");
  return {
    id: params.tempId,
    postId: params.postId,
    memberId: params.memberId,
    authorName: params.profile.fullName.trim() || fallbackName || "Anggota",
    authorSubtitle: subtitle,
    authorAvatar: params.profile.avatar ?? null,
    isAdmin: params.isAdmin,
    mine: true,
    text: params.text,
    time: params.now ?? Date.now(),
    edited: false,
    editedAt: null,
    pending: true,
  };
}

export function applyOptimisticAddComment(feed: Feed, postId: string, comment: Comment): Feed {
  return {
    ...feed,
    posts: feed.posts.map((post) => {
      if (post.id !== postId) return post;
      const existing = post.comments ?? [];
      const nextComments = [...existing, comment];
      return {
        ...post,
        comments: nextComments,
        commentCount: Math.max(post.commentCount ?? existing.length, existing.length) + 1,
      };
    }),
  };
}

export function confirmOptimisticComment(
  feed: Feed,
  postId: string,
  tempId: string,
  realId: string,
): Feed {
  return {
    ...feed,
    posts: feed.posts.map((post) => {
      if (post.id !== postId || !post.comments) return post;
      return {
        ...post,
        comments: post.comments.map((cm) =>
          cm.id === tempId ? { ...cm, id: realId, pending: false } : cm,
        ),
      };
    }),
  };
}

export function applyOptimisticEditComment(
  feed: Feed,
  postId: string,
  commentId: string,
  text: string,
  now = Date.now(),
): Feed {
  return {
    ...feed,
    posts: feed.posts.map((post) => {
      if (post.id !== postId || !post.comments) return post;
      return {
        ...post,
        comments: post.comments.map((cm) =>
          cm.id === commentId ? { ...cm, text, edited: true, editedAt: now } : cm,
        ),
      };
    }),
  };
}

export function applyOptimisticRemoveComment(feed: Feed, postId: string, commentId: string): Feed {
  return {
    ...feed,
    posts: feed.posts.map((post) => {
      if (post.id !== postId || !post.comments) return post;
      const nextComments = post.comments.filter((cm) => cm.id !== commentId);
      if (nextComments.length === post.comments.length) return post;
      return {
        ...post,
        comments: nextComments,
        commentCount: Math.max(0, (post.commentCount ?? post.comments.length) - 1),
      };
    }),
  };
}

export function applyOptimisticDeletePost(feed: Feed, postId: string): Feed {
  return {
    ...feed,
    posts: feed.posts.filter((post) => post.id !== postId),
  };
}
