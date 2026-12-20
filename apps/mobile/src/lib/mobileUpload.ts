import { FlickFusionApiError } from '@flickfusion/api-client';
import type { ApiErrorResponse, ApiSuccessResponse, MediaItemDto } from '@flickfusion/shared-types';
import { mobileApiClient } from './api';
import { normalizeMobileVideoAsset } from './videoAsset';

function createVideoFormData(asset: { uri: string; name?: string | null; mimeType?: string | null }) {
  const normalized = normalizeMobileVideoAsset(asset);
  const formData = new FormData();
  formData.append('video', normalized as unknown as Blob);
  return formData;
}

function sendXhrUpload(
  url: string,
  token: string | null,
  formData: FormData,
  onProgress?: (percent: number) => void,
): Promise<{ status: number; bodyText: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.setRequestHeader('X-Client-Transport', 'bearer');
    if (token) {
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    }

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0 && onProgress) {
        onProgress(Math.min(99, Math.round((event.loaded / event.total) * 100)));
      }
    };

    xhr.onload = () => {
      resolve({ status: xhr.status, bodyText: xhr.responseText ?? '' });
    };

    xhr.onerror = () => {
      reject(
        new FlickFusionApiError(
          0,
          'NETWORK_ERROR',
          'Network upload failed. Make sure phone and laptop are on the same Wi-Fi and port 4000 is allowed.',
        ),
      );
    };

    xhr.ontimeout = () => {
      reject(new FlickFusionApiError(408, 'UPLOAD_TIMEOUT', 'Upload timed out.'));
    };

    xhr.send(formData);
  });
}

/** Uploads a mobile video with native XHR progress reporting and automatic 401 token refresh. */
export async function uploadMobileVideoWithProgress(
  asset: { uri: string; name?: string | null; mimeType?: string | null },
  onProgress?: (percent: number) => void,
): Promise<MediaItemDto> {
  const uploadUrl = `${mobileApiClient.getBaseUrl()}/media/upload`;
  let token = await mobileApiClient.getAccessToken();
  if (!token) {
    token = await mobileApiClient.refreshAccessToken();
  }

  let res = await sendXhrUpload(uploadUrl, token, createVideoFormData(asset), onProgress);

  if (res.status === 401) {
    const refreshed = await mobileApiClient.refreshAccessToken();
    if (refreshed) {
      res = await sendXhrUpload(uploadUrl, refreshed, createVideoFormData(asset), onProgress);
    }
  }

  let parsed: ApiSuccessResponse<{ media: MediaItemDto }> | ApiErrorResponse | null = null;
  if (res.bodyText) {
    try {
      parsed = JSON.parse(res.bodyText) as
        | ApiSuccessResponse<{ media: MediaItemDto }>
        | ApiErrorResponse;
    } catch {
      parsed = null;
    }
  }

  if (res.status < 200 || res.status >= 300 || !parsed || !parsed.success) {
    const errPayload = parsed && !parsed.success ? parsed.error : undefined;
    throw new FlickFusionApiError(
      res.status,
      errPayload?.code ?? 'UPLOAD_FAILED',
      errPayload?.message ?? `Upload failed (HTTP ${res.status || 'network error'})`,
      errPayload?.details,
    );
  }

  onProgress?.(100);
  return parsed.data.media;
}
