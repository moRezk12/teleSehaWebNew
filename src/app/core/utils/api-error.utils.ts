import { HttpErrorResponse } from '@angular/common/http';
import { IApiResponse } from '../models/api-response';

export interface ParsedApiError {
  /** Primary user-facing message (from `errors[].message` or top-level `message`). */
  message: string | null;
  /** Deduplicated list of user-facing messages extracted from the response. */
  messages: string[];
  /** Field-keyed messages (e.g. for Reactive Forms `serverError` binding). */
  fieldErrors: Record<string, string>;
  /** Machine error codes extracted from `errors[].code`. */
  codes: string[];
  /** Backend correlation / trace identifier when present. */
  traceId: string | null;
  /** Parsed object payload when available. */
  raw: (IApiResponse & Record<string, any>) | null;
}

const GLOBAL_ERROR_HANDLED_KEY = '__globalErrorHandled';

/** Marks an error object as already surfaced by the global HTTP error interceptor. */
export function markErrorAsHandled(error: unknown): void {
  if (error && typeof error === 'object') {
    try {
      Object.defineProperty(error, GLOBAL_ERROR_HANDLED_KEY, {
        value: true,
        configurable: true,
        enumerable: false,
      });
    } catch {
      (error as Record<string, unknown>)[GLOBAL_ERROR_HANDLED_KEY] = true;
    }
  }
}

/** Returns true if the global HTTP error interceptor already handled/displayed this error. */
export function isErrorAlreadyHandled(error: unknown): boolean {
  return Boolean(
    error &&
      typeof error === 'object' &&
      (error as Record<string, unknown>)[GLOBAL_ERROR_HANDLED_KEY],
  );
}

/**
 * Checks whether an HTTP 2xx response body actually represents a unified API failure
 * (`{ success: false, message, errors, traceId }`), including when returned as a JSON string.
 */
export function extractUnsuccessfulResponseBody(
  body: unknown,
): (IApiResponse & Record<string, any>) | null {
  const parsed = tryParseJsonObject(body);
  if (parsed && parsed['success'] === false) {
    return parsed as IApiResponse & Record<string, any>;
  }
  return null;
}

/**
 * Identifies public authentication endpoints where a 401 response indicates invalid
 * credentials/OTP rather than an expired session token.
 */
export function isPublicAuthUrl(url: string): boolean {
  if (!url) return false;
  const normalized = url.toLowerCase();
  if (!normalized.includes('/api/authentication/')) return false;
  if (
    normalized.includes('/change-mobile-number') ||
    normalized.includes('/refresh-login')
  ) {
    return false;
  }
  return (
    normalized.includes('/login') ||
    normalized.includes('/is-mobile-registered') ||
    normalized.includes('/resend-otp') ||
    normalized.includes('/forgot-password') ||
    normalized.includes('/otp-confirm') ||
    normalized.includes('/create-password')
  );
}

/** Filters informational "no data / no appointments" messages that shouldn't trigger error toasts. */
export function isSilentNoDataMessage(msg: string): boolean {
  const normalized = msg.trim().toLowerCase();
  return (
    normalized.includes('لا توجد مواعيد') ||
    normalized.includes('لا يوجد مواعيد') ||
    normalized.includes('لا توجد جلسات') ||
    normalized.includes('لا يوجد جلسات') ||
    normalized.includes('no appointments') ||
    normalized.includes('no sessions') ||
    normalized.includes('no availability') ||
    normalized.includes('no slots') ||
    normalized.includes('no schedule')
  );
}

function tryParseJsonObject(value: unknown): Record<string, any> | null {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, any>;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return parsed as Record<string, any>;
        }
      } catch {
        return null;
      }
    }
  }
  return null;
}

function isTechnicalJsonParseMessage(text: string): boolean {
  return (
    text.includes('is not valid JSON') ||
    text.includes('JSON.parse') ||
    text.includes('JSON Parse error') ||
    text.includes('Unexpected token')
  );
}

