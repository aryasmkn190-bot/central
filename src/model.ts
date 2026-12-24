export const reactions = ["❤️", "🔥", "😍", "👍", "👏", "🎉", "😂", "😮", "😢"] as const;
export type Reaction = (typeof reactions)[number];

export type Profile = {
  fullName: string;
  identityNumber: string;
  unit: string;
  roleTitle: string;
  phone: string;
  bio: string;
  avatar: string | null;
};

export type Comment = {
  id: string;
  postId: string;
  memberId: string;
  authorName: string;
  authorSubtitle: string;
  authorAvatar: string | null;
  isAdmin: boolean;
  mine: boolean;
  text: string;
  time: number;
  edited: boolean;
  editedAt?: number | null;
  pending?: boolean;
};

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
  editedAt?: number | null;
  counts: Partial<Record<Reaction, number>>;
  reaction: Reaction | null;
  saved: boolean;
  commentCount?: number;
  comments?: Comment[];
};

export type Feed = {
  channels: Channel[];
  posts: Post[];
  subscribed: boolean;
  nativeReady: boolean;
  isAdmin?: boolean;
  me?: { id: string; profile: Profile };
};

export type AdminChannel = {
  id: string;
  name: string;
  description: string;
  followers: number;
  postCount: number;
  createdAt?: number;
};

export type AdminPost = {
  id: string;
  channelId: string;
  channelName: string;
  title: string;
  text: string;
  image: string | null;
  important: boolean;
  broadcast: boolean;
  time: number;
  editedAt: number | null;
  readers: number;
  commentCount: number;
};

export type AdminMember = {
  id: string;
  email: string;
  fullName: string;
  identityNumber: string;
  unit: string;
  roleTitle: string;
  phone: string;
  bio: string;
  avatar: string | null;
  isAdmin: boolean;
  isSelf: boolean;
  devices: number;
};

export type AdminComment = {
  id: string;
  postId: string;
  postTitle: string;
  channelName: string;
  memberId: string;
  authorName: string;
  authorEmail: string;
  authorAvatar: string | null;
  text: string;
  time: number;
  edited: boolean;
};

export type AdminOverview = {
  stats: {
    posts: number;
    channels: number;
    members: number;
    admins: number;
    devices: number;
    pendingQueue: number;
    comments: number;
  };
  channels: AdminChannel[];
  posts: AdminPost[];
  members: AdminMember[];
  comments: AdminComment[];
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
