export type YouTubePrivacyStatus = 'private' | 'unlisted' | 'public';

export interface YouTubeUploadMetadata {
  title: string;
  description: string;
  privacyStatus: YouTubePrivacyStatus;
  tags?: string[];
}

export interface YouTubeUploadProgress {
  loadedBytes: number;
  totalBytes: number;
  percentage: number;
  stage: 'initializing' | 'uploading' | 'processing';
}

export interface YouTubeUploadResult {
  videoId: string;
  watchUrl: string;
  studioUrl: string;
}

interface GoogleTokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

interface GoogleTokenClient {
  requestAccessToken: (overrideConfig?: { prompt?: string }) => void;
}

interface GoogleAccountsOAuth2 {
  initTokenClient: (config: {
    client_id: string;
    scope: string;
    callback: (response: GoogleTokenResponse) => void;
    error_callback?: (error: { type?: string; message?: string }) => void;
  }) => GoogleTokenClient;
  revoke: (token: string, done?: () => void) => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: GoogleAccountsOAuth2;
      };
    };
  }
}

// Least-privilege scope: ONLY allows uploading videos, cannot read/modify/delete existing channel data.
const YOUTUBE_UPLOAD_SCOPE = 'https://www.googleapis.com/auth/youtube.upload';
const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
const UPLOAD_CHUNK_SIZE = 4 * 1024 * 1024; // 4 MiB (multiple of 256 KiB required by YouTube resumable upload)

// Keep OAuth access token strictly in memory (never localStorage/sessionStorage/IndexedDB)
let memoryAccessToken: string | null = null;
let memoryTokenExpiresAt = 0;
let gisLoadPromise: Promise<void> | null = null;

export function getConfiguredGoogleClientId(): string {
  const envVal = (import.meta as unknown as { env?: Record<string, string | undefined> }).env
    ?.VITE_GOOGLE_CLIENT_ID;
  return (envVal || '').trim();
}

export function hasValidYouTubeToken(): boolean {
  return Boolean(memoryAccessToken && Date.now() < memoryTokenExpiresAt - 30_000);
}

export function getValidYouTubeToken(): string | null {
  return hasValidYouTubeToken() ? memoryAccessToken : null;
}

export function revokeYouTubeToken(): void {
  const token = memoryAccessToken;
  memoryAccessToken = null;
  memoryTokenExpiresAt = 0;
  if (token && window.google?.accounts?.oauth2?.revoke) {
    try {
      window.google.accounts.oauth2.revoke(token);
    } catch {
      // Ignore revoke errors
    }
  }
}

export function loadGoogleIdentityScript(): Promise<void> {
  if (window.google?.accounts?.oauth2) {
    return Promise.resolve();
  }
  if (gisLoadPromise) {
    return gisLoadPromise;
  }

  gisLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector(`script[src="${GIS_SCRIPT_URL}"]`) as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Failed to load Google Sign-In script.')), {
        once: true,
      });
      return;
    }

    const script = document.createElement('script');
    script.src = GIS_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisLoadPromise = null;
      reject(new Error('Failed to load Google Identity Services. Check your network or ad-blocker.'));
    };
    document.head.appendChild(script);
  });

  return gisLoadPromise;
}

export async function requestYouTubeUploadToken(clientId: string): Promise<string> {
  const trimmedId = clientId.trim();
  if (!trimmedId) {
    throw new Error('A Google OAuth Client ID is required to sign in with YouTube.');
  }

  await loadGoogleIdentityScript();
  const oauth2 = window.google?.accounts?.oauth2;
  if (!oauth2) {
    throw new Error('Google OAuth client is unavailable.');
  }

  return new Promise<string>((resolve, reject) => {
    const tokenClient = oauth2.initTokenClient({
      client_id: trimmedId,
      scope: YOUTUBE_UPLOAD_SCOPE,
      callback: (response) => {
        if (response.error || !response.access_token) {
          reject(new Error(response.error_description || response.error || 'Google authorization was cancelled.'));
          return;
        }
        const expiresInMs = (response.expires_in || 3600) * 1000;
        memoryAccessToken = response.access_token;
        memoryTokenExpiresAt = Date.now() + expiresInMs;
        resolve(response.access_token);
      },
      error_callback: (err) => {
        reject(new Error(err?.message || 'Google sign-in popup was closed or blocked.'));
      },
    });

    tokenClient.requestAccessToken({ prompt: hasValidYouTubeToken() ? '' : 'consent' });
  });
}

