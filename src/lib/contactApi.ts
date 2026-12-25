export const MAX_ATTACHMENT_BYTES = 4 * 1024 * 1024; // 4 MB

export const ACCEPTED_ATTACHMENT_ACCEPT =
  '.pdf,.xls,.xlsx,.csv,.doc,.docx,.jpg,.jpeg,.png,.webp';

const ACCEPTED_ATTACHMENT_EXTENSIONS =
  /\.(pdf|xls|xlsx|csv|doc|docx|jpg|jpeg|png|webp)$/i;

const ACCEPTED_ATTACHMENT_MIME_TYPES = new Set([
  'application/pdf',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/csv',
  'application/csv',
  'text/plain',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

const REQUEST_TIMEOUT_MS = 30_000;

export interface ContactPayload {
  email: string;
  subject: string;
  message: string;
  honeypot: string;
  attachment: File | null;
}

interface ForminitResponse {
  success?: boolean;
  error?: string;
  code?: number;
  message?: string;
}

/**
 * Extracts a clean Forminit Form ID whether the env var holds a bare ID
 * (e.g. `abc123xyz`) or a full URL (`https://forminit.com/f/abc123xyz`).
 */
export function resolveForminitEndpoint(raw?: string): string | null {
  const input = (raw ?? import.meta.env.VITE_FORMINIT_FORM_ID ?? '').trim();
  if (!input) return null;

  let formId = input;
  const fMatch = input.match(/forminit\.com\/f\/([A-Za-z0-9_-]+)/i);
  const apiMatch = input.match(/api\.forminit\.com\/v1\/forms\/([A-Za-z0-9_-]+)/i);

  if (fMatch?.[1]) {
    formId = fMatch[1];
  } else if (apiMatch?.[1]) {
    formId = apiMatch[1];
  }

  // Allow safe URL-path identifier characters only
  if (!/^[A-Za-z0-9_-]+$/.test(formId)) {
    return null;
  }

  return `https://forminit.com/f/${formId}`;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function validateAttachmentFile(
  file: File,
  messages?: { typeError?: string; sizeError?: string }
): string | null {
  const hasValidExt = ACCEPTED_ATTACHMENT_EXTENSIONS.test(file.name);
  const rawMime = (file.type || '').toLowerCase();
  const hasAcceptableMime =
    !rawMime ||
    rawMime === 'application/octet-stream' ||
    ACCEPTED_ATTACHMENT_MIME_TYPES.has(rawMime);

  if (!hasValidExt || !hasAcceptableMime) {
    return (
      messages?.typeError ??
      'Accepted formats: PDF, Excel (.xlsx, .xls, .csv), Word (.doc, .docx), or image.'
    );
  }

  if (file.size === 0) {
    return 'The selected file is empty (0 bytes).';
  }

  if (file.size > MAX_ATTACHMENT_BYTES) {
    return (
      messages?.sizeError ??
      'File exceeds the 4 MB limit. Please attach a smaller file or email it directly.'
    );
  }

  return null;
}

function mapForminitError(data: ForminitResponse | null, status: number): string {
  const code = data?.error;
  if (code === 'FORM_NOT_FOUND') {
    return 'This Forminit form ID was not found. Check VITE_FORMINIT_FORM_ID or email us directly.';
  }
  if (code === 'MISSING_API_KEY') {
    return 'This Forminit form is set to Protected mode. Switch it to Public mode in your Forminit dashboard to accept browser submissions.';
  }
  if (code === 'FORM_DISABLED') {
    return 'This form is currently disabled in Forminit. Please re-enable it or email us directly.';
  }
  if (code === 'TOO_MANY_REQUESTS' || status === 429) {
    return 'Please wait a few seconds before sending another enquiry.';
  }
  if (code === 'FI_SCHEMA_FORMAT_EMAIL') {
    return 'Enter a valid email address like name@company.com.';
  }
  if (code === 'EMPTY_SUBMISSION') {
    return 'Please fill in all required fields before submitting.';
  }
  if (status === 413) {
    return 'The attached file exceeds the 4 MB upload limit. Please attach a smaller file or email it directly.';
  }

  const message = data?.message?.trim();
  if (message) return message;

  return 'We could not complete the transmission right now. Please try again or email us directly.';
}

/**
 * Direct zero-backend Forminit submission client.
 * Uses multipart/form-data with Forminit's fi-* block naming so text fields
 * and untouched binary file attachments upload cleanly from static hosting.
 */
export function submitContactEnquiry(
  payload: ContactPayload,
  onUploadProgress?: (percent: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const endpoint = resolveForminitEndpoint();
    if (!endpoint) {
      reject(
        new Error(
          'Form service is not configured yet. Set VITE_FORMINIT_FORM_ID in your environment or email your enquiry directly.'
        )
      );
      return;
    }

    const formData = new FormData();
    formData.append('fi-sender-email', payload.email.trim());
    formData.append('fi-text-subject', payload.subject.trim());
    formData.append('fi-text-message', payload.message.trim());

    if (payload.attachment) {
      formData.append('fi-file-attachment', payload.attachment, payload.attachment.name);
    }

    const xhr = new XMLHttpRequest();
    xhr.open('POST', endpoint, true);
    // Request JSON response; let the browser set multipart/form-data Content-Type + boundary automatically.
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.timeout = REQUEST_TIMEOUT_MS;

    if (payload.attachment && onUploadProgress) {
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && event.total > 0) {
          const pct = Math.min(95, Math.max(5, Math.round((event.loaded / event.total) * 95)));
          onUploadProgress(pct);
        }
      };

      xhr.upload.onload = () => {
        onUploadProgress(95);
      };
    }

    xhr.onload = () => {
      let data: ForminitResponse | null = null;
      try {
        data = JSON.parse(xhr.responseText || '') as ForminitResponse;
      } catch {
        data = null;
      }

      // Forminit may return HTTP 200 even on logical errors (e.g. FORM_NOT_FOUND),
      // so always verify `data.success === true`.
      if (xhr.status >= 200 && xhr.status < 300 && data?.success === true) {
        onUploadProgress?.(100);
        resolve();
        return;
      }

      reject(new Error(mapForminitError(data, xhr.status)));
    };

    xhr.ontimeout = () => {
      reject(
        new Error(
          'The request timed out before confirming delivery. Please try again or use the pre-filled email link below.'
        )
      );
    };

    xhr.onerror = () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        reject(new Error('You appear to be offline. Reconnect to the internet and try again.'));
        return;
      }

      reject(
        new Error(
          'Could not reach the form service. Please try again or use the pre-filled email link below.'
        )
      );
    };

    xhr.send(formData);
  });
}
