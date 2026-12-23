export const reactions = ["❤️", "🔥", "😍", "👍", "👏", "🎉", "😂", "😮", "😢"] as const;
export type Reaction = (typeof reactions)[number];
export type Channel = {
  id: string;
  name: string;
  description: string;
  followers: number;
  verified: boolean;
  followed: boolean;
};
export type Post = {
  id: string;
  channelId: string;
  title: string;
  important: boolean;
  broadcast: boolean;
  seen: boolean;
  readers: number;
  text: string;
  image: string | null;
  time: number;
  counts: Partial<Record<Reaction, number>>;
  reaction: Reaction | null;
  saved: boolean;
};
export type Feed = {
  channels: Channel[];
  posts: Post[];
  subscribed: boolean;
  nativeReady: boolean;
  isAdmin?: boolean;
};
export function filteredPosts(feed: Feed, view: string, following: boolean, query: string) {
  const term = query.trim().toLowerCase();
  const channels = new Map(feed.channels.map((c) => [c.id, c]));
  return feed.posts.filter((post) => {
    const ch = channels.get(post.channelId);
    if (!ch) return false;
    if (term) return `${post.title} ${post.text} ${ch.name}`.toLowerCase().includes(term);
    if (view === "home") return !following || ch.followed;
    if (view === "unread") return !post.seen;
    if (view === "important") return post.important;
    if (view === "notifications") return true;
    if (view === "saved") return post.saved;
    return view === `channel/${ch.id}` || view === `post/${post.id}`;
  });
}