function sanitizeMetadata(meta: YouTubeUploadMetadata) {
  const title = (meta.title || 'Screen Recording').trim().slice(0, 100) || 'Screen Recording';
  const description = (meta.description || '').trim().slice(0, 5000);
  const privacyStatus: YouTubePrivacyStatus =
    meta.privacyStatus === 'public' || meta.privacyStatus === 'unlisted' ? meta.privacyStatus : 'private';
  const tags = (meta.tags || [])
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 20);

  return {
    snippet: {
      title,
      description,
      ...(tags.length > 0 ? { tags } : {}),
    },
    status: {
      privacyStatus,
      selfDeclaredMadeForKids: false,
    },
  };
}

/**
 * Uploads a recorded video Blob directly from the browser to YouTube using
 * the YouTube Data API v3 chunked resumable upload protocol.
 */
export async function uploadVideoToYouTube(params: {
  blob: Blob;
  metadata: YouTubeUploadMetadata;
  accessToken: string;
  onProgress?: (progress: YouTubeUploadProgress) => void;
  signal?: AbortSignal;
}): Promise<YouTubeUploadResult> {
  const { blob, metadata, accessToken, onProgress, signal } = params;
  const totalBytes = blob.size;
  if (totalBytes <= 0) {
    throw new Error('Cannot upload an empty video file.');
  }

  const contentType = blob.type || 'video/webm';
  const bodyPayload = sanitizeMetadata(metadata);

  onProgress?.({
    loadedBytes: 0,
    totalBytes,
    percentage: 0,
    stage: 'initializing',
  });

  // Step 1: Initiate resumable upload session
  const initRes = await fetch(
    'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Length': String(totalBytes),
        'X-Upload-Content-Type': contentType,
      },
      body: JSON.stringify(bodyPayload),
      signal,
    }
  );

  if (!initRes.ok) {
    if (initRes.status === 401) {
      revokeYouTubeToken();
      throw new Error('YouTube authorization expired. Please sign in again.');
    }
    let msg = `YouTube upload initialization failed (${initRes.status})`;
    try {
      const errJson = await initRes.json();
      if (errJson?.error?.message) {
        msg = errJson.error.message;
      }
    } catch {
      // ignore parse error
    }
    throw new Error(msg);
  }

  const uploadUrl = initRes.headers.get('Location');
  if (!uploadUrl) {
    throw new Error('YouTube did not return a resumable upload URL.');
  }

  // Step 2: Stream video in 4 MiB chunks with Content-Range
  let offset = 0;
  let finalResponseData: { id?: string } | null = null;

  while (offset < totalBytes) {
    if (signal?.aborted) {
      throw new DOMException('Upload cancelled by user', 'AbortError');
    }

    const end = Math.min(offset + UPLOAD_CHUNK_SIZE, totalBytes);
    const chunk = blob.slice(offset, end, contentType);

    const chunkRes = await fetch(uploadUrl, {
      method: 'PUT',
      headers: {
        'Content-Type': contentType,
        'Content-Range': `bytes ${offset}-${end - 1}/${totalBytes}`,
      },
      body: chunk,
      signal,
    });

    if (chunkRes.status === 308) {
      // Chunk accepted, advance offset
      const rangeHeader = chunkRes.headers.get('Range');
      if (rangeHeader) {
        const match = rangeHeader.match(/bytes=0-(\d+)/);
        if (match) {
          offset = parseInt(match[1], 10) + 1;
        } else {
          offset = end;
        }
      } else {
        offset = end;
      }

      onProgress?.({
        loadedBytes: offset,
        totalBytes,
        percentage: Math.min(99, Math.round((offset / totalBytes) * 100)),
        stage: 'uploading',
      });
      continue;
    }

    if (chunkRes.ok) {
      finalResponseData = await chunkRes.json();
      offset = totalBytes;
      onProgress?.({
        loadedBytes: totalBytes,
        totalBytes,
        percentage: 100,
        stage: 'processing',
      });
      break;
    }

    if (chunkRes.status === 401) {
      revokeYouTubeToken();
      throw new Error('YouTube authorization expired during upload. Please sign in again.');
    }

    let errMsg = `YouTube upload failed (${chunkRes.status})`;
    try {
      const errJson = await chunkRes.json();
      if (errJson?.error?.message) {
        errMsg = errJson.error.message;
      }
    } catch {
      // ignore parse error
    }
    throw new Error(errMsg);
  }

  const videoId = finalResponseData?.id;
  if (!videoId) {
    throw new Error('Upload completed, but YouTube did not return a video ID.');
  }

  return {
    videoId,
    watchUrl: `https://www.youtube.com/watch?v=${videoId}`,
    studioUrl: `https://studio.youtube.com/video/${videoId}/edit`,
  };
}