function cleanMessageString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  if (isTechnicalJsonParseMessage(trimmed)) {
    const quoteMatch = trimmed.match(/"([^"]+)"/);
    return quoteMatch?.[1]?.trim() || null;
  }

  return trimmed;
}

function deduplicateMessages(items: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of items) {
    const trimmed = item.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(trimmed);
    }
  }
  return result;
}

function unwrapErrorPayload(error: unknown): unknown {
  if (error instanceof HttpErrorResponse) {
    return error.error;
  }
  if (
    error &&
    typeof error === 'object' &&
    'error' in error &&
    ('status' in error || 'headers' in error || 'url' in error)
  ) {
    return (error as { error: unknown }).error;
  }
  return error;
}

/**
 * Parses an HTTP error or unified API error response of the shape:
 * ```json
 * {
 *   "success": false,
 *   "message": "...",
 *   "errors": [{ "code": "INVALID_REQUEST", "message": "...", "field": "..." }],
 *   "traceId": "..."
 * }
 * ```
 * Also supports JSON-encoded string bodies (e.g. `responseType: 'text'`),
 * legacy ASP.NET ModelState dictionaries, Angular JSON parse errors, and plain strings.
 */
export function parseApiError(error: unknown): ParsedApiError {
  const empty: ParsedApiError = {
    message: null,
    messages: [],
    fieldErrors: {},
    codes: [],
    traceId: null,
    raw: null,
  };

  if (error == null) return empty;

  let payload = unwrapErrorPayload(error);

  // Angular wraps plain-text responses on JSON requests as { error: SyntaxError, text: string }
  if (
    payload &&
    typeof payload === 'object' &&
    'text' in payload &&
    typeof (payload as { text?: unknown }).text === 'string' &&
    !('success' in payload) &&
    !('message' in payload) &&
    !('Message' in payload) &&
    !('errors' in payload) &&
    !('Errors' in payload)
  ) {
    payload = (payload as { text: string }).text;
  }

  // Handle string payloads (either JSON-encoded API envelope or plain text)
  if (typeof payload === 'string') {
    const parsedObj = tryParseJsonObject(payload);
    if (parsedObj) {
      payload = parsedObj;
    } else {
      const cleaned = cleanMessageString(payload);
      if (cleaned) {
        return {
          ...empty,
          message: cleaned,
          messages: [cleaned],
        };
      }
      return empty;
    }
  }

  // Handle native Error / ProgressEvent objects without structured API payload
  if (typeof ProgressEvent !== 'undefined' && payload instanceof ProgressEvent) {
    return empty;
  }

  if (payload instanceof Error) {
    const cleaned = cleanMessageString(payload.message);
    if (cleaned) {
      return {
        ...empty,
        message: cleaned,
        messages: [cleaned],
      };
    }
    return empty;
  }

  const obj = tryParseJsonObject(payload);
  if (!obj) return empty;

  const traceId =
    typeof (obj['traceId'] ?? obj['TraceId']) === 'string'
      ? String(obj['traceId'] ?? obj['TraceId']).trim() || null
      : null;

  const topMessage =
    cleanMessageString(obj['message']) ??
    cleanMessageString(obj['Message']) ??
    cleanMessageString(obj['detail']) ??
    cleanMessageString(obj['Detail']) ??
    cleanMessageString(obj['title']) ??
    cleanMessageString(obj['Title']) ??
    cleanMessageString(obj['error']);

  const itemMessages: string[] = [];
  const fieldErrors: Record<string, string> = {};
  const codes: string[] = [];

  const rawErrors = obj['errors'] ?? obj['Errors'];

  if (Array.isArray(rawErrors)) {
    for (const errItem of rawErrors) {
      if (typeof errItem === 'string') {
        const cleaned = cleanMessageString(errItem);
        if (cleaned) itemMessages.push(cleaned);
      } else if (errItem && typeof errItem === 'object') {
        const record = errItem as Record<string, unknown>;
        const code =
          typeof (record['code'] ?? record['Code']) === 'string'
            ? String(record['code'] ?? record['Code']).trim()
            : '';
        if (code) codes.push(code);

        const field =
          typeof (record['field'] ?? record['Field']) === 'string'
            ? String(record['field'] ?? record['Field']).trim()
            : '';

        const msg =
          cleanMessageString(record['message']) ??
          cleanMessageString(record['Message']) ??
          cleanMessageString(record['description']) ??
          cleanMessageString(record['Description']);

        if (msg) {
          if (field && !fieldErrors[field]) {
            fieldErrors[field] = msg;
          }
          itemMessages.push(msg);
        }
      }
    }
  } else if (rawErrors && typeof rawErrors === 'object') {
    for (const [key, value] of Object.entries(rawErrors)) {
      if (Array.isArray(value)) {
        for (const msgItem of value) {
          const cleaned = cleanMessageString(msgItem);
          if (cleaned) {
            if (!fieldErrors[key]) fieldErrors[key] = cleaned;
            itemMessages.push(cleaned);
          }
        }
      } else {
        const cleaned = cleanMessageString(value);
        if (cleaned) {
          if (!fieldErrors[key]) fieldErrors[key] = cleaned;
          itemMessages.push(cleaned);
        }
      }
    }
  }

  let messages: string[];
  if (itemMessages.length > 0) {
    messages = deduplicateMessages(itemMessages);
  } else if (topMessage) {
    messages = [topMessage];
  } else if (codes.length > 0) {
    messages = deduplicateMessages(codes);
  } else {
    messages = [];
  }

  return {
    message: messages[0] ?? topMessage ?? null,
    messages,
    fieldErrors,
    codes: deduplicateMessages(codes),
    traceId,
    raw: obj as IApiResponse & Record<string, any>,
  };
}

