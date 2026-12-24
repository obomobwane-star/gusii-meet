import { getDownloadURL, ref, uploadBytesResumable } from 'firebase/storage';
import { storage } from '../firebase';

export const MAX_IMAGE_SOURCE_BYTES = 15 * 1024 * 1024; // 15 MB before compression
export const MAX_VIDEO_BYTES = 25 * 1024 * 1024; // 25 MB max video upload

export type MediaFolder = 'posts' | 'stories' | 'profiles';

export interface UploadedMediaResult {
  url: string;
  mediaType: 'photo' | 'video';
  sizeBytes: number;
  durationSec?: number;
}

/**
 * Resizes and compresses a gallery image file to JPEG in the browser so uploads
 * are fast, sharp, and lightweight on mobile data connections.
 */
export async function compressImageFile(
  file: File,
  maxDim = 1440,
  quality = 0.82
): Promise<Blob> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a valid image file from your gallery.');
  }
  if (file.size > MAX_IMAGE_SOURCE_BYTES) {
    throw new Error('Photo is too large (max 15 MB). Please choose a smaller image.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read the selected photo.'));
      el.src = objectUrl;
    });

    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
    const height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;

    ctx.drawImage(img, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', quality)
    );
    return blob || file;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Reads duration (in whole seconds) of a local video file before uploading.
 */
export function probeVideoDurationSec(file: File): Promise<number | undefined> {
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    const done = (val?: number) => {
      URL.revokeObjectURL(objectUrl);
      resolve(val);
    };
    video.onloadedmetadata = () => {
      if (Number.isFinite(video.duration) && video.duration > 0) {
        done(Math.min(600, Math.round(video.duration)));
      } else {
        done(undefined);
      }
    };
    video.onerror = () => done(undefined);
    video.src = objectUrl;
  });
}

function translateStorageError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code)
      : '';
  if (code === 'storage/unauthorized') {
    return 'Gallery upload was blocked by Firebase Storage permissions. Apply storage.rules in your Firebase Console to allow member uploads, or paste an https:// link.';
  }
  if (code === 'storage/bucket-not-found') {
    return 'Firebase Storage bucket is not initialized yet. Enable Storage in Firebase Console to upload directly from your gallery.';
  }
  if (code === 'storage/quota-exceeded') {
    return 'Storage quota has been reached. Try a smaller file or contact the admin.';
  }
  if (code === 'storage/canceled') {
    return 'Upload cancelled.';
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return 'Could not upload media from your gallery. Please try again.';
}

/**
 * Uploads a fresh photo or video picked from the user's gallery into Firebase Storage
 * under uploads/{uid}/{folder}/{timestamp}_{rand}.{ext} and returns its HTTPS download URL.
 */
export async function uploadMediaFile(options: {
  file: File;
  folder: MediaFolder;
  uid: string;
  onProgress?: (percent: number) => void;
}): Promise<UploadedMediaResult> {
  const { file, folder, uid, onProgress } = options;
  const isVideo = file.type.startsWith('video/');
  const isImage = file.type.startsWith('image/');

  if (!isVideo && !isImage) {
    throw new Error('Please choose a photo or video file from your gallery.');
  }

  let uploadBlob: Blob = file;
  let contentType = file.type;
  let ext = isVideo ? (file.name.split('.').pop()?.toLowerCase() || 'mp4') : 'jpg';
  if (!/^[a-z0-9]{2,5}$/.test(ext)) ext = isVideo ? 'mp4' : 'jpg';

  let durationSec: number | undefined;
  if (isVideo) {
    if (file.size > MAX_VIDEO_BYTES) {
      throw new Error('Video must be 25 MB or smaller. Trim it in your gallery and try again.');
    }
    durationSec = await probeVideoDurationSec(file);
  } else {
    uploadBlob = await compressImageFile(file);
    contentType = 'image/jpeg';
    ext = 'jpg';
  }

  const safeFolder = folder.replace(/[^a-z0-9_-]/gi, '');
  const objectPath = `uploads/${uid}/${safeFolder}/${Date.now()}_${Math.random()
    .toString(36)
    .slice(2, 8)}.${ext}`;
  const storageRef = ref(storage, objectPath);

  try {
    const task = uploadBytesResumable(storageRef, uploadBlob, {
      contentType,
      cacheControl: 'public, max-age=31536000',
    });

    const url = await new Promise<string>((resolve, reject) => {
      task.on(
        'state_changed',
        (snapshot) => {
          if (onProgress && snapshot.totalBytes > 0) {
            const pct = Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100);
            onProgress(pct);
          }
        },
        (error) => reject(error),
        async () => {
          try {
            const downloadUrl = await getDownloadURL(task.snapshot.ref);
            resolve(downloadUrl);
          } catch (e) {
            reject(e);
          }
        }
      );
    });

    return {
      url,
      mediaType: isVideo ? 'video' : 'photo',
      sizeBytes: uploadBlob.size,
      ...(durationSec !== undefined ? { durationSec } : {}),
    };
  } catch (err) {
    throw new Error(translateStorageError(err));
  }
}
