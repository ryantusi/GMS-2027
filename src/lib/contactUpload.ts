export const MAX_FORM_ATTACHMENT_BYTES = 4 * 1024 * 1024; // 4 MB safe envelope for FormSubmit
export const MAX_RAW_IMAGE_BYTES = 25 * 1024 * 1024; // Allow up to 25 MB raw images before client optimization

export const ACCEPTED_ATTACHMENT_MIME_TYPES = [
  'application/pdf',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/csv',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export const ACCEPTED_ATTACHMENT_EXTENSIONS =
  /\.(pdf|xls|xlsx|csv|doc|docx|jpg|jpeg|png|webp)$/i;

const IMAGE_MIME_OR_EXT = /^image\/(jpeg|jpg|png|webp)$|\.(jpg|jpeg|png|webp)$/i;
const IMAGE_OPTIMIZE_TRIGGER_BYTES = 500 * 1024; // 500 KB
const MAX_IMAGE_EDGE_PX = 1920;
const FALLBACK_IMAGE_EDGE_PX = 1440;
const REQUEST_TIMEOUT_ATTACHMENT_MS = 60_000;
const REQUEST_TIMEOUT_TEXT_MS = 55_000;

export interface PreparedAttachment {
  file: File;
  originalSize: number;
  optimized: boolean;
}

export function isFormSubmitEndpoint(url: string): boolean {
  return /formsubmit\.co/i.test(url);
}

export function isWeb3FormsEndpoint(url: string): boolean {
  return /web3forms\.com/i.test(url);
}

export function resolveSubmitEndpoints(configuredEndpoint: string): {
  jsonEndpoint: string;
  uploadEndpoint: string;
  isFormSubmit: boolean;
} {
  const clean = configuredEndpoint.trim();
  const isFormSubmit = isFormSubmitEndpoint(clean);
  if (!isFormSubmit) {
    return {
      jsonEndpoint: clean,
      uploadEndpoint: clean,
      isFormSubmit: false,
    };
  }

  const ajaxUrl = /\/ajax\//i.test(clean)
    ? clean
    : clean.replace(/^(https?:\/\/[^/]+\/)/i, '$1ajax/');
  const standardUrl = clean.replace(/\/ajax\//i, '/');

  return {
    jsonEndpoint: ajaxUrl,
    uploadEndpoint: standardUrl,
    isFormSubmit: true,
  };
}

export function isImageFile(file: File): boolean {
  return IMAGE_MIME_OR_EXT.test(file.type) || IMAGE_MIME_OR_EXT.test(file.name);
}

export function isAcceptedAttachment(file: File): boolean {
  return (
    (ACCEPTED_ATTACHMENT_MIME_TYPES as readonly string[]).includes(file.type) ||
    ACCEPTED_ATTACHMENT_EXTENSIONS.test(file.name)
  );
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function readFileWithProgress(
  file: File,
  onProgress: (percent: number) => void,
  signal?: AbortSignal
): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }

    const reader = new FileReader();

    const handleAbort = () => {
      try {
        reader.abort();
      } catch {
        // Ignore abort errors on inactive reader
      }
      reject(new DOMException('Aborted', 'AbortError'));
    };

    signal?.addEventListener('abort', handleAbort, { once: true });

    reader.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
      }
    };

    reader.onload = () => {
      signal?.removeEventListener('abort', handleAbort);
      if (reader.result instanceof ArrayBuffer) {
        onProgress(100);
        resolve(reader.result);
      } else {
        reject(new Error('Could not read the selected file.'));
      }
    };

    reader.onerror = () => {
      signal?.removeEventListener('abort', handleAbort);
      reject(new Error('Could not read the selected file.'));
    };

    reader.readAsArrayBuffer(file);
  });
}

function loadImageFromBlob(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(blob);
    const img = new Image();

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Failed to decode image for optimization.'));
    };

    img.src = objectUrl;
  });
}

function canvasHasTransparency(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number
): boolean {
  try {
    const sampleW = Math.min(width, 96);
    const sampleH = Math.min(height, 96);
    const data = ctx.getImageData(0, 0, sampleW, sampleH).data;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] < 252) return true;
    }
    return false;
  } catch {
    return false;
  }
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality?: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