/** Convenience helper returning the primary extracted API error message or an optional fallback. */
export function getApiErrorMessage(
  error: unknown,
  fallback?: string,
): string | null {
  const parsed = parseApiError(error);
  return parsed.message ?? fallback ?? null;
}

/** Localized fallback message when the HTTP error response carries no API error message. */
export function getHttpFallbackMessage(status: number, isAr: boolean): string {
  switch (status) {
    case 0:
      return isAr
        ? 'تعذر الاتصال بالخادم. يرجى التحقق من اتصالك بالإنترنت.'
        : 'Could not connect to the server. Please check your internet connection.';
    case 400:
      return isAr
        ? 'طلب غير صالح. يرجى التحقق من البيانات المدخلة.'
        : 'Bad Request. Please check the entered data.';
    case 401:
      return isAr
        ? 'بيانات الدخول غير صحيحة أو انتهت الجلسة.'
        : 'Unauthorized. Please check your credentials.';
    case 403:
      return isAr
        ? 'غير مسموح لك بإجراء هذه العملية.'
        : 'You are not authorized to perform this action.';
    case 404:
      return isAr
        ? 'العنصر أو الصفحة المطلوبة غير موجودة.'
        : 'The requested resource or page was not found.';
    case 409:
      return isAr
        ? 'يوجد تعارض في البيانات المطلوبة.'
        : 'A conflict occurred with the current state.';
    case 413:
      return isAr
        ? 'حجم الملف يتجاوز الحد المسموح به.'
        : 'The uploaded file exceeds the maximum allowed size.';
    case 415:
      return isAr
        ? 'نوع الملف غير مدعوم.'
        : 'Unsupported file type.';
    case 422:
      return isAr
        ? 'يرجى التحقق من صحة البيانات المدخلة.'
        : 'Please check the entered data.';
    case 429:
      return isAr
        ? 'تم إرسال طلبات كثيرة جدًا. يرجى المحاولة لاحقًا.'
        : 'Too many requests. Please try again later.';
    case 500:
    case 502:
    case 503:
      return isAr
        ? 'حدث خطأ داخلي في الخادم. يرجى المحاولة مرة أخرى لاحقاً.'
        : 'Internal Server Error. Please try again later.';
    default:
      return isAr
        ? 'حدث خطأ غير متوقع.'
        : 'An unexpected error occurred.';
  }
}
