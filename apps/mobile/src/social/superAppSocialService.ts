/**
 * Phase 5 Super-App Social Service:
 * - Hala Stage Reels (`reels/{reelId}`, atomic like toggle, comments, publish & delete matching `firestore.rules`)
 * - Saudi & Global Communities (`groups`, `communityPosts`, event RSVP `ownList('going')`)
 * - Public Channels (`channels/{id}`, `channels/{id}/subscribers/{uid}`)
 */

export interface SpotlightReelItem {
  id: string;
  authorId: string;
  authorName?: string;
  authorAvatar?: string | null;
  videoUrl: string;
  thumbnailUrl: string;
  caption: string;
  likesCount: number;
  commentsCount: number;
  likedByMe?: boolean;
  createdAtMs?: number;
}

export interface ReelCommentItem {
  id: string;
  authorId: string;
  authorName: string;
  text: string;
  createdAtMs: number;
}

export interface CommunityGroupItem {
  id: string;
  name: string;
  description: string;
  coverUrl: string;
  isPublic: boolean;
  memberCount: number;
  location?: { lat: number; lng: number; locationName?: string } | null;
}

export interface CommunityPostItem {
  id: string;
  authorId: string;
  authorName: string;
  groupId: string;
  groupName: string;
  postType?: 'post' | 'event';
  eventDate?: string | null;
  going: string[];
  text: string;
  imageUrl: string;
  likesCount: number;
  commentsCount: number;
  location?: { lat: number; lng: number; locationName?: string } | null;
}

export interface PublicChannelItem {
  id: string;
  name: string;
  description: string;
  subscriberCount: number;
  subscribedByMe?: boolean;
}

export interface SuperAppSocialAdapter {
  listReels(uid: string, limit: number): Promise<SpotlightReelItem[]>;
  toggleReelLike(
    reelId: string,
    uid: string,
    currentlyLiked: boolean,
    currentLikesCount: number
  ): Promise<number>;
  listReelComments?(reelId: string, limit: number): Promise<ReelCommentItem[]>;
  addReelComment?(params: {
    reelId: string;
    authorId: string;
    authorName: string;
    text: string;
  }): Promise<{ comment: ReelCommentItem; commentsCount: number }>;
  deleteReelComment?(params: {
    reelId: string;
    commentId: string;
  }): Promise<number>;
  publishReel?(params: {
    authorId: string;
    authorName: string;
    localVideoUri: string;
    caption: string;
    onProgress?: (pct: number) => void;
  }): Promise<SpotlightReelItem>;
  deleteReel?(reelId: string): Promise<void>;
  listPublicCommunities(limit: number): Promise<CommunityGroupItem[]>;
  listPublicCommunityPosts(limit: number): Promise<CommunityPostItem[]>;
  toggleEventRsvp(postId: string, uid: string, currentGoing: readonly string[]): Promise<string[]>;
  listPublicChannels(uid: string, limit: number): Promise<PublicChannelItem[]>;
  subscribeToChannel(channelId: string, uid: string, userName: string): Promise<void>;
}

export class SuperAppSocialService {
  private readonly adapter: SuperAppSocialAdapter;

  constructor(adapter: SuperAppSocialAdapter) {
    this.adapter = adapter;
  }

  async fetchReels(uid: string, limit = 30): Promise<SpotlightReelItem[]> {
    // firestore.rules caps reels list queries at 50
    const safeLimit = Math.max(1, Math.min(50, Math.round(limit)));
    return this.adapter.listReels(uid, safeLimit);
  }

  async toggleReelLike(
    reelId: string,
    uid: string,
    currentlyLiked: boolean,
    currentLikesCount: number
  ): Promise<{ liked: boolean; likesCount: number }> {
    const nextCount = await this.adapter.toggleReelLike(
      reelId,
      uid,
      currentlyLiked,
      Math.max(0, currentLikesCount)
    );
    return {
      liked: !currentlyLiked,
      likesCount: nextCount,
    };
  }

  async fetchReelComments(reelId: string, limit = 40): Promise<ReelCommentItem[]> {
    if (!this.adapter.listReelComments) return [];
    const safeLimit = Math.max(1, Math.min(50, Math.round(limit)));
    return this.adapter.listReelComments(reelId, safeLimit);
  }

  async postReelComment(params: {
    reelId: string;
    authorId: string;
    authorName: string;
    text: string;
  }): Promise<{ comment: ReelCommentItem; commentsCount: number } | null> {
    const cleanText = params.text.trim().slice(0, 1000);
    if (!cleanText || !this.adapter.addReelComment) return null;
    return this.adapter.addReelComment({
      reelId: params.reelId,
      authorId: params.authorId,
      authorName: (params.authorName || 'Hala User').trim().slice(0, 100) || 'Hala User',
      text: cleanText,
    });
  }

  async removeReelComment(reelId: string, commentId: string): Promise<number | null> {
    if (!this.adapter.deleteReelComment) return null;
    return this.adapter.deleteReelComment({ reelId, commentId });
  }

  async publishReel(params: {
    authorId: string;
    authorName: string;
    localVideoUri: string;
    caption: string;
    onProgress?: (pct: number) => void;
  }): Promise<SpotlightReelItem> {
    if (!this.adapter.publishReel) {
      throw new Error('Publishing reels is currently unavailable.');
    }
    return this.adapter.publishReel({
      ...params,
      caption: params.caption.trim().slice(0, 2000),
    });
  }

  async removeReel(reelId: string): Promise<void> {
    if (!this.adapter.deleteReel) return;
    await this.adapter.deleteReel(reelId);
  }

  async fetchPublicCommunities(limit = 30): Promise<CommunityGroupItem[]> {
    const safeLimit = Math.max(1, Math.min(50, Math.round(limit)));
    return this.adapter.listPublicCommunities(safeLimit);
  }

  async fetchCommunityPosts(limit = 25): Promise<CommunityPostItem[]> {
    // firestore.rules caps communityPosts list queries at 30
    const safeLimit = Math.max(1, Math.min(30, Math.round(limit)));
    return this.adapter.listPublicCommunityPosts(safeLimit);
  }

  async toggleEventRsvp(
    postId: string,
    uid: string,
    currentGoing: readonly string[]
  ): Promise<string[]> {
    return this.adapter.toggleEventRsvp(postId, uid, currentGoing);
  }

  async fetchPublicChannels(uid: string, limit = 30): Promise<PublicChannelItem[]> {
    const safeLimit = Math.max(1, Math.min(50, Math.round(limit)));
    return this.adapter.listPublicChannels(uid, safeLimit);
  }

  async subscribeChannel(channelId: string, uid: string, userName: string): Promise<void> {
    await this.adapter.subscribeToChannel(channelId, uid, userName.slice(0, 100));
  }
}