function swapFileExtension(filename: string, ext: string): string {
  const cleanBase = filename.replace(/\.[^.]+$/, '');
  return `${cleanBase}.${ext}`;
}

async function optimizeImageFile(
  file: File,
  buffer: ArrayBuffer,
  onProgress: (percent: number) => void,
  signal?: AbortSignal
): Promise<PreparedAttachment> {
  const sourceBlob = new Blob([buffer], { type: file.type || 'image/png' });
  const img = await loadImageFromBlob(sourceBlob);

  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  onProgress(65);

  const naturalW = img.naturalWidth || img.width;
  const naturalH = img.naturalHeight || img.height;
  const longestEdge = Math.max(naturalW, naturalH);

  const needsResize = longestEdge > MAX_IMAGE_EDGE_PX;
  const needsCompress = file.size > IMAGE_OPTIMIZE_TRIGGER_BYTES;

  if (!needsResize && !needsCompress) {
    onProgress(100);
    return {
      file,
      originalSize: file.size,
      optimized: false,
    };
  }

  const renderPass = async (
    targetMaxEdge: number,
    mimeType: string,
    quality?: number
  ): Promise<Blob | null> => {
    const scale =
      longestEdge > targetMaxEdge ? targetMaxEdge / longestEdge : 1;
    const width = Math.max(1, Math.round(naturalW * scale));
    const height = Math.max(1, Math.round(naturalH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    if (mimeType === 'image/jpeg') {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, width, height);
    }

    ctx.drawImage(img, 0, 0, width, height);
    return canvasToBlob(canvas, mimeType, quality);
  };

  const probeCanvas = document.createElement('canvas');
  const probeScale = Math.min(1, 96 / Math.max(1, longestEdge));
  probeCanvas.width = Math.max(1, Math.round(naturalW * probeScale));
  probeCanvas.height = Math.max(1, Math.round(naturalH * probeScale));
  const probeCtx = probeCanvas.getContext('2d');
  let hasAlpha = false;
  if (probeCtx) {
    probeCtx.drawImage(img, 0, 0, probeCanvas.width, probeCanvas.height);
    hasAlpha = canvasHasTransparency(
      probeCtx,
      probeCanvas.width,
      probeCanvas.height
    );
  }

  onProgress(78);

  let bestBlob: Blob | null = null;
  let targetMime = 'image/jpeg';
  let targetExt = 'jpg';

  if (hasAlpha) {
    const pngBlob = await renderPass(FALLBACK_IMAGE_EDGE_PX, 'image/png');
    if (pngBlob && pngBlob.size <= 1.8 * 1024 * 1024) {
      bestBlob = pngBlob;
      targetMime = 'image/png';
      targetExt = 'png';
    } else {
      const webpBlob = await renderPass(
        FALLBACK_IMAGE_EDGE_PX,
        'image/webp',
        0.84
      );
      if (webpBlob && (!pngBlob || webpBlob.size < pngBlob.size)) {
        bestBlob = webpBlob;
        targetMime = 'image/webp';
        targetExt = 'webp';
      } else {
        bestBlob = pngBlob;
        targetMime = 'image/png';
        targetExt = 'png';
      }
    }
  } else {
    let jpegBlob = await renderPass(MAX_IMAGE_EDGE_PX, 'image/jpeg', 0.84);
    if (jpegBlob && jpegBlob.size > 1.2 * 1024 * 1024) {
      const tighter = await renderPass(
        FALLBACK_IMAGE_EDGE_PX,
        'image/jpeg',
        0.74
      );
      if (tighter && tighter.size < jpegBlob.size) {
        jpegBlob = tighter;
      }
    }
    bestBlob = jpegBlob;
    targetMime = 'image/jpeg';
    targetExt = 'jpg';
  }

  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  onProgress(95);

  if (bestBlob && bestBlob.size < file.size * 0.92) {
    const optimizedFile = new File(
      [bestBlob],
      swapFileExtension(file.name, targetExt),
      {
        type: targetMime,
        lastModified: file.lastModified,
      }
    );
    onProgress(100);
    return {
      file: optimizedFile,
      originalSize: file.size,
      optimized: true,
    };
  }

  onProgress(100);
  return {
    file,
    originalSize: file.size,
    optimized: false,
  };
}

/**
 * Stages a selected file with live preparation progress (`0 -> 100`),
 * validating readability and automatically optimizing oversized images.
 */
export async function prepareAttachmentFile(
  file: File,
  onProgress: (percent: number) => void,
  signal?: AbortSignal
): Promise<PreparedAttachment> {
  if (file.size === 0) {
    throw new Error('The selected file is empty (0 bytes).');
  }

  const image = isImageFile(file);
  if (!image && file.size > MAX_FORM_ATTACHMENT_BYTES) {
    throw new Error(
      `Document exceeds the 4 MB safe upload limit (${formatFileSize(file.size)}). Please attach a smaller file or email it directly.`
    );
  }

  if (image && file.size > MAX_RAW_IMAGE_BYTES) {
    throw new Error(
      `Image exceeds the 25 MB browser processing limit (${formatFileSize(file.size)}).`
    );
  }

  onProgress(8);

  const buffer = await readFileWithProgress(
    file,
    (readPct) => {
      const mapped = image
        ? 8 + Math.round(readPct * 0.47)
        : 8 + Math.round(readPct * 0.92);
      onProgress(Math.min(image ? 55 : 100, mapped));
    },
    signal
  );

  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  let prepared: PreparedAttachment;
  if (image) {
    prepared = await optimizeImageFile(file, buffer, onProgress, signal);
  } else {
    onProgress(100);
    prepared = {
      file,
      originalSize: file.size,
      optimized: false,
    };
  }

  if (prepared.file.size > MAX_FORM_ATTACHMENT_BYTES) {
    throw new Error(
      `Attachment is still ${formatFileSize(prepared.file.size)} after optimization, which exceeds the 4 MB relay limit. Please attach a smaller file or email it directly.`
    );
  }

  return prepared;
}

interface ProviderJsonResponse {
  success?: boolean | string;
  ok?: boolean;
  status?: string;
  code?: number;
  message?: string;
  error?: string;
  errors?: Array<{ message?: string }>;
}

function parseProviderJsonResult(
  status: number,
  rawText: string
): { ok: boolean; errorReason: string | null } {
  let result: ProviderJsonResponse | null = null;
  try {
    result = JSON.parse(rawText) as ProviderJsonResponse;
  } catch {
    result = null;
  }

  if (!result) {
    if (status >= 200 && status < 300) {
      return { ok: true, errorReason: null };
    }
    return {
      ok: false,
      errorReason: `The mail relay returned HTTP ${status}. Please retry or use the pre-filled email button below.`,
    };
  }

  const explicitFalse =
    result.success === false ||
    result.success === 'false' ||
    result.ok === false ||
    result.status === 'error';

  const explicitTrue =
    result.success === true ||
    result.success === 'true' ||
    result.ok === true ||
    result.status === 'success' ||
    result.code === 200;

  if (status >= 200 && status < 300 && !explicitFalse && (explicitTrue || !result.error)) {
    return { ok: true, errorReason: null };
  }

  const msg =
    result.message?.trim() ||
    result.error?.trim() ||
    result.errors?.map((e) => e.message).filter(Boolean).join(', ') ||
    '';

  if (/activation|activate/i.test(msg)) {
    return {
      ok: false,
      errorReason:
        'This form endpoint needs its one-time email activation link confirmed in the recipient inbox.',
    };
  }

  return {
    ok: false,
    errorReason:
      msg ||
      `The mail relay rejected the request (HTTP ${status}). Please use the pre-filled email button below.`,
  };
}

function classifyFormSubmitResponseFailure(
  status: number,
  bodyText: string,
  responseUrl = '',
  endpoint = ''
): string | null {
  const trimmed = bodyText.trim();

  // Handle JSON responses if a provider (Formspree, Formcarry, Web3Forms, etc.) returns JSON
  if (trimmed.startsWith('{')) {
    const parsed = parseProviderJsonResult(status, trimmed);
    return parsed.ok ? null : parsed.errorReason;
  }

  if (/captcha/i.test(responseUrl)) {
    return 'Spam verification blocked this attachment upload. Please use the pre-filled email button below.';
  }

  if (status === 413 || /payload too large|entity too large|file.*too large/i.test(bodyText)) {
    return 'The attachment exceeds the mail relay size limit (4 MB). Please send a smaller file or use the email button below.';
  }

  if (status === 429 || /too many requests|rate limit/i.test(bodyText)) {
    return 'The form relay is temporarily rate-limiting submissions. Please wait a minute and retry.';
  }

  if (status >= 500) {
    const relayName = isFormSubmitEndpoint(endpoint)
      ? 'The external FormSubmit mail relay'
      : 'The mail relay';
    return `${relayName} is currently experiencing server errors (HTTP ${status}). Please send via your email app below.`;
  }

  if (/needs activation|activate form|check your email/i.test(bodyText)) {
    return 'This form endpoint still needs its one-time email activation link confirmed in the recipient inbox.';
  }

  if (/captcha|recaptcha|verify you are human/i.test(bodyText)) {
    return 'Spam verification blocked this upload. Please use the pre-filled email button below.';
  }

  if (/unable to submit|make sure.*web server|forbidden|blocked/i.test(bodyText)) {
    return 'The form relay rejected this request. Please send your enquiry via the email button below.';
  }

  if (status < 200 || status >= 300) {
    return `Delivery failed with server status ${status}. Please use the pre-filled email button below.`;
  }

  return null;
}

export function uploadEnquiryWithAttachment(
  endpoint: string,
  formData: FormData,
  onUploadProgress: (percent: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', endpoint, true);
    if (!isFormSubmitEndpoint(endpoint)) {
      xhr.setRequestHeader('Accept', 'application/json');
    }
    xhr.timeout = REQUEST_TIMEOUT_ATTACHMENT_MS;

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        const pct = Math.min(95, Math.max(5, Math.round((event.loaded / event.total) * 95)));
        onUploadProgress(pct);
      }
    };

    xhr.upload.onload = () => {
      onUploadProgress(95);
    };

    xhr.onload = () => {
      const bodyText = xhr.responseText || '';
      const errorReason = classifyFormSubmitResponseFailure(
        xhr.status,
        bodyText,
        xhr.responseURL || '',
        endpoint
      );
      if (errorReason) {
        reject(new Error(errorReason));
        return;
      }

      onUploadProgress(100);
      resolve();
    };

    xhr.ontimeout = () => {
      const relayName = isFormSubmitEndpoint(endpoint)
        ? 'The external FormSubmit mail relay'
        : 'The mail relay';
      reject(
        new Error(
          `${relayName} timed out before confirming delivery. Please use the pre-filled email button below to send right away.`
        )
      );
    };

    xhr.onerror = () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        reject(new Error('You appear to be offline. Check your connection and try again.'));
        return;
      }

      const relayName = isFormSubmitEndpoint(endpoint)
        ? 'The external FormSubmit mail relay'
        : 'The mail relay';
      reject(
        new Error(
          `${relayName} did not respond (server outage or blocked request). Please send via the pre-filled email button below.`
        )
      );
    };

    xhr.send(formData);
  });
}

export async function submitTextEnquiry(
  jsonEndpoint: string,
  formData: FormData
): Promise<void> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_TEXT_MS);

  try {
    const response = await fetch(jsonEndpoint, {
      method: 'POST',
      body: formData,
      headers: {
        Accept: 'application/json',
      },
      signal: controller.signal,
    });

    const rawText = await response.text().catch(() => '');
    const errorReason = classifyFormSubmitResponseFailure(
      response.status,
      rawText,
      response.url || '',
      jsonEndpoint
    );

    if (errorReason) {
      throw new Error(errorReason);
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      const relayName = isFormSubmitEndpoint(jsonEndpoint)
        ? 'The external FormSubmit mail relay'
        : 'The mail relay';
      throw new Error(
        `${relayName} timed out after 55 seconds without responding. Please use the pre-filled email button below.`
      );
    }
    throw err;
  } finally {
    window.clearTimeout(timeoutId);
  }
}

